import 'server-only';
import type { HoldRecord, Invoice, PaymentIntent, PaymentLink, Transfer } from '@/types';

/**
 * The shapes the API and webhooks use. The docs describe exactly these, so a
 * change here is a change to the public API.
 */
export const paymentObject = (p: PaymentIntent, site: string) => ({
  object: 'payment', id: p.id, amount: p.amount, currency: p.currency, network: p.chain, status: p.status,
  source: p.metadata?.source ?? null, description: p.description, customer_email: p.customer_email,
  from_address: p.from_address, to_address: p.to_address, transaction_hash: p.tx_hash,
  receipt_url: `${site}/r/${p.id}`, created_at: p.confirmed_at ?? p.created_at,
});

export const linkObject = (l: PaymentLink, site: string) => ({
  object: 'payment_link', id: l.id, name: l.name, amount: l.amount, currency: l.currency, networks: l.chains,
  active: l.active, url: `${site}/l/${l.id}`, payment_count: l.payment_count, total_collected: l.total_collected,
  created_at: l.created_at,
});

export const invoiceObject = (i: Invoice, site: string) => ({
  object: 'invoice', id: i.id, customer_email: i.customer_email, amount: i.amount, currency: i.currency, status: i.status,
  items: i.items.map(({ description, quantity, unit_price, amount }) => ({ description, quantity, unit_price, amount })),
  memo: i.memo, due_date: i.due_date, paid_at: i.paid_at, payment_id: i.payment_intent_id,
  subscription_id: i.source?.startsWith('sub_') ? i.source : null, url: `${site}/i/${i.id}`, created_at: i.created_at,
});

/** Sends and marketplace payouts share a shape. */
export const transferObject = (t: Transfer) => ({
  object: t.kind === 'payout' ? 'payout' : 'transfer', id: t.id, amount: t.amount, currency: t.currency, network: t.chain, status: transferStatus(t),
  to: t.recipient_address, label: t.recipient_label, memo: t.memo, payment_id: t.ref ?? null,
  account_id: t.details?.accountId ?? null, transaction_hash: t.tx_hash, created_at: t.created_at, completed_at: t.confirmed_at,
});

export function refundObject(t: Transfer, site: string) {
  const claimable = t.details?.method === 'claimable';
  const expires = t.details?.claimExpiresAt ?? null;
  const waiting = claimable && t.status === 'draft' && !t.recipient_address;
  return {
    object: 'refund', id: t.id, payment_id: t.ref ?? null, amount: t.amount, currency: t.currency, network: t.chain,
    method: claimable ? 'claimable' : 'direct', reason: t.details?.reason || null, customer_email: t.details?.email ?? null,
    status: waiting ? (expires && new Date(expires) < new Date() ? 'expired' : 'waiting_for_claim') : transferStatus(t),
    to: t.recipient_address || null, claim_url: claimable ? `${site}/claim/${t.id}` : null, claim_expires_at: expires,
    transaction_hash: t.tx_hash, created_at: t.created_at, completed_at: t.confirmed_at,
  };
}

const transferStatus = (t: Transfer) =>
  ({ draft: 'waiting_for_approval', confirming: 'confirming', completed: 'completed', canceled: 'canceled' } as Record<string, string>)[t.status] ?? t.status;

export const holdObject = (h: HoldRecord, site: string) => ({
  object: 'hold', id: h.id, amount: h.amount, currency: h.currency, network: h.chain, status: h.status,
  captured_amount: h.captured_amount, released_amount: h.released_amount, duration: h.duration, customer_email: h.customer_email,
  memo: h.memo, from_address: h.from_address, to_address: h.merchant_address, expires_at: h.expires_at,
  url: `${site}/hold/${h.id}`, created_at: h.created_at,
});

export const planObject = (p: Record<string, unknown>) => ({
  object: 'plan', id: p.id, name: p.name, amount: p.amount, currency: p.currency, interval: p.interval,
  trial_days: p.trial_days, active: p.active, created_at: p.created_at,
});

export const subscriptionObject = (s: Awaited<ReturnType<typeof import('./subscriptions').listSubscriptions>>[number], site: string) => ({
  object: 'subscription', id: s.id, plan_id: s.plan_id, plan_name: s.plan_name, amount: s.amount, currency: s.currency,
  interval: s.interval, customer_email: s.customer_email, status: s.status, next_billing_at: s.next_billing_at,
  open_invoices: s.open_invoices, paid_count: s.paid_count, url: `${site}/s/${s.id}`, created_at: s.created_at,
});
