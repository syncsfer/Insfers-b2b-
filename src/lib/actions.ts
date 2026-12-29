'use client';

import { useState } from 'react';
import { mockActionItems } from '@/lib/mock-data';
import { accountStatus, useAccounts } from '@/lib/connect';
import { useInvoices, useList, useRecords } from '@/lib/records';
import { useTransfers } from '@/lib/transfers';
import { truncateAddress } from '@/lib/utils';
import type { ActionPriority, Currency, HoldRecord } from '@/types';

export type ActionKind = 'to_sign' | 'stuck' | 'overdue_invoice' | 'subscription' | 'expiring_hold' | 'refund_claim' | 'bridge' | 'account_setup' | 'other';

export interface Action {
  /** Names the problem as well as the record, so a new problem shows again after a dismissal. */
  key: string;
  kind: ActionKind;
  priority: ActionPriority;
  title: string;
  description: string;
  href: string;
  amount: number | null;
  currency: Currency;
  at: string;
}

const HOUR = 3_600_000;
const ORDER: ActionPriority[] = ['critical', 'high', 'medium', 'low'];

/** What needs the merchant, worked out from their records each time they change. */
export function useActions() {
  const transfers = useTransfers();
  const invoices = useInvoices();
  const holds = useList<HoldRecord>('holds', []);
  const accounts = useAccounts();
  const bridges = useRecords<{ id: string; amount: number; mint_hash: string | null; created_at: string }>('bridges', []);
  const dismissed = useRecords<{ id: string; key: string }>('dismissed', []);
  const { real } = transfers;
  const [now] = useState(() => Date.now());

  const actions: Action[] = !real ? mockActionItems.map(a => ({
    key: a.id, kind: 'other', priority: a.priority, title: a.title, description: a.description, href: a.href,
    amount: a.amount ?? null, currency: 'USDC', at: a.created_at,
  })) : [
    ...transfers.items.flatMap((t): Action[] => {
      const base = { amount: t.amount, currency: t.currency, at: t.created_at, href: t.kind === 'refund' ? '/dashboard/refunds' : t.kind === 'payout' ? '/dashboard/connect' : '/dashboard/send' };
      const what = t.kind === 'refund' ? 'refund' : t.kind === 'payout' ? 'payout' : 'transfer';
      if (t.status === 'draft' && t.recipient_address) {
        return [{ ...base, key: `sign:${t.id}`, kind: 'to_sign', priority: 'high', title: `Sign a ${what}`,
          description: `${t.details?.agentId ? 'An AI agent asked for this. ' : ''}It goes to ${t.recipient_label ?? truncateAddress(t.recipient_address)} once you sign.` }];
      }
      if (t.status === 'confirming' && now - new Date(t.created_at).getTime() > HOUR) {
        return [{ ...base, key: `stuck:${t.id}`, kind: 'stuck', priority: 'critical', title: `A ${what} has not confirmed`,
          description: 'You signed it over an hour ago. Check it on the explorer before sending again.' }];
      }
      const expires = new Date(t.details?.claimExpiresAt ?? 0).getTime();
      if (t.status === 'draft' && expires > now && expires - now < 24 * HOUR) {
        return [{ ...base, key: `claim:${t.id}`, kind: 'refund_claim', priority: 'medium', title: 'A refund link is about to expire',
          description: `${t.recipient_label ?? 'The customer'} has not said where to send it.` }];
      }
      return [];
    }),
    ...invoices.items.filter(i => i.status === 'overdue').map((i): Action => ({
      key: `overdue:${i.id}`, kind: i.source?.startsWith('sub_') ? 'subscription' : 'overdue_invoice', priority: 'high',
      title: i.source?.startsWith('sub_') ? 'A subscriber has not paid' : 'An invoice is overdue', description: `${i.customer_email} has not paid it yet.`,
      href: i.source?.startsWith('sub_') ? '/dashboard/subscriptions' : '/dashboard/invoices', amount: i.amount, currency: i.currency, at: i.due_date,
    })),
    ...holds.items.flatMap((h): Action[] => {
      const base = { kind: 'expiring_hold' as const, href: '/dashboard/holds', amount: h.amount - h.captured_amount - h.released_amount, currency: h.currency, at: h.created_at };
      if (h.status === 'active' && new Date(h.expires_at!).getTime() - now < 24 * HOUR) {
        return [{ ...base, key: `hold:${h.id}`, priority: 'critical', title: 'A hold is about to expire', description: 'After that you can no longer capture it, and the customer can take it back.' }];
      }
      return h.status === 'expired' ? [{ ...base, key: `held:${h.id}`, priority: 'medium', title: 'A hold expired', description: 'Release it to send the money back to the customer.' }] : [];
    }),
    ...bridges.items.filter(b => !b.mint_hash && now - new Date(b.created_at).getTime() > HOUR).map((b): Action => ({
      key: `bridge:${b.id}`, kind: 'bridge', priority: 'high', title: 'A bridge transfer has not arrived',
      description: 'It has taken over an hour. Open Bridge to check it.', href: '/dashboard/bridge', amount: b.amount, currency: 'USDC', at: b.created_at,
    })),
    ...accounts.items.filter(a => accountStatus(a) === 'onboarding').map((a): Action => ({
      key: `account:${a.id}`, kind: 'account_setup', priority: 'low', title: `${a.business_name} has no wallet yet`,
      description: 'They cannot be paid until they open their setup link.', href: '/dashboard/connect', amount: null, currency: 'USDC', at: a.created_at,
    })),
  ];

  const done = new Set(dismissed.items.map(d => d.key));
  actions.sort((a, b) => ORDER.indexOf(a.priority) - ORDER.indexOf(b.priority) || b.at.localeCompare(a.at));
  return {
    open: actions.filter(a => !done.has(a.key)),
    done: actions.filter(a => done.has(a.key)),
    loading: transfers.loading || invoices.loading || holds.loading,
    error: transfers.error ?? invoices.error,
    dismiss: (key: string) => dismissed.add({ key }),
    restore: async (key: string) => { for (const d of dismissed.items) if (d.key === key) await dismissed.remove(d.id); },
  };
}
