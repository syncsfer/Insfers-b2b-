'use client';

import { useMemo } from 'react';
import { useCollection } from '@/lib/use-collection';
import { useCurrencySettings, acceptedNetworks } from '@/lib/currency-settings';
import { usePayoutAddresses } from '@/lib/payout-addresses';
import { usePublicItem } from '@/lib/records';
import { payableChains } from '@/lib/settlement';
import { decodeLink } from '@/lib/portable-link';
import { mockPaymentLinks, mockInvoices, mockPayments } from '@/lib/mock-data';
import type { PublicBrand } from '@/lib/settings';
import type { Chain, Currency, Invoice, PaymentIntent, PaymentLink, PayoutAddresses } from '@/types';

/**
 * Resolving a checkout session id back to the thing being paid for.
 *
 * Checkout is reached from three places — a payment link, an invoice, and a
 * payment intent created over the API — and each encodes what it wants paid in
 * the session id. Without this the page cannot know the amount, the currency,
 * the merchant, or which networks are on offer, and has to invent them.
 */

export type SessionSource = 'link' | 'invoice' | 'payment';

export interface CheckoutSession {
  id: string;
  /** Held in the database, so payments of it are recorded there. */
  stored: boolean;
  source: SessionSource;
  /** The payment link / invoice / payment intent this session settles. */
  entityId: string;
  merchantName: string;
  brand: PublicBrand | null;
  /** Whether the merchant emails receipts to payers who leave an address. */
  emailsReceipts: boolean;
  /** Where funds actually go: the link's own wallets, else the merchant's. */
  payout: PayoutAddresses;
  description: string;
  /** Minor units of `currency`. */
  amount: number;
  currency: Currency;
  /** Networks the payer may choose between. Never empty. */
  chains: Chain[];
  /** Pre-fills the receipt field when we already know where to send it. */
  customerEmail: string | null;
  /** Where the payer came from, for a back link. */
  originUrl: string;
}

export type SessionProblem =
  | 'unreachable'
  | 'malformed'
  | 'not_found'
  | 'inactive'
  | 'already_paid'
  | 'voided'
  | 'amount_missing'
  | 'currency_not_accepted'
  | 'no_network';

export interface ResolvedSession {
  session: CheckoutSession | null;
  problem: SessionProblem | null;
}

/**
 * Splits `sess_<entityId>[_<amount>]`.
 *
 * Entity ids contain underscores and often end in digits (`inv_001`), so the
 * trailing amount cannot be found by splitting on the last underscore —
 * `inv_001` would parse as entity `inv` for 1 minor unit. Matching the known
 * id prefixes instead makes it unambiguous.
 */
export function parseSessionId(sessionId: string): { entityId: string; amount: number | null } | null {
  if (!sessionId?.startsWith('sess_')) return null;

  const rest = sessionId.slice('sess_'.length);
  const match = rest.match(/^((?:pl|inv|pi)_[A-Za-z0-9]+)(?:_(\d+))?$/);
  if (!match) return null;

  const amount = match[2] ? Number(match[2]) : null;
  if (amount !== null && (!Number.isSafeInteger(amount) || amount <= 0)) return null;

  return { entityId: match[1], amount };
}

/** Shown for sample data and self-contained links, which have no account. */
const MERCHANT = 'Acme Corp';

interface Collections {
  links: PaymentLink[];
  invoices: Invoice[];
  payments: PaymentIntent[];
  payout: PayoutAddresses;
  /** Set only for records read from the database. */
  merchantName?: string;
  brand?: PublicBrand;
  emailsReceipts?: boolean;
  enabledCurrencies: Currency[];
  networksFor: (currency: Currency) => Chain[];
}

/** Pure resolution, so it can be exercised without mounting the page. */
export function resolveSession(sessionId: string, data: Collections): ResolvedSession {
  const fail = (problem: SessionProblem): ResolvedSession => ({ session: null, problem });

  const parsed = parseSessionId(sessionId);
  if (!parsed) return fail('malformed');
  const { entityId, amount: amountFromUrl } = parsed;

  let base: Omit<CheckoutSession, 'id' | 'stored' | 'brand' | 'emailsReceipts' | 'chains'> & { chains: Chain[] };

  if (entityId.startsWith('pl_')) {
    const link = data.links.find(l => l.id === entityId);
    if (!link) return fail('not_found');
    if (!link.active) return fail('inactive');

    // A link with no fixed price expects the payer's amount in the session id.
    const amount = link.amount ?? amountFromUrl;
    if (amount === null || amount === undefined) return fail('amount_missing');

    base = {
      source: 'link',
      entityId: link.id,
      merchantName: data.merchantName ?? MERCHANT,
      payout: link.payout ?? data.payout,
      description: link.name,
      amount,
      currency: link.currency,
      chains: link.chains,
      customerEmail: null,
      originUrl: link.url,
    };
  } else if (entityId.startsWith('inv_')) {
    const invoice = data.invoices.find(i => i.id === entityId);
    if (!invoice) return fail('not_found');
    if (invoice.status === 'paid') return fail('already_paid');
    if (invoice.status === 'void') return fail('voided');

    base = {
      source: 'invoice',
      entityId: invoice.id,
      merchantName: data.merchantName ?? MERCHANT,
      payout: invoice.payout ?? data.payout,
      description: `Invoice ${invoice.id}`,
      amount: invoice.amount,
      currency: invoice.currency,
      // An invoice names no networks of its own, so offer every network its
      // currency settles on.
      chains: data.networksFor(invoice.currency),
      customerEmail: invoice.customer_email || null,
      originUrl: `/i/${invoice.id}`,
    };
  } else {
    const payment = data.payments.find(p => p.id === entityId);
    if (!payment) return fail('not_found');
    if (payment.status === 'succeeded') return fail('already_paid');

    base = {
      source: 'payment',
      entityId: payment.id,
      merchantName: data.merchantName ?? MERCHANT,
      payout: data.payout,
      description: payment.description || 'Payment',
      amount: amountFromUrl ?? payment.amount,
      currency: payment.currency,
      chains: [payment.chain],
      customerEmail: payment.customer_email || null,
      originUrl: `/dashboard/payments/${payment.id}`,
    };
  }

  // The merchant may have stopped accepting this currency since the link or
  // invoice was created. Settling into a currency they switched off would put
  // funds somewhere they have told us not to send them.
  if (!data.enabledCurrencies.includes(base.currency)) return fail('currency_not_accepted');

  const chains = base.chains.filter(c => data.networksFor(base.currency).includes(c));
  if (chains.length === 0) return fail('no_network');

  return { session: { ...base, id: sessionId, stored: !!data.merchantName, brand: data.brand ?? null, emailsReceipts: !!data.emailsReceipts, chains }, problem: null };
}

/** Resolves a session against the same stores the dashboard writes to. */
export function useCheckoutSession(sessionId: string, linkData: string | null = null): ResolvedSession {
  const { items: links } = useCollection<PaymentLink>('payment-links', mockPaymentLinks);
  const { items: invoices } = useCollection<Invoice>('invoices', mockInvoices);
  const { settings } = useCurrencySettings();
  const { payout } = usePayoutAddresses();
  const entity = parseSessionId(sessionId)?.entityId ?? null;
  const { item, loading, failed } = usePublicItem(entity && !entity.startsWith('pi_') ? entity : null);

  return useMemo(
    () => {
      if (loading) return { session: null, problem: null };
      if (item) {
        const { currency } = item.kind === 'link' ? item.link : item.invoice;
        const to = (item.kind === 'link' ? item.link.payout : item.invoice.payout)!;
        return resolveSession(sessionId, {
          links: item.kind === 'link' ? [item.link] : [],
          invoices: item.kind === 'invoice' ? [item.invoice] : [],
          payments: [],
          payout: to,
          merchantName: item.merchantName, brand: item.brand, emailsReceipts: item.emailsReceipts,
          enabledCurrencies: [currency],
          networksFor: () => item.kind === 'link' ? item.link.chains : payableChains(currency, to),
        });
      }
      // A link that carries its own terms was issued by the merchant already,
      // so the payer's browser settings have no say in what it accepts.
      const id = parseSessionId(sessionId)?.entityId;
      const portable = id ? decodeLink(id, linkData) : null;
      if (portable) {
        return resolveSession(sessionId, {
          links: [portable], invoices: [], payments: [],
          payout: portable.payout!,
          enabledCurrencies: [portable.currency],
          networksFor: () => portable.chains,
        });
      }
      // Not finding it here proves nothing while the server cannot be asked.
      if (failed) return { session: null, problem: 'unreachable' };
      return resolveSession(sessionId, {
        links,
        invoices,
        payments: mockPayments,
        payout,
        enabledCurrencies: settings.enabled,
        networksFor: currency => acceptedNetworks(settings, currency),
      });
    },
    [sessionId, linkData, links, invoices, settings, payout, item, loading, failed],
  );
}

/** Payer-facing explanation for a session that cannot be paid. */
export const PROBLEM_COPY: Record<SessionProblem, { title: string; detail: string }> = {
  unreachable: {
    title: 'We couldn’t load this payment',
    detail: 'Check your connection and reload the page. Nothing has been charged.',
  },
  malformed: {
    title: 'This checkout link is not valid',
    detail: 'The address is incomplete or has been altered. Ask whoever sent it for a fresh link.',
  },
  not_found: {
    title: 'Checkout session not found',
    detail: 'This session does not exist or has expired. Ask the merchant for a new payment link.',
  },
  inactive: {
    title: 'This payment link is no longer active',
    detail: 'The merchant has disabled it. Contact them if you still need to pay.',
  },
  already_paid: {
    title: 'This has already been paid',
    detail: 'No further payment is needed. Check your email for the receipt.',
  },
  voided: {
    title: 'This invoice has been cancelled',
    detail: 'The merchant voided it, so there is nothing to pay. Contact them if that looks wrong.',
  },
  amount_missing: {
    title: 'No amount to pay',
    detail: 'This link lets the customer choose an amount, and none was given. Start again from the payment link.',
  },
  currency_not_accepted: {
    title: 'This currency is no longer accepted',
    detail: 'The merchant has stopped accepting the currency this was priced in. Ask them for an updated link.',
  },
  no_network: {
    title: 'No available network',
    detail: 'None of this payment’s networks are currently accepted. Ask the merchant for an updated link.',
  },
};
