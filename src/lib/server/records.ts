import 'server-only';
import type { Chain, Currency, Invoice, InvoiceItem, PaymentIntent, PaymentLink, PayoutAddresses } from '@/types';
import { publicBrand, withDefaults, type MerchantSettings, type PublicBrand } from '@/lib/settings';
import type { PoolClient } from 'pg';
import { newServerId } from './auth';
import { paged, query, transaction, type Page } from './db';
import { emailReady } from './mail';
import { invoiceIssued, linkCreated, paymentReceived } from './notify';
import { verifyPayment } from './verify-payment';

/** Everything stored for merchants. Every read of a list is scoped to its owner. */

interface LinkRow {
  id: string; user_id: string; name: string; amount: string | null; currency: Currency;
  chains: Chain[]; payout: PayoutAddresses; active: boolean; created_at: Date;
  business_name: string; settings: Partial<MerchantSettings>; email_verified_at: Date | null; payment_count: number; total_collected: string;
}

const LINKS = `
  select l.*, u.business_name, u.settings, u.email_verified_at, count(p.id)::int as payment_count, coalesce(sum(p.amount), 0) as total_collected
  from payment_links l join users u on u.id = l.user_id
  left join payments p on p.entity_id = l.id and p.status = 'succeeded'`;

const toLink = (r: LinkRow): PaymentLink => ({
  id: r.id, name: r.name, amount: r.amount === null ? null : Number(r.amount), currency: r.currency,
  url: `/l/${r.id}`, active: r.active, chains: r.chains, payout: r.payout,
  payment_count: r.payment_count, total_collected: Number(r.total_collected),
  created_at: r.created_at.toISOString(),
});

export async function listLinks(userId: string, page: Page = {}): Promise<PaymentLink[]> {
  const p = paged('payment_links', 'l', page, 500);
  const rows = await query<LinkRow>(
    `${LINKS} where l.user_id = $1 and ${p.where} group by l.id, u.business_name, u.settings, u.email_verified_at ${p.order}`, [userId, ...p.values]);
  return rows.map(toLink);
}

export async function createLink(userId: string, link: {
  name: string; amount: number | null; currency: Currency; chains: Chain[]; payout: PayoutAddresses;
}): Promise<string> {
  const id = newServerId('pl');
  await query(
    `insert into payment_links (id, user_id, name, amount, currency, chains, payout) values ($1,$2,$3,$4,$5,$6,$7)`,
    [id, userId, link.name, link.amount, link.currency, JSON.stringify(link.chains), JSON.stringify(link.payout)]);
  linkCreated(userId, id);
  return id;
}

export const setLinkActive = async (userId: string, id: string, active: boolean) =>
  (await query('update payment_links set active = $3 where id = $1 and user_id = $2 returning id', [id, userId, active])).length > 0;

/** Issues a draft, or withdraws an unpaid invoice. Returns whether it applied. */
export async function setInvoiceStatus(userId: string, id: string, status: 'sent' | 'void'): Promise<boolean> {
  const from = status === 'sent' ? ['draft'] : ['draft', 'sent'];
  const done = await query(
    'update invoices set status = $3 where id = $1 and user_id = $2 and status = any($4) returning id', [id, userId, status, from]);
  if (done.length && status === 'sent') invoiceIssued(userId, id);
  return done.length > 0;
}

interface InvoiceRow {
  id: string; user_id: string; customer_email: string; amount: string; currency: Currency;
  status: Invoice['status']; due_date: Date; paid_at: Date | null; payment_id: string | null;
  items: InvoiceItem[]; memo: string | null; payout: PayoutAddresses; created_at: Date; business_name: string; settings: Partial<MerchantSettings>; email_verified_at: Date | null;
  source: string | null;
}

const INVOICES = `select i.*, u.business_name, u.settings, u.email_verified_at from invoices i join users u on u.id = i.user_id`;

const toInvoice = (r: InvoiceRow): Invoice => ({
  id: r.id, customer_id: '', customer_email: r.customer_email, amount: Number(r.amount), currency: r.currency,
  status: r.status === 'sent' && r.due_date < new Date() ? 'overdue' : r.status,
  due_date: r.due_date.toISOString(), paid_at: r.paid_at?.toISOString() ?? null,
  payment_intent_id: r.payment_id, items: r.items, memo: r.memo, payout: r.payout,
  created_at: r.created_at.toISOString(), source: r.source,
  created_by: r.source?.startsWith('ag_') ? 'agent' : 'human',
  agent_id: r.source?.startsWith('ag_') ? r.source : null,
  paid_by: r.status === 'paid' ? 'human' : null, paid_by_agent_id: null,
});

export async function listInvoices(userId: string, page: Page = {}): Promise<Invoice[]> {
  const p = paged('invoices', 'i', page, 500);
  const rows = await query<InvoiceRow>(`${INVOICES} where i.user_id = $1 and ${p.where} ${p.order}`, [userId, ...p.values]);
  return rows.map(toInvoice);
}

export async function createInvoice(userId: string, inv: {
  customerEmail: string; amount: number; currency: Currency; status: 'draft' | 'sent';
  dueDate: Date; items: InvoiceItem[]; memo: string | null; payout: PayoutAddresses; source?: string;
}, client?: PoolClient): Promise<string> {
  const id = newServerId('inv');
  const run = (sql: string, values: unknown[]) => client ? client.query(sql, values) : query(sql, values);
  await run(
    `insert into invoices (id, user_id, customer_email, amount, currency, status, due_date, items, memo, payout, source)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [id, userId, inv.customerEmail, inv.amount, inv.currency, inv.status, inv.dueDate,
      JSON.stringify(inv.items), inv.memo, JSON.stringify(inv.payout), inv.source ?? null]);
  // Inside someone else's transaction it is not there to read yet; they announce it.
  if (!client) invoiceIssued(userId, id);
  return id;
}

export type PublicItem =
  | { kind: 'link'; link: PaymentLink; merchantName: string; brand: PublicBrand; emailsReceipts: boolean }
  | { kind: 'invoice'; invoice: Invoice; merchantName: string; brand: PublicBrand; emailsReceipts: boolean };

/** What a payer's pages need from the merchant's settings. */
const payerView = (r: { settings: Partial<MerchantSettings>; email_verified_at: Date | null }) => {
  const settings = withDefaults(r.settings);
  return { brand: publicBrand(settings), emailsReceipts: emailReady() && !!r.email_verified_at && settings.receipts.auto_send };
};

interface Found { userId: string; currency: Currency; payout: PayoutAddresses; item: PublicItem }

async function find(id: string): Promise<Found | null> {
  if (id.startsWith('pl_')) {
    const [r] = await query<LinkRow>(`${LINKS} where l.id = $1 group by l.id, u.business_name, u.settings, u.email_verified_at`, [id]);
    return r ? {
      userId: r.user_id, currency: r.currency, payout: r.payout,
      item: { kind: 'link', link: toLink(r), merchantName: r.business_name, ...payerView(r) },
    } : null;
  }
  const [r] = await query<InvoiceRow>(`${INVOICES} where i.id = $1`, [id]);
  return r ? {
    userId: r.user_id, currency: r.currency, payout: r.payout,
    item: { kind: 'invoice', invoice: toInvoice(r), merchantName: r.business_name, ...payerView(r) },
  } : null;
}

/** What a payer may see. How much the merchant has taken is not their business. */
export async function publicItem(id: string): Promise<PublicItem | null> {
  const item = (await find(id))?.item ?? null;
  return item?.kind === 'link'
    ? { ...item, link: { ...item.link, payment_count: 0, total_collected: 0 } }
    : item;
}

/** Whether the merchant behind a link or invoice has blocked this wallet. */
export async function isBlocked(id: string, wallet: string): Promise<boolean> {
  const [row] = await query(
    `select 1 from records r
     where r.kind = 'customers' and (r.data->>'blocked')::boolean
       and r.data->'wallets' ? $2
       and r.user_id = coalesce((select user_id from payment_links where id = $1),
                                (select user_id from invoices where id = $1))`,
    [id, wallet.startsWith('0x') ? wallet.toLowerCase() : wallet]);
  return !!row;
}

interface PaymentRow {
  id: string; entity_id: string; chain: Chain; hash: string; amount: string; currency: Currency;
  from_address: string; to_address: string; customer_email: string | null;
  created_at: Date; confirmed_at: Date; link_name: string | null;
}

export async function listPayments(userId: string, page: Page = {}): Promise<PaymentIntent[]> {
  const part = paged('payments', 'p', page, 1000, 'confirmed_at');
  const rows = await query<PaymentRow>(
    `select p.*, l.name as link_name from payments p left join payment_links l on l.id = p.entity_id
     where p.user_id = $1 and p.status = 'succeeded' and ${part.where} ${part.order}`, [userId, ...part.values]);
  return rows.map(r => ({
    id: r.id, amount: Number(r.amount), status: 'succeeded', chain: r.chain, currency: r.currency,
    from_address: r.from_address, to_address: r.to_address, tx_hash: r.hash,
    confirmations: 1, required_confirmations: 1, metadata: { source: r.entity_id },
    customer_id: null, customer_email: r.customer_email, fee: 0, net_amount: Number(r.amount),
    created_at: r.created_at.toISOString(), confirmed_at: r.confirmed_at.toISOString(),
    description: r.link_name ?? `Invoice ${r.entity_id}`, receipt_url: `/r/${r.id}`,
    initiated_by: 'human', agent_id: null,
  }));
}

/** Unverified claims kept per link, so nobody can fill the table with junk. */
const MAX_UNVERIFIED = 50;

/**
 * Records a transaction a payer says they sent, once the chain agrees.
 * Safe to repeat: a transaction is only ever counted once.
 */
export async function recordPayment(
  entityId: string, chain: Chain, hash: string,
): Promise<'recorded' | 'pending' | 'invalid' | 'not_found'> {
  const found = await find(entityId);
  if (!found) return 'not_found';

  const [done] = await query(
    `select 1 from payments where chain = $1 and hash = $2 and entity_id = $3 and status = 'succeeded'`,
    [chain, hash, entityId]);
  if (done) return 'recorded';

  const verdict = await verifyPayment({
    entityId, chain, hash, currency: found.currency, payout: found.payout,
  });
  if (verdict.status === 'invalid') {
    await query(
      `delete from payments where chain = $1 and hash = $2 and entity_id = $3 and status = 'submitted'`,
      [chain, hash, entityId]);
    return 'invalid';
  }

  const email = found.item.kind === 'invoice' ? found.item.invoice.customer_email : null;
  if (verdict.status === 'pending') {
    await query(
      `insert into payments (id, user_id, entity_id, chain, hash, status, currency, customer_email)
       select $1, $2, $3, $4, $5, 'submitted', $6, $7
       where (select count(*) from payments where entity_id = $3 and status = 'submitted'
              and created_at > now() - interval '1 day') < ${MAX_UNVERIFIED}
       on conflict (chain, hash) do update set checked_at = now() where payments.status = 'submitted'`,
      [newServerId('pi'), found.userId, entityId, chain, hash, found.currency, email]);
    return 'pending';
  }

  const receipt = await transaction(async c => {
    // A verified payment replaces any unverified claim on the same transaction.
    const { rows } = await c.query<{ id: string }>(
      `insert into payments
         (id, user_id, entity_id, chain, hash, status, amount, currency, from_address, to_address, customer_email, confirmed_at)
       values ($1,$2,$3,$4,$5,'succeeded',$6,$7,$8,$9,$10,$11)
       on conflict (chain, hash) do update set
         user_id = excluded.user_id, entity_id = excluded.entity_id, status = 'succeeded',
         amount = excluded.amount, currency = excluded.currency, from_address = excluded.from_address,
         to_address = excluded.to_address, customer_email = coalesce(payments.customer_email, excluded.customer_email),
         confirmed_at = excluded.confirmed_at
       where payments.status = 'submitted'
       returning id`,
      [newServerId('pi'), found.userId, entityId, chain, hash, verdict.amount, found.currency,
        verdict.from, verdict.to, email, verdict.at]);
    // Paying less than the invoice is recorded as money in, but does not close it.
    if (!rows[0]) return null;
    const closed = await c.query(
      `update invoices set status = 'paid', paid_at = $2, payment_id = $3
       where id = $1 and status <> 'paid' and amount <= $4`,
      [entityId, verdict.at, rows[0].id, verdict.amount]);
    return { id: rows[0].id, closedInvoice: closed.rowCount ? entityId : null };
  });
  // Only the caller that recorded it announces it, so it is announced once.
  if (receipt) paymentReceived(found.userId, receipt.id, receipt.closedInvoice);
  return 'recorded';
}

/** Looks again at payments whose payer left before they were confirmed. */
export async function recheckSubmitted(userId: string) {
  const rows = await query<{ entity_id: string; chain: Chain; hash: string }>(
    `update payments set checked_at = now() where id in (
       select id from payments where user_id = $1 and status = 'submitted'
         and created_at > now() - interval '1 day' and checked_at < now() - interval '4 seconds'
       order by checked_at limit 5)
     returning entity_id, chain, hash`, [userId]);
  await Promise.all(rows.map(r => recordPayment(r.entity_id, r.chain, r.hash)));
}

export interface PublicReceipt {
  id: string; amount: number; currency: Currency; chain: Chain; hash: string; from: string; to: string;
  paidAt: string; description: string; merchantName: string; brand: PublicBrand; footer: string; showTransaction: boolean;
}

/** A receipt, for whoever holds its link. The email address stays private. */
export async function publicReceipt(id: string): Promise<PublicReceipt | null> {
  const [r] = await query<PaymentRow & { business_name: string; settings: Partial<MerchantSettings> }>(
    `select p.*, l.name as link_name, u.business_name, u.settings from payments p join users u on u.id = p.user_id
     left join payment_links l on l.id = p.entity_id where p.id = $1 and p.status = 'succeeded'`, [id]);
  if (!r) return null;
  const settings = withDefaults(r.settings);
  return {
    id: r.id, amount: Number(r.amount), currency: r.currency, chain: r.chain, hash: r.hash,
    from: r.from_address, to: r.to_address, paidAt: r.confirmed_at.toISOString(),
    description: r.link_name ?? `Invoice ${r.entity_id}`, merchantName: settings.receipts.from_name || r.business_name,
    brand: publicBrand(settings), footer: settings.receipts.footer_message, showTransaction: settings.receipts.include_tx_link,
  };
}

/** Notes where a payer wants their receipt. The first address given is kept. */
export async function setReceiptEmail(entityId: string, chain: Chain, hash: string, email: string) {
  const [row] = await query<{ id: string; user_id: string; customer_email: string; status: string }>(
    `update payments set customer_email = coalesce(customer_email, $4)
     where chain = $1 and hash = $2 and entity_id = $3 and created_at > now() - interval '1 day'
     returning id, user_id, customer_email, status`, [chain, hash, entityId, email]);
  return row ?? null;
}
