'use client';

import { use } from 'react';
import Link from 'next/link';
import { CheckCircle2, Copy, ExternalLink, Loader2, Printer, ShieldCheck, Zap } from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinBadge } from '@/components/ui/coin-badge';
import { useCopy } from '@/components/ui/form';
import { MerchantMark } from '@/components/ui/merchant-mark';
import { formatAmount } from '@/lib/currencies';
import { mockPayments, mockReceipts, mockReceiptSettings } from '@/lib/mock-data';
import { usePublic } from '@/lib/records';
import type { PublicReceipt } from '@/lib/server/records';
import { explorerTxUrl, networkLabel } from '@/lib/settlement';
import { formatDate, truncateAddress } from '@/lib/utils';

/** The example receipts linked from sample data. */
function sampleReceipt(id: string): PublicReceipt | null {
  const receipt = mockReceipts.find(r => r.id === id);
  const payment = mockPayments.find(p => p.id === receipt?.payment_intent_id);
  return receipt && payment ? {
    id: receipt.id, amount: receipt.amount, currency: payment.currency, chain: receipt.chain, hash: receipt.tx_hash ?? '',
    from: payment.from_address, to: payment.to_address, paidAt: payment.confirmed_at ?? receipt.created_at,
    description: payment.description ?? 'Payment', merchantName: mockReceiptSettings.from_name || 'Acme Corp',
    brand: { color: '#2563eb', logo: null, supportEmail: null }, footer: mockReceiptSettings.footer_message, showTransaction: true,
  } : null;
}

export default function PublicReceiptPage({ params }: { params: Promise<{ receiptId: string }> }) {
  const { receiptId } = use(params);
  const { item, loading, failed } = usePublic<PublicReceipt>(`receipts/${encodeURIComponent(receiptId)}`);
  const receipt = item ?? sampleReceipt(receiptId);

  if (receipt) return <ReceiptView receipt={receipt} />;
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 px-6 text-center">
      {loading ? <Loader2 size={24} className="animate-spin text-gray-300" /> : (
        <div>
          <h1 className="text-lg font-semibold text-gray-900">{failed ? 'We couldn’t load this receipt' : 'Receipt not found'}</h1>
          <p className="mt-2 text-sm text-gray-500">{failed ? 'Check your connection and reload the page.' : 'Check the link with whoever sent it.'}</p>
        </div>
      )}
    </div>
  );
}

function ReceiptView({ receipt: r }: { receipt: PublicReceipt }) {
  const copy = useCopy();
  const amount = formatAmount(r.amount, r.currency);
  const facts: [string, React.ReactNode][] = [
    ['From', <><span className="font-semibold">{r.merchantName}</span>{r.brand.supportEmail && <span className="block text-xs text-gray-500">{r.brand.supportEmail}</span>}</>],
    ['Paid by', <span key="by" className="font-mono text-xs">{truncateAddress(r.from)}</span>],
    ['Date paid', formatDate(r.paidAt)],
    ['Payment method', `${r.currency} on ${networkLabel(r.chain)}`],
  ];
  return (
    <div className="min-h-screen bg-gray-50">
      <div className="border-b border-gray-200 bg-white print:hidden">
        <div className="mx-auto flex h-14 max-w-2xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600"><Zap size={14} className="text-white" /></div>
            <span className="text-sm font-semibold text-gray-900">Chain Payments</span>
          </div>
          <button onClick={() => window.print()} className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900">
            <Printer size={14} /> Print or save as PDF
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-2xl px-6 py-10">
        <div className="mb-6 flex items-center gap-3 rounded-xl border border-green-200 bg-green-50 p-4">
          <CheckCircle2 size={20} className="shrink-0 text-green-600" />
          <p className="text-sm font-semibold text-green-900">Payment received</p>
        </div>

        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <div className="border-b border-gray-100 p-8">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Receipt</p>
                <h1 className="mt-1 break-all font-mono text-lg font-bold text-gray-900">{r.id}</h1>
              </div>
              <div className="shrink-0"><MerchantMark name={r.merchantName} brand={r.brand} /></div>
            </div>
            <dl className="mt-8 grid grid-cols-2 gap-8">
              {facts.map(([label, value]) => (
                <div key={label}><dt className="mb-1 text-xs font-medium text-gray-500">{label}</dt><dd className="text-sm text-gray-900">{value}</dd></div>
              ))}
            </dl>
          </div>
          <div className="flex justify-between gap-4 px-8 py-6 text-sm">
            <span className="text-gray-900">{r.description}</span><span className="font-medium text-gray-900">{amount}</span>
          </div>
          <div className="flex items-center justify-between border-t border-gray-100 bg-gray-50 px-8 py-5">
            <span className="text-sm text-gray-500">Total paid</span>
            <span className="flex items-center gap-3"><span className="text-2xl font-bold text-gray-900">{amount}</span><CoinBadge currency={r.currency} size="sm" /></span>
          </div>
          {r.showTransaction && r.hash && (
            <div className="space-y-2.5 border-t border-gray-100 px-8 py-5 text-xs">
              <div className="flex items-center justify-between"><span className="text-gray-500">Network</span><ChainBadge chain={r.chain} /></div>
              <div className="flex items-center justify-between">
                <span className="text-gray-500">Transaction</span>
                <span className="flex items-center gap-1.5">
                  <a href={explorerTxUrl(r.chain, r.hash)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-mono text-blue-600">
                    {truncateAddress(r.hash)} <ExternalLink size={12} className="print:hidden" />
                  </a>
                  <button aria-label="Copy transaction" onClick={() => copy(r.hash, 'Transaction')} className="text-gray-300 hover:text-gray-500 print:hidden"><Copy size={12} /></button>
                </span>
              </div>
            </div>
          )}
          {r.footer && <p className="border-t border-gray-100 px-8 py-4 text-xs text-gray-600">{r.footer}</p>}
        </div>

        <p className="mt-6 text-center print:hidden">
          <Link href="/security" className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-blue-500">
            <ShieldCheck size={11} /> Secured by <span className="font-medium">Chain Payments</span>
          </Link>
        </p>
      </div>
    </div>
  );
}
