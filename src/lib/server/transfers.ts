import 'server-only';
import { tokenAddressFor } from '@/lib/settlement';
import type { Chain, Currency, Transfer, TransferDetails, TransferKind } from '@/types';
import { newServerId } from './auth';
import { getRecord } from './collections';
import { paged, query, transaction, type Page } from './db';
import { transferChanged } from './notify';
import { readAddress } from './validate';
import { verifyPayment } from './verify-payment';

/**
 * Money leaving the merchant: sends, refunds and marketplace payouts.
 *
 * Nothing here can move funds. A row is a request the merchant signs with
 * their own wallet, and it is only marked completed after the chain shows a
 * transfer of the full amount, to the right address, carrying the row's id.
 */

const CLAIM_DAYS = 7;

interface Row {
  id: string; user_id: string; kind: TransferKind; ref: string | null; chain: Chain; currency: Currency;
  amount: string; to_address: string | null; label: string | null; memo: string | null;
  status: 'ready' | 'submitted' | 'completed' | 'canceled'; hash: string | null;
  from_address: string | null; details: TransferDetails; created_at: Date; confirmed_at: Date | null;
}

const toTransfer = (r: Row): Transfer => ({
  id: r.id, kind: r.kind, ref: r.ref, details: r.details,
  recipient_address: r.to_address ?? '', recipient_label: r.label, amount: Number(r.amount),
  fee: 0, net_amount: Number(r.amount), chain: r.chain, currency: r.currency,
  status: ({ ready: 'draft', submitted: 'confirming', completed: 'completed', canceled: 'canceled' } as const)[r.status],
  tx_hash: r.hash, memo: r.memo, created_at: r.created_at.toISOString(),
  confirmed_at: r.confirmed_at?.toISOString() ?? null,
});

export async function listTransfers(
  userId: string, page: Page = {}, kinds: TransferKind[] = ['send', 'refund', 'payout'],
): Promise<Transfer[]> {
  const p = paged('transfers', 't', page, 1000);
  return (await query<Row>(
    `select t.* from transfers t where t.user_id = $1 and t.kind = any($5) and ${p.where} ${p.order}`,
    [userId, ...p.values, kinds])).map(toTransfer);
}

export interface NewTransfer {
  kind: TransferKind;
  amount: number;
  /** Sends only. Refunds and payouts take these from the payment. */
  chain?: Chain;
  currency?: Currency;
  to?: unknown;
  label?: string | null;
  memo?: string | null;
  /** The payment being refunded or shared out. */
  paymentId?: string | null;
  accountId?: string | null;
  method?: 'direct' | 'claimable';
  email?: string | null;
  agentId?: string;
}

/** Saves a transfer to be signed, or says why it cannot be. */
export async function createTransfer(userId: string, t: NewTransfer): Promise<Transfer | string> {
  const result = await prepare(userId, t);
  if (typeof result !== 'string') transferChanged(userId, result, 'created');
  return result;
}

async function prepare(userId: string, t: NewTransfer): Promise<Transfer | string> {
  if (t.kind === 'send') {
    if (!t.chain || !t.currency) return 'Choose a currency and a network';
    if (!tokenAddressFor(t.currency, t.chain)) return `${t.currency} cannot be sent on that network yet`;
    const to = readAddress(t.to, t.chain);
    if (!to) return 'Enter a wallet address for that network';
    return insert(userId, { ...t, chain: t.chain, currency: t.currency, to, details: { agentId: t.agentId } });
  }

  const account = t.kind === 'payout'
    ? await getRecord(userId, 'accounts', t.accountId ?? '') as Record<string, string | boolean> | null
    : null;
  if (t.kind === 'payout' && (!account || account.suspended)) return 'That account cannot be paid';

  return transaction(async c => {
    // Locked, so two requests at once cannot both fit under the limit.
    const { rows: [payment] } = await c.query<{
      id: string; amount: string; chain: Chain; currency: Currency; from_address: string; customer_email: string | null;
    }>(`select * from payments where id = $1 and user_id = $2 and status = 'succeeded' for update`, [t.paymentId, userId]);
    if (!payment) return 'Choose a payment';
    const { rows: [{ used }] } = await c.query<{ used: string }>(
      `select coalesce(sum(amount), 0) as used from transfers
       where ref = $1 and kind = $2 and status <> 'canceled'
         and not (status = 'ready' and to_address is null and (details->>'claimExpiresAt')::timestamptz < now())`,
      [payment.id, t.kind]);
    if (t.amount > Number(payment.amount) - Number(used)) {
      return `That is more than is left of this payment to ${t.kind === 'refund' ? 'refund' : 'pay out'}`;
    }

    const base = { ...t, chain: payment.chain, currency: payment.currency, ref: payment.id };
    if (account) {
      const to = readAddress(payment.chain === 'solana' ? account.solana : account.evm, payment.chain);
      if (!to) return `${account.business_name} has no wallet for this payment’s network yet`;
      return insert(userId, {
        ...base, to, label: String(account.business_name), details: { accountId: t.accountId! },
      }, c.query.bind(c));
    }
    const claimable = t.method === 'claimable';
    return insert(userId, {
      ...base, to: claimable ? null : payment.from_address, label: t.email ?? payment.customer_email,
      details: {
        method: claimable ? 'claimable' : 'direct', reason: t.memo ?? '', email: t.email ?? payment.customer_email,
        agentId: t.agentId,
        ...(claimable && { claimExpiresAt: new Date(Date.now() + CLAIM_DAYS * 86_400_000).toISOString() }),
      },
    }, c.query.bind(c));
  });
}

async function insert(
  userId: string,
  t: NewTransfer & { chain: Chain; currency: Currency; to: string | null; ref?: string; details: TransferDetails },
  run?: (text: string, values: unknown[]) => Promise<{ rows: unknown[] }>,
): Promise<Transfer> {
  const sql = `insert into transfers (id, user_id, kind, ref, chain, currency, amount, to_address, label, memo, status, details)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'ready',$11) returning *`;
  const values = [newServerId(t.kind === 'refund' ? 'rf' : 'tr'), userId, t.kind, t.ref ?? null, t.chain, t.currency,
    t.amount, t.to, t.label ?? null, t.memo ?? null, JSON.stringify(t.details)];
  const rows = run ? (await run(sql, values)).rows : await query<Row>(sql, values);
  return toTransfer(rows[0] as Row);
}

/** Withdraws a transfer nobody has signed. */
export const cancelTransfer = async (userId: string, id: string) =>
  (await query(
    `update transfers set status = 'canceled' where id = $1 and user_id = $2 and status = 'ready' returning id`,
    [id, userId])).length > 0;

export type Reported = 'completed' | 'confirming' | 'invalid' | 'not_found';

/** Notes the transaction the merchant signed, and settles it once the chain agrees. */
export async function reportTransfer(userId: string, id: string, hash: string): Promise<Reported> {
  const [row] = await query<Row>('select * from transfers where id = $1 and user_id = $2', [id, userId]);
  if (!row?.to_address || row.status === 'canceled') return 'not_found';
  if (row.status === 'completed') return 'completed';
  // An earlier transaction still counts, even if a second one is reported.
  if (row.hash && row.hash !== hash && await settle(row, row.hash) === 'completed') return 'completed';
  await query(
    `update transfers set status = 'submitted', hash = $2, checked_at = now() where id = $1 and status in ('ready', 'submitted')`,
    [id, hash]);
  return settle(row, hash);
}

async function settle(row: Row, hash: string): Promise<Reported> {
  const verdict = await verifyPayment({
    entityId: row.id, chain: row.chain, hash, currency: row.currency,
    payout: { evm: row.to_address!, solana: row.to_address! },
  });
  if (verdict.status === 'pending') return 'confirming';
  if (verdict.status === 'invalid' || verdict.amount < Number(row.amount)) {
    // The transfer did not happen, so it goes back to waiting for a signature.
    await query(
      `update transfers set status = 'ready', hash = null where id = $1 and hash = $2 and status = 'submitted'`,
      [row.id, hash]);
    return 'invalid';
  }
  const [done] = await query<Row>(
    `update transfers set status = 'completed', hash = $2, from_address = $3, confirmed_at = $4
     where id = $1 and status <> 'completed' returning *`, [row.id, hash, verdict.from, verdict.at]);
  if (done) transferChanged(done.user_id, toTransfer(done), 'completed');
  return 'completed';
}

/** Follows up on transfers whose tab was closed before they confirmed. */
export async function recheckTransfers(userId: string) {
  const rows = await query<Row>(
    `update transfers set checked_at = now() where id in (
       select id from transfers where user_id = $1 and status = 'submitted'
         and checked_at < now() - interval '4 seconds' order by checked_at limit 5)
     returning *`, [userId]);
  await Promise.all(rows.map(r => settle(r, r.hash!)));
}

export interface PublicRefund {
  id: string; amount: number; currency: Currency; chain: Chain; reason: string; merchantName: string;
  status: 'open' | 'expired' | 'canceled' | 'claimed' | 'sent';
  expiresAt: string | null; address: string | null; txHash: string | null;
}

/** What the customer sees on their claim link. */
export async function publicRefund(id: string): Promise<PublicRefund | null> {
  const [r] = await query<Row & { business_name: string }>(
    `select t.*, u.business_name from transfers t join users u on u.id = t.user_id
     where t.id = $1 and t.kind = 'refund' and t.details->>'method' = 'claimable'`, [id]);
  if (!r) return null;
  const expiresAt = r.details.claimExpiresAt ?? null;
  return {
    id: r.id, amount: Number(r.amount), currency: r.currency, chain: r.chain, reason: r.details.reason ?? '',
    merchantName: r.business_name, expiresAt, address: r.to_address,
    txHash: r.status === 'completed' ? r.hash : null,
    status: r.status === 'canceled' ? 'canceled' : r.status === 'completed' ? 'sent' : r.to_address ? 'claimed'
      : expiresAt && new Date(expiresAt) < new Date() ? 'expired' : 'open',
  };
}

/** Sets where a refund goes. Once only, so a leaked link cannot redirect it later. */
export async function claimRefund(id: string, address: unknown): Promise<'claimed' | 'closed' | 'bad_address'> {
  const [row] = await query<Row>(`select * from transfers where id = $1 and kind = 'refund'`, [id]);
  if (!row) return 'closed';
  const to = readAddress(address, row.chain);
  if (!to) return 'bad_address';
  const [done] = await query<Row>(
    `update transfers set to_address = $2, details = details || $3
     where id = $1 and to_address is null and status = 'ready' and details->>'method' = 'claimable'
       and (details->>'claimExpiresAt')::timestamptz > now() returning *`,
    [id, to, JSON.stringify({ claimedAt: new Date().toISOString() })]);
  if (done) transferChanged(done.user_id, toTransfer(done), 'claimed');
  return done ? 'claimed' : 'closed';
}
