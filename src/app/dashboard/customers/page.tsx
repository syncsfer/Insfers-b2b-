'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search } from 'lucide-react';
import { DataTable, type Column } from '@/components/ui/data-table';
import { inputClass, PageHeader } from '@/components/ui/form';
import { Paid } from '@/components/ui/paid';
import { WalletChip } from '@/components/ui/wallet-chip';
import { useCustomers, type CustomerSummary } from '@/lib/customers';
import { formatRelativeTime } from '@/lib/utils';

export default function CustomersPage() {
  const router = useRouter();
  const { items, loading, error } = useCustomers();
  const [search, setSearch] = useState('');
  const q = search.trim().toLowerCase();
  const shown = items.filter(c => !q || [c.key, c.label, ...c.wallets].some(v => v.toLowerCase().includes(q)));

  const columns: Column<CustomerSummary>[] = [
    {
      key: 'customer', header: 'Customer', width: '240px',
      render: c => (
        <div>
          <div className="text-sm font-medium text-gray-900">{c.email ?? 'No email given'}</div>
          {c.label && <div className="text-[11px] text-gray-500">{c.label}</div>}
        </div>
      ),
    },
    { key: 'wallet', header: 'Wallet', width: '180px', render: c => (c.wallets[0] ? <WalletChip address={c.wallets[0]} showExplorer={false} /> : <span className="text-xs text-gray-400">Has not paid yet</span>) },
    { key: 'paid', header: 'Total paid', width: '160px', align: 'right', render: c => <Paid paid={c.paid} /> },
    { key: 'count', header: 'Payments', width: '90px', align: 'right', render: c => c.payments.length },
    { key: 'last', header: 'Last payment', width: '120px', render: c => <span className="text-xs text-gray-500">{c.payments[0] ? formatRelativeTime(c.payments[0].created_at) : '-'}</span> },
    { key: 'open', header: 'Open invoices', width: '110px', align: 'right', render: c => c.openInvoices.length || '-' },
    { key: 'status', header: '', width: '90px', render: c => c.blocked && <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">Blocked</span> },
  ];

  return (
    <div>
      <PageHeader title="Customers" description="Everyone who has paid you or been sent an invoice" />
      <div className="relative mb-4 max-w-md">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input className={`${inputClass} pl-9`} placeholder="Search by email, wallet or label" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <DataTable columns={columns} data={shown} keyExtractor={c => c.key}
          onRowClick={c => router.push(`/dashboard/customers/${encodeURIComponent(c.key)}`)}
          emptyMessage={error ?? (loading ? 'Loading…' : q ? 'No customers match' : 'No customers yet. They appear here when they pay.')} />
      </div>
    </div>
  );
}
