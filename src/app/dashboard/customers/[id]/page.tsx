'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Ban, Shield } from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { Button, Empty, Field, inputClass, Stat, useAction } from '@/components/ui/form';
import { Paid } from '@/components/ui/paid';
import { WalletChip } from '@/components/ui/wallet-chip';
import { formatAmount } from '@/lib/currencies';
import { same, useCustomers, type CustomerSummary } from '@/lib/customers';
import { formatDate, formatDay, formatRelativeTime } from '@/lib/utils';

export default function CustomerDetailPage() {
  const key = decodeURIComponent(String(useParams().id));
  const { items, loading, annotate } = useCustomers();
  const customer = items.find(c => c.key === key || c.wallets.includes(same(key)));
  return (
    <div>
      <Link href="/dashboard/customers" className="mb-4 flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-700"><ArrowLeft size={16} /> Customers</Link>
      {customer ? <Detail key={key} customer={customer} annotate={annotate} />
        : <Empty title={loading ? 'Loading…' : 'Customer not found'} />}
    </div>
  );
}

function Detail({ customer: c, annotate }: { customer: CustomerSummary; annotate: ReturnType<typeof useCustomers>['annotate'] }) {
  const [label, setLabel] = useState(c.label);
  const { run, busy } = useAction();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="break-all text-xl font-bold text-gray-900">{c.email ?? 'No email given'}</h1>
          <div className="mt-2 flex flex-wrap gap-2">{c.wallets.map(w => <WalletChip key={w} address={w} chain={w.startsWith('0x') ? 'base' : 'solana'} />)}</div>
        </div>
        {c.wallets.length > 0 && (
          <Button tone={c.blocked ? 'plain' : 'danger'} icon={c.blocked ? Shield : Ban} busy={busy}
            onClick={() => run(() => annotate(c, { blocked: !c.blocked }), c.blocked ? 'Customer unblocked' : 'Customer blocked')}>
            {c.blocked ? 'Unblock' : 'Block'}
          </Button>
        )}
      </div>
      {c.blocked && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
          Your payment pages refuse the wallets above. Nobody can stop a transfer sent straight to your address on the blockchain, or this person using a new wallet.
        </p>
      )}
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Total paid" value={<Paid paid={c.paid} />} />
        <Stat label="Payments" value={c.payments.length} />
        <Stat label="First payment" value={c.payments.length ? formatDay(c.payments.at(-1)!.created_at) : '-'} />
        <Stat label="Last payment" value={c.payments.length ? formatRelativeTime(c.payments[0].created_at) : '-'} />
      </div>
      <div className="flex max-w-md items-end gap-2">
        <div className="flex-1"><Field label="Your label"><input className={inputClass} value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. VIP, wholesale" /></Field></div>
        <Button tone="plain" busy={busy} disabled={label.trim() === c.label} onClick={() => run(() => annotate(c, { label: label.trim() }), 'Label saved')}>Save</Button>
      </div>
      <List title="Payments" empty="No payments yet" rows={c.payments.map(p => ({
        id: p.id, href: `/dashboard/payments/${p.id}`, left: formatDate(p.created_at), chain: p.chain, right: `${formatAmount(p.amount, p.currency)} ${p.currency}`,
      }))} />
      {c.openInvoices.length > 0 && <List title="Open invoices" empty="" rows={c.openInvoices.map(i => ({
        id: i.id, href: '/dashboard/invoices', left: `Due ${formatDay(i.due_date)}`, chain: null, right: `${formatAmount(i.amount, i.currency)} ${i.currency}`,
      }))} />}
    </div>
  );
}

function List({ title, empty, rows }: {
  title: string; empty: string; rows: { id: string; href: string; left: string; chain: CustomerSummary['payments'][number]['chain'] | null; right: string }[];
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      <h2 className="border-b border-gray-100 px-5 py-3 text-sm font-semibold text-gray-900">{title}</h2>
      {rows.length === 0 && <p className="px-5 py-6 text-sm text-gray-500">{empty}</p>}
      {rows.map(r => (
        <Link key={r.id} href={r.href} className="flex items-center justify-between gap-3 border-b border-gray-50 px-5 py-3 text-sm last:border-0 hover:bg-gray-50">
          <span className="text-gray-600">{r.left}</span>{r.chain && <ChainBadge chain={r.chain} />}<span className="font-semibold text-gray-900">{r.right}</span>
        </Link>
      ))}
    </div>
  );
}
