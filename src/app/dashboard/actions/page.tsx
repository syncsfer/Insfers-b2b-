'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeftRight, ArrowRight, Check, FileText, PenLine, RefreshCw, RotateCcw, Store, Timer, type LucideIcon } from 'lucide-react';
import { Button, Empty, PageHeader, Tabs, useAction } from '@/components/ui/form';
import { useActions, type Action, type ActionKind } from '@/lib/actions';
import { formatAmount } from '@/lib/currencies';
import { formatRelativeTime } from '@/lib/utils';
import type { ActionPriority } from '@/types';

const ICONS: Record<ActionKind, LucideIcon> = {
  to_sign: PenLine, stuck: AlertTriangle, overdue_invoice: FileText, subscription: RefreshCw, expiring_hold: Timer,
  refund_claim: RotateCcw, bridge: ArrowLeftRight, account_setup: Store, other: AlertTriangle,
};
const COLORS: Record<ActionPriority, string> = {
  critical: 'border-red-200 bg-red-50 text-red-700', high: 'border-orange-200 bg-orange-50 text-orange-700',
  medium: 'border-amber-200 bg-amber-50 text-amber-700', low: 'border-gray-200 bg-gray-50 text-gray-600',
};
type Tab = 'all' | ActionPriority | 'dismissed';

export default function ActionsPage() {
  const { open, done, loading, error, dismiss, restore } = useActions();
  const [tab, setTab] = useState<Tab>('all');
  const shown = tab === 'dismissed' ? done : open.filter(a => tab === 'all' || a.priority === tab);
  return (
    <div>
      <PageHeader title="Action Center" description="Things that need you, most urgent first. They clear by themselves once dealt with." />
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'all', label: 'All', count: open.length },
        ...(['critical', 'high', 'medium', 'low'] as const).map(p => ({ value: p, label: p[0].toUpperCase() + p.slice(1), count: open.filter(a => a.priority === p).length })),
        { value: 'dismissed', label: 'Dismissed', count: done.length },
      ]} />
      {shown.length === 0
        ? <Empty title={error ?? (loading ? 'Loading…' : 'All clear')}>{!loading && !error && 'Nothing here needs you right now.'}</Empty>
        : <div className="space-y-3">{shown.map(a => <Card key={a.key} action={a} dismissed={tab === 'dismissed'} onToggle={() => (tab === 'dismissed' ? restore(a.key) : dismiss(a.key))} />)}</div>}
    </div>
  );
}

function Card({ action: a, dismissed, onToggle }: { action: Action; dismissed: boolean; onToggle: () => Promise<unknown> }) {
  const { run, busy } = useAction();
  const Icon = ICONS[a.kind];
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-xl border border-gray-200 bg-white p-4">
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${COLORS[a.priority]}`}><Icon size={16} /></div>
      <div className="min-w-0 flex-1">
        <h3 className="text-sm font-semibold text-gray-900">{a.title} <span className={`ml-1 rounded-full border px-2 py-0.5 text-[11px] capitalize ${COLORS[a.priority]}`}>{a.priority}</span></h3>
        <p className="mt-0.5 text-[13px] text-gray-500">{a.description}</p>
        <p suppressHydrationWarning className="mt-1 text-xs text-gray-400">{formatRelativeTime(a.at)}{a.amount !== null && <span className="ml-3 font-medium text-gray-700">{formatAmount(a.amount, a.currency)} {a.currency}</span>}</p>
      </div>
      <Button small tone="plain" icon={Check} busy={busy} onClick={() => run(onToggle)}>{dismissed ? 'Restore' : 'Dismiss'}</Button>
      <Link href={a.href} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700">Open <ArrowRight size={12} /></Link>
    </div>
  );
}
