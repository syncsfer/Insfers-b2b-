'use client';

import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { Button, Empty, PageHeader, Stat } from '@/components/ui/form';
import { formatAmount, getCoin } from '@/lib/currencies';
import { usePayments } from '@/lib/records';
import { networkLabel } from '@/lib/settlement';
import { useRefunds } from '@/lib/transfers';
import { cn } from '@/lib/utils';
import type { Chain, Currency, PaymentIntent, Refund } from '@/types';

const PERIODS = [['7d', 7], ['30d', 30], ['90d', 90], ['12m', 365]] as const;
const DAY = 86_400_000;
const day = (iso: string | number) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export default function ReportingPage() {
  const payments = usePayments();
  const refunds = useRefunds();
  const [days, setDays] = useState<number>(30);
  const [picked, setPicked] = useState<Currency | null>(null);
  // Fixed when the page opens, so the figures do not drift while it is read.
  const [now] = useState(() => Date.now());
  const since = now - days * DAY;

  const received = payments.items.filter(p => p.status === 'succeeded' && new Date(p.created_at).getTime() >= since);
  const returned = refunds.items.filter(r => r.status === 'completed' && new Date(r.completed_at ?? r.created_at).getTime() >= since);
  const currencies = [...new Set([...received, ...returned].map(x => x.currency))];
  const currency = picked && currencies.includes(picked) ? picked : currencies[0];

  return (
    <div>
      <PageHeader title="Reporting" description="Confirmed payments and refunds. Each currency is reported on its own.">
        <div className="flex rounded-lg bg-gray-100 p-0.5">
          {PERIODS.map(([label, value]) => (
            <button key={label} onClick={() => setDays(value)} aria-pressed={days === value}
              className={cn('rounded-md px-3 py-1.5 text-xs font-medium', days === value ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500')}>{label}</button>
          ))}
        </div>
        <Button tone="plain" icon={Download} disabled={!received.length && !returned.length} onClick={() => exportCsv(received, returned, days)}>Export CSV</Button>
      </PageHeader>
      {currencies.length > 1 && (
        <div className="mb-5 flex gap-2">
          {currencies.map(c => (
            <button key={c} onClick={() => setPicked(c)} aria-pressed={c === currency}
              className={cn('rounded-full border px-3 py-1 text-xs font-semibold', c === currency ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600')}>{c}</button>
          ))}
        </div>
      )}
      {currency
        ? <Report currency={currency} days={days} now={now} received={received.filter(p => p.currency === currency)} returned={returned.filter(r => r.currency === currency)} />
        : <Empty title={payments.error ?? (payments.loading ? 'Loading…' : 'No payments in this period')}>{!payments.loading && 'Reports fill in as customers pay you.'}</Empty>}
    </div>
  );
}

function Report({ currency, days, now, received, returned }: {
  currency: Currency; days: number; now: number; received: PaymentIntent[]; returned: Refund[];
}) {
  const gross = received.reduce((sum, p) => sum + p.amount, 0);
  const refunded = returned.reduce((sum, r) => sum + r.amount, 0);
  const money = (minor: number) => `${minor < 0 ? '-' : ''}${formatAmount(Math.abs(minor), currency)}`;

  /** One bar a day, or a week when there would be too many to read. */
  const bars = useMemo(() => {
    const size = days > 90 ? 7 : 1;
    const count = Math.ceil(days / size);
    const start = now - count * size * DAY;
    const totals = Array.from({ length: count }, (_, i) => ({ from: start + i * size * DAY, total: 0 }));
    for (const p of received) {
      const i = Math.floor((new Date(p.created_at).getTime() - start) / (size * DAY));
      totals[Math.min(Math.max(i, 0), count - 1)].total += p.amount;
    }
    return totals;
  }, [received, days, now]);
  const top = Math.max(...bars.map(b => b.total), 1);

  const networks = new Map<Chain, { count: number; total: number }>();
  for (const p of received) {
    const n = networks.get(p.chain) ?? { count: 0, total: 0 };
    networks.set(p.chain, { count: n.count + 1, total: n.total + p.amount });
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Received" value={money(gross)} note={currency} />
        <Stat label="Refunded" value={money(refunded)} note={`${returned.length} refund${returned.length === 1 ? '' : 's'}`} />
        <Stat label="Net" value={money(gross - refunded)} note={currency} />
        <Stat label="Payments" value={received.length} note={received.length ? `${money(Math.round(gross / received.length))} on average` : undefined} />
      </div>
      <div className="rounded-xl border border-gray-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-gray-900">{days > 90 ? 'Received each week' : 'Received each day'}</h2>
        <p className="mb-4 text-xs text-gray-400">Highest: {money(Math.max(...bars.map(b => b.total)))} {currency}</p>
        <div className="flex h-48 items-end gap-0.5 border-b border-gray-200">
          {bars.map(b => (
            <div key={b.from} role="img" title={`${day(b.from)}: ${money(b.total)}`} aria-label={`${day(b.from)}: ${money(b.total)}`} className="group flex h-full flex-1 items-end">
              <div className="w-full rounded-t bg-blue-500 group-hover:bg-blue-700" style={{ height: `${b.total / top * 100}%` }} />
            </div>
          ))}
        </div>
        <div className="mt-2 flex justify-between text-[11px] text-gray-400"><span>{day(bars[0].from)}</span><span>{day(now)}</span></div>
      </div>
      <div className="rounded-xl border border-gray-200 bg-white p-5">
        <h2 className="mb-4 text-sm font-semibold text-gray-900">Received by network</h2>
        {networks.size === 0 && <p className="text-sm text-gray-500">No payments in this period.</p>}
        <div className="space-y-3">
          {[...networks].sort((a, b) => b[1].total - a[1].total).map(([chain, n]) => (
            <div key={chain} className="flex items-center gap-4 text-sm">
              <span className="w-36 text-gray-700">{networkLabel(chain)}</span>
              <div className="h-3 flex-1 overflow-hidden rounded-full bg-gray-100"><div className="h-full rounded-full bg-blue-500" style={{ width: `${n.total / gross * 100}%` }} /></div>
              <span className="w-28 text-right font-semibold tabular-nums text-gray-900">{money(n.total)}</span>
              <span className="w-24 text-right text-xs text-gray-400">{n.count} payment{n.count === 1 ? '' : 's'}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function exportCsv(payments: PaymentIntent[], refunds: Refund[], days: number) {
  // A leading apostrophe stops a spreadsheet from running a cell as a formula.
  const cell = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replaceAll('"', '""')}"`;
  const plain = (minor: number, currency: Currency) => (minor / getCoin(currency).minorUnits).toFixed(getCoin(currency).precision);
  const rows = [
    ...payments.map(p => ['payment', p.id, p.created_at, plain(p.amount, p.currency), p.currency, networkLabel(p.chain), p.customer_email ?? '', p.from_address, p.tx_hash ?? '']),
    ...refunds.map(r => ['refund', r.id, r.completed_at ?? r.created_at, plain(r.amount, r.currency), r.currency, networkLabel(r.chain), r.recipient_email ?? '', '', r.tx_hash ?? '']),
  ].sort((a, b) => b[2].localeCompare(a[2]));
  const csv = [['type', 'id', 'date', 'amount', 'currency', 'network', 'customer_email', 'from_wallet', 'transaction'], ...rows]
    .map(row => row.map(cell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${csv}`], { type: 'text/csv' }));
  Object.assign(document.createElement('a'), { href: url, download: `payments-last-${days}-days.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
}
