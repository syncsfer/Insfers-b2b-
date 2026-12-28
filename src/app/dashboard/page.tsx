'use client';

import { useState } from 'react';
import Link from 'next/link';
import { TrendingUp, TrendingDown, CreditCard, Users, DollarSign, Activity } from 'lucide-react';
import { StatusPill } from '@/components/ui/status-pill';
import { WalletChip } from '@/components/ui/wallet-chip';
import { ChainBadge } from '@/components/ui/chain-badge';
import { formatUSDC, formatRelativeTime } from '@/lib/utils';
import { formatAmount } from '@/lib/currencies';
import { usePayments } from '@/lib/records';
import { mockDashboardKPIs, mockVolumeChart } from '@/lib/mock-data';
import type { Currency, PaymentIntent } from '@/types';

function KPICard({
  title, value, change, note, icon: Icon,
}: {
  title: string; value: string; change?: number; note?: string; icon: React.ElementType;
}) {
  const isPositive = (change ?? 0) >= 0;
  return (
    <div className="bg-white border border-gray-200 rounded-xl p-5">
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm text-gray-500 font-medium">{title}</span>
        <div className="w-9 h-9 rounded-lg bg-gray-50 flex items-center justify-center">
          <Icon size={18} className="text-gray-400" />
        </div>
      </div>
      <div className="text-2xl font-bold text-gray-900">{value}</div>
      {note && <p className="mt-1 text-xs text-gray-400">{note}</p>}
      {change !== undefined && <div className="flex items-center gap-1 mt-1">
        {isPositive ? (
          <TrendingUp size={14} className="text-green-600" />
        ) : (
          <TrendingDown size={14} className="text-red-600" />
        )}
        <span className={`text-xs font-medium ${isPositive ? 'text-green-600' : 'text-red-600'}`}>
          {isPositive ? '+' : ''}{change}%
        </span>
        <span className="text-xs text-gray-400 ml-1">vs last period</span>
      </div>}
    </div>
  );
}

const DAY = 86_400_000;

/**
 * Totals for real payments. Currencies are never added together, since that
 * would need an exchange rate: the largest leads and the rest sit beneath it.
 */
function summarise(payments: PaymentIntent[], now: number) {
  const totals = new Map<Currency, { amount: number; count: number }>();
  for (const p of payments) {
    const t = totals.get(p.currency) ?? { amount: 0, count: 0 };
    totals.set(p.currency, { amount: t.amount + p.amount, count: t.count + 1 });
  }
  const [main, ...others] = [...totals].sort((a, b) => b[1].count - a[1].count);
  const currency = main?.[0] ?? 'USDC';
  const chart = Array.from({ length: 30 }, (_, i) => {
    const date = new Date(now - (29 - i) * DAY).toISOString().slice(0, 10);
    const day = payments.filter(p => p.currency === currency && p.confirmed_at?.startsWith(date));
    return { date, volume: day.reduce((s, p) => s + p.amount, 0), count: day.length };
  });
  return {
    currency, chart,
    volume: main?.[1].amount ?? 0,
    average: main ? Math.round(main[1].amount / main[1].count) : 0,
    others: others.map(([c, t]) => `${formatAmount(t.amount, c)} ${c}`).join(' · '),
    payers: new Set(payments.map(p => p.from_address)).size,
  };
}

export default function DashboardPage() {
  const { items: payments, real, loading, error } = usePayments();
  const [now] = useState(() => Date.now());
  const kpis = mockDashboardKPIs;
  const totals = summarise(real ? payments : [], now);
  const chart = real ? totals.chart : mockVolumeChart;
  const maxVolume = Math.max(1, ...chart.map(d => d.volume));
  const recentPayments = payments.slice(0, 8);

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-xl font-bold text-gray-900">Dashboard</h1>
        <p className="text-sm text-gray-500 mt-1">Overview of your payment activity</p>
      </div>

      {/* KPI Cards */}
      {real ? (
        <div className="grid grid-cols-4 gap-4 mb-8">
          <KPICard title="Total Volume" value={formatAmount(totals.volume, totals.currency)}
            note={totals.others ? `plus ${totals.others}` : totals.currency} icon={DollarSign} />
          <KPICard title="Successful Payments" value={payments.length.toLocaleString()} icon={CreditCard} />
          <KPICard title="Average Payment" value={formatAmount(totals.average, totals.currency)}
            note={totals.currency} icon={Activity} />
          <KPICard title="Paying Wallets" value={totals.payers.toLocaleString()} icon={Users} />
        </div>
      ) : <div className="grid grid-cols-4 gap-4 mb-8">
        <KPICard
          title="Total Volume"
          value={formatUSDC(kpis.total_volume)}
          change={kpis.total_volume_change}
          icon={DollarSign}
        />
        <KPICard
          title="Successful Payments"
          value={kpis.successful_payments.toLocaleString()}
          change={kpis.successful_payments_change}
          icon={CreditCard}
        />
        <KPICard
          title="Average Payment"
          value={formatUSDC(kpis.average_payment)}
          change={kpis.average_payment_change}
          icon={Activity}
        />
        <KPICard
          title="Active Customers"
          value={kpis.active_customers.toLocaleString()}
          change={kpis.active_customers_change}
          icon={Users}
        />
      </div>}

      {/* Volume Chart */}
      <div className="bg-white border border-gray-200 rounded-xl p-5 mb-8">
        <h2 className="text-sm font-semibold text-gray-900 mb-4">Payment Volume (30 days{real && `, ${totals.currency}`})</h2>
        <div className="h-48 flex items-end gap-1">
          {chart.map((d, i) => {
            const height = (d.volume / maxVolume) * 100;
            return (
              <div
                key={i}
                className="flex-1 bg-blue-500 rounded-t hover:bg-blue-600 transition-colors cursor-pointer group relative"
                style={{ height: `${height}%` }}
                title={`${d.date}: ${formatAmount(d.volume, real ? totals.currency : 'USDC')} (${d.count} payments)`}
              />
            );
          })}
        </div>
        <div className="flex justify-between mt-2">
          <span className="text-[10px] text-gray-400">{chart[0]?.date}</span>
          <span className="text-[10px] text-gray-400">{chart[chart.length - 1]?.date}</span>
        </div>
      </div>

      {/* Recent Payments */}
      <div className="bg-white border border-gray-200 rounded-xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200">
          <h2 className="text-sm font-semibold text-gray-900">Recent Payments</h2>
          <Link href="/dashboard/payments" className="text-xs font-medium text-blue-600 hover:text-blue-700">
            View all
          </Link>
        </div>
        <div className="divide-y divide-gray-100">
          {recentPayments.length === 0 && (
            <p className="px-5 py-10 text-center text-sm text-gray-400">
              {error ?? (loading ? 'Loading…' : 'No payments yet. They appear here within seconds of being confirmed.')}
            </p>
          )}
          {recentPayments.map((payment) => (
            <a
              key={payment.id}
              href={`/dashboard/payments/${payment.id}`}
              className="flex items-center gap-4 px-5 py-3 hover:bg-gray-50 transition-colors"
            >
              <StatusPill status={payment.status} size="sm" />
              <span className="font-semibold text-sm text-gray-900 w-24 text-right">
                {formatAmount(payment.amount, payment.currency)}
              </span>
              <div className="flex-1 min-w-0">
                <WalletChip address={payment.from_address} chain={payment.chain} showExplorer={false} />
              </div>
              <ChainBadge chain={payment.chain} />
              <span className="text-xs text-gray-400 w-24 text-right">
                {formatRelativeTime(payment.created_at)}
              </span>
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
