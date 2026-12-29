import 'server-only';
import {
  renderClaimLinkEmail, renderInvoiceEmail, renderPaymentLinkEmail, renderReceiptEmail, type InvoiceEmailKind,
} from '@/lib/email';
import { toRefund } from '@/lib/refund-shape';
import { brandOf } from '@/lib/settings';
import type { HoldRecord, PaymentIntent, Transfer } from '@/types';
import { getMerchant, type Merchant } from './auth';
import { emit } from './events';
import { later, siteUrl } from './http';
import { deliver, sendingProblem, type Mail, type Sent } from './mail';
import { holdObject, invoiceObject, linkObject, paymentObject, refundObject, subscriptionObject, transferObject } from './objects';
import { listInvoices, listLinks, listPayments } from './records';
import { listSubscriptions } from './subscriptions';
import { listTransfers } from './transfers';

/** What happens when something happens: the customer's email, and the merchant's webhooks. */

const failed = (error: string): Sent => ({ status: 'failed', error });

/** Everything a customer email shares: the merchant's name, replies and permission to send. */
async function mail(m: Merchant, message: Omit<Mail, 'fromName' | 'replyTo'>): Promise<Sent> {
  const problem = sendingProblem(m);
  if (problem) return failed(problem);
  return deliver(m.id, {
    ...message, fromName: m.settings.receipts.from_name || m.businessName,
    replyTo: m.settings.receipts.reply_to || m.settings.business.support_email || m.email,
  });
}

export async function emailReceipt(m: Merchant, paymentId: string, to?: string | null, automatic = false): Promise<Sent> {
  const [payment] = await listPayments(m.id, { id: paymentId });
  if (!payment) return failed('Payment not found');
  const address = to || payment.customer_email;
  if (!address) return failed('Enter the customer’s email address');
  return mail(m, {
    kind: 'receipt', ref: paymentId, bcc: m.settings.receipts.bcc_email, dedupe: automatic ? `receipt:${paymentId}` : undefined,
    email: receiptFor(m, payment, address, await siteUrl()),
  });
}

function receiptFor(m: Merchant, payment: PaymentIntent, to: string, site: string) {
  return renderReceiptEmail({
    id: payment.id, payment_intent_id: payment.id, customer_email: to, status: 'sent', amount: payment.amount, chain: payment.chain,
    currency: payment.currency, tx_hash: payment.tx_hash, receipt_url: `/r/${payment.id}`, sent_at: null, delivered_at: null,
    opened_at: null, attempts: 1, error_message: null, created_at: payment.created_at,
  }, m.settings.receipts, payment, site, brandOf(m.businessName, m.settings));
}

/** A made-up receipt, sent to the merchant so they can see how theirs look. */
export async function emailTestReceipt(m: Merchant, to: string): Promise<Sent> {
  const now = new Date().toISOString();
  const email = receiptFor(m, {
    id: 'pi_example', amount: 5000, currency: 'USDC', chain: 'base', status: 'succeeded', from_address: '', to_address: '',
    tx_hash: `0x${'ab'.repeat(32)}`, confirmations: 1, required_confirmations: 1, metadata: {}, customer_id: null, customer_email: to,
    fee: 0, net_amount: 5000, created_at: now, confirmed_at: now, description: 'Example payment', receipt_url: null,
    initiated_by: 'human', agent_id: null,
  }, to, await siteUrl());
  return mail(m, { kind: 'test', email: { ...email, subject: `[Test] ${email.subject}` } });
}

export async function emailInvoice(m: Merchant, invoiceId: string, kind?: InvoiceEmailKind, dedupe?: string): Promise<Sent> {
  const [invoice] = await listInvoices(m.id, { id: invoiceId });
  if (!invoice) return failed('Invoice not found');
  if (invoice.status === 'draft' || invoice.status === 'void') return failed('That invoice has not been issued');
  const about = kind ?? (invoice.status === 'paid' ? 'paid' : invoice.status === 'overdue' ? 'overdue' : 'sent');
  return mail(m, {
    kind: `invoice_${about}`, ref: invoiceId, dedupe,
    email: renderInvoiceEmail(invoice, about, await siteUrl(), brandOf(m.businessName, m.settings)),
  });
}

/** Tells the customer about a refund: claim it, or it has been sent. */
export async function emailRefund(m: Merchant, id: string, dedupe?: string, expiring = false): Promise<Sent> {
  const [transfer] = await listTransfers(m.id, { id });
  if (transfer?.kind !== 'refund') return failed('Refund not found');
  const refund = toRefund(transfer);
  if (!refund.recipient_email) return failed('There is no email address for this customer');
  const sent = refund.status === 'completed';
  if (!sent && refund.status !== 'awaiting_claim') return failed('There is nothing to tell the customer yet');
  return mail(m, {
    kind: sent ? 'refund_sent' : expiring ? 'refund_expiring' : 'refund_claim', ref: id, dedupe,
    email: renderClaimLinkEmail(refund, sent ? 'claimed' : expiring ? 'expiring' : 'ready', await siteUrl(), brandOf(m.businessName, m.settings)),
  });
}

export async function emailLink(m: Merchant, id: string, to: string, note: string | null): Promise<Sent> {
  const [link] = await listLinks(m.id, { id });
  if (!link?.active) return failed('Payment link not found');
  return mail(m, {
    kind: 'payment_request', ref: id,
    email: renderPaymentLinkEmail(link, to, { note, baseUrl: await siteUrl(), brand: brandOf(m.businessName, m.settings) }),
  });
}

/** Loads the merchant once, then runs the email and the webhooks side by side. */
const announce = (what: string, userId: string, work: (m: Merchant, site: string) => (Promise<unknown> | false | undefined)[]) =>
  later(what, async () => {
    const m = await getMerchant(userId);
    if (!m) return;
    const results = await Promise.allSettled(work(m, await siteUrl()));
    for (const r of results) if (r.status === 'rejected') console.error(`[${what}]`, r.reason);
  });

export function paymentReceived(userId: string, paymentId: string, closedInvoice: string | null) {
  announce('payment', userId, (m, site) => [
    m.settings.receipts.auto_send && emailReceipt(m, paymentId, null, true),
    listPayments(m.id, { id: paymentId }).then(([p]) => p && emit(m.id, 'payment.succeeded', paymentObject(p, site))),
    !!closedInvoice && listInvoices(m.id, { id: closedInvoice }).then(([i]) => i && emit(m.id, 'invoice.paid', invoiceObject(i, site))),
  ]);
}

export function invoiceIssued(userId: string, id: string) {
  announce('invoice', userId, (m, site) => [listInvoices(m.id, { id }).then(([i]) => {
    if (!i || i.status === 'draft') return;
    return Promise.all([
      emit(m.id, 'invoice.created', invoiceObject(i, site)),
      m.settings.emails.invoices && emailInvoice(m, id, 'sent', `invoice:${id}`),
    ]);
  })]);
}

export function linkCreated(userId: string, id: string) {
  announce('link', userId, (m, site) => [
    listLinks(m.id, { id }).then(([l]) => l && emit(m.id, 'payment_link.created', linkObject(l, site))),
  ]);
}

/** A send, refund or payout moved on. */
export function transferChanged(userId: string, t: Transfer, change: 'created' | 'claimed' | 'completed') {
  announce('transfer', userId, (m, site) => {
    if (t.kind !== 'refund') {
      return change === 'claimed' ? [] : [emit(m.id, `${t.kind === 'payout' ? 'payout' : 'transfer'}.${change}`, transferObject(t))];
    }
    const tell = m.settings.emails.refunds && !!t.details?.email
      && (change === 'completed' || (change === 'created' && t.details.method === 'claimable'));
    return [emit(m.id, `refund.${change}`, refundObject(t, site)), tell && emailRefund(m, t.id, `refund:${t.id}:${change}`)];
  });
}

export function subscriptionChanged(userId: string, id: string, change: 'created' | 'updated') {
  announce('subscription', userId, (m, site) => [listSubscriptions(m.id).then(all => {
    const s = all.find(x => x.id === id);
    return s && emit(m.id, `subscription.${change}`, subscriptionObject(s, site));
  })]);
}

export function holdChanged(userId: string, hold: HoldRecord, changes: ('funded' | 'captured' | 'released')[]) {
  announce('hold', userId, (m, site) => changes.map(c => emit(m.id, `hold.${c}`, holdObject(hold, site))));
}
