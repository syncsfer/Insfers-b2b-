'use client';

import { use } from 'react';
import Link from 'next/link';
import { Loader2, XCircle } from 'lucide-react';
import { Notice, PublicShell } from '@/components/public-shell';
import { StatusPill } from '@/components/ui/status-pill';
import { formatAmount } from '@/lib/currencies';
import { usePublic } from '@/lib/records';
import { formatDay } from '@/lib/utils';
import type { publicSubscription } from '@/lib/server/subscriptions';

type Subscription = NonNullable<Awaited<ReturnType<typeof publicSubscription>>>;

/** The one page a subscriber keeps: their plan, and what is due. */
export default function SubscriptionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { item: s, loading, failed } = usePublic<Subscription>(`subscriptions/${id}`, 15_000);
  if (!s) {
    return (
      <PublicShell>
        {loading ? <Loader2 className="mx-auto animate-spin text-gray-300" />
          : <Notice icon={XCircle} title={failed ? 'Could not load this page' : 'Subscription not found'}>{failed ? 'Check your connection and reload.' : 'Check the link you were sent, or contact the merchant.'}</Notice>}
      </PublicShell>
    );
  }
  const note = {
    canceled: 'This subscription has ended.', paused: 'This subscription is paused.',
    trialing: `Your free trial runs until ${formatDay(s.next_billing_at)}.`,
    active: `Next invoice on ${formatDay(s.next_billing_at)}.`, past_due: `Next invoice on ${formatDay(s.next_billing_at)}.`,
  }[s.status];
  return (
    <PublicShell>
      <div className="mb-6 text-center">
        <p className="text-sm text-gray-500">{s.merchantName}</p>
        <h1 className="mt-1 text-lg font-semibold text-gray-900">{s.plan_name}</h1>
        <p className="mt-2 text-2xl font-bold text-gray-900">{formatAmount(s.amount, s.currency)} <span className="text-sm font-medium text-gray-500">{s.currency} / {s.interval}</span></p>
        <p className="mt-2 text-sm text-gray-500">{note}</p>
      </div>
      <h2 className="mb-2 text-sm font-semibold text-gray-900">Invoices</h2>
      {s.invoices.length === 0 && <p className="text-sm text-gray-500">Nothing to pay yet.</p>}
      <ul className="divide-y divide-gray-100">
        {s.invoices.map(i => (
          <li key={i.id} className="flex items-center justify-between gap-3 py-3">
            <div>
              <p className="text-sm font-medium text-gray-900">{formatAmount(i.amount, i.currency)} {i.currency}</p>
              <p className="text-xs text-gray-500">Due {formatDay(i.due_date)}</p>
            </div>
            {i.status === 'sent' || i.status === 'overdue'
              ? <Link href={`/i/${i.id}`} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Pay</Link>
              : <StatusPill status={i.status} size="sm" />}
          </li>
        ))}
      </ul>
    </PublicShell>
  );
}
