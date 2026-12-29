'use client';

import { useState, use } from 'react';
import Link from 'next/link';
import { FileText, Printer, CheckCircle2, Clock, AlertCircle, Zap, ExternalLink, ShieldCheck, Loader2 } from 'lucide-react';
import { StatusPill } from '@/components/ui/status-pill';
import { PhoneQr } from '@/components/pay-by-phone';
import { ChainBadge } from '@/components/ui/chain-badge';
import { MerchantMark } from '@/components/ui/merchant-mark';
import { formatDate, formatDay } from '@/lib/utils';
import { getCoin, formatAmount } from '@/lib/currencies';
import { mockInvoices, mockCustomers, mockReceipts } from '@/lib/mock-data';
import { useCollection } from '@/lib/use-collection';
import { usePublicItem } from '@/lib/records';
import { payableChains } from '@/lib/settlement';
import type { PublicBrand } from '@/lib/settings';
import type { Chain, Invoice } from '@/types';

export default function PublicInvoicePage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const { invoiceId } = use(params);
  const [selectedChain, setSelectedChain] = useState<Chain>('base');
  const [paying, setPaying] = useState(false);

  // Same store the dashboard writes to, so an invoice just created resolves here.
  const { items: invoices } = useCollection<Invoice>('invoices', mockInvoices);
  const { item, loading, failed } = usePublicItem(invoiceId);
  const stored = item?.kind === 'invoice' ? item.invoice : null;
  const invoice = stored ?? invoices.find(inv => inv.id === invoiceId) ?? null;

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 size={24} className="animate-spin text-gray-300" />
      </div>
    );
  }

  if (!invoice) return <InvoiceNotFound failed={failed} />;

  return <InvoiceView invoice={invoice} merchantName={stored ? item!.merchantName : null} brand={item?.brand ?? null} selectedChain={selectedChain} setSelectedChain={setSelectedChain} paying={paying} setPaying={setPaying} />;
}

function InvoiceNotFound({ failed }: { failed: boolean }) {
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6">
      <div className="w-full max-w-md bg-white rounded-xl border border-gray-200 p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
          <AlertCircle size={20} className="text-gray-400" />
        </div>
        <h2 className="text-lg font-semibold text-gray-900">{failed ? 'We couldn’t load this invoice' : 'Invoice not found'}</h2>
        <p className="text-sm text-gray-500 mt-2">
          {failed
            ? 'Check your connection and reload the page.'
            : 'We couldn’t find an invoice at this address. Check the link with whoever sent it.'}
        </p>
      </div>
    </div>
  );
}

function InvoiceView({
  invoice, merchantName, selectedChain, setSelectedChain, paying, setPaying, brand,
}: {
  invoice: Invoice;
  /** Null for sample invoices, which have no account behind them. */
  merchantName: string | null;
  selectedChain: Chain;
  setSelectedChain: (c: Chain) => void;
  paying: boolean;
  setPaying: (p: boolean) => void;
  brand: PublicBrand | null;
}) {
  // Only sample invoices name a sample customer.
  const customer = merchantName ? null : mockCustomers.find(c => c.id === invoice.customer_id);
  const coin = getCoin(invoice.currency);

  const isPaid = invoice.status === 'paid';
  const isVoid = invoice.status === 'void';
  // Paid invoices link through to the receipt for the payment that settled them.
  const receiptHref = invoice.payment_intent_id
    ? merchantName ? `/r/${invoice.payment_intent_id}` : mockReceipts.find(r => r.payment_intent_id === invoice.payment_intent_id)?.receipt_url ?? null
    : null;
  const isOverdue = new Date(invoice.due_date) < new Date() && !isPaid && !isVoid;
  // Only the networks this invoice's coin settles on.
  const chains: Chain[] = invoice.payout ? payableChains(invoice.currency, invoice.payout) : coin.networks;
  const activeChain = chains.includes(selectedChain) ? selectedChain : chains[0];

  function handlePay() {
    setPaying(true);
    setTimeout(() => {
      window.location.href = `/checkout/sess_${invoice.id}?chain=${activeChain}`;
    }, 600);
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Top bar */}
      <div className="bg-white border-b border-gray-200 print:hidden">
        <div className="max-w-3xl mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center">
              <Zap size={14} className="text-white" />
            </div>
            <span className="text-sm font-semibold text-gray-900">Chain Payments</span>
          </div>
          <button onClick={() => window.print()} className="flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900">
            <Printer size={14} /> Print or save as PDF
          </button>
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-6 py-10">
        {/* Status banner */}
        {isPaid && (
          <div className="mb-6 bg-green-50 border border-green-200 rounded-xl p-4 flex items-center gap-3">
            <CheckCircle2 size={20} className="text-green-600" />
            <div>
              <p className="text-sm font-semibold text-green-900">Invoice paid</p>
              <p className="text-xs text-green-700">Paid on {invoice.paid_at ? formatDate(invoice.paid_at) : 'recently'}</p>
            </div>
          </div>
        )}
        {isOverdue && (
          <div className="mb-6 bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3">
            <AlertCircle size={20} className="text-red-600" />
            <div>
              <p className="text-sm font-semibold text-red-900">Invoice overdue</p>
              <p className="text-xs text-red-700">Due {formatDay(invoice.due_date)}</p>
            </div>
          </div>
        )}
        {isVoid && (
          <div className="mb-6 bg-gray-50 border border-gray-200 rounded-xl p-4 flex items-center gap-3">
            <FileText size={20} className="text-gray-500" />
            <div>
              <p className="text-sm font-semibold text-gray-900">Invoice voided</p>
              <p className="text-xs text-gray-600">This invoice has been canceled</p>
            </div>
          </div>
        )}

        {/* Invoice card */}
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          {/* Header */}
          <div className="p-8 border-b border-gray-100">
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Invoice</p>
                {/* A heading, not a styled paragraph — this is the page's
                    subject, and the only landmark a screen reader has here. */}
                <h1 className="text-lg font-bold text-gray-900 font-mono mt-1">{invoice.id}</h1>
              </div>
              <div className="flex items-center gap-3">
                <StatusPill status={invoice.status} />
                {merchantName && <MerchantMark name={merchantName} brand={brand} />}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-8 mt-8">
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">From</p>
                <p className="text-sm font-semibold text-gray-900">{merchantName ?? 'Acme Corp'}</p>
                {(brand?.supportEmail || !merchantName) && <p className="text-xs text-gray-500">{brand?.supportEmail ?? 'billing@acme.com'}</p>}
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Billed to</p>
                {customer && <p className="text-sm font-semibold text-gray-900">{customer.label}</p>}
                <p className="text-xs text-gray-500">{invoice.customer_email}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Issued</p>
                <p className="text-sm text-gray-900">{formatDate(invoice.created_at)}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-gray-500 mb-1">Due date</p>
                <p className={`text-sm ${isOverdue ? 'text-red-600 font-semibold' : 'text-gray-900'}`}>
                  {formatDay(invoice.due_date)}
                </p>
              </div>
            </div>
          </div>

          {/* Line items */}
          <div className="px-8 py-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs uppercase text-gray-400 border-b border-gray-100">
                  <th className="text-left pb-3 font-medium">Description</th>
                  <th className="text-right pb-3 font-medium">Qty</th>
                  <th className="text-right pb-3 font-medium">Unit</th>
                  <th className="text-right pb-3 font-medium">Amount</th>
                </tr>
              </thead>
              <tbody>
                {invoice.items.map((item, i) => (
                  <tr key={i} className="border-b border-gray-50 last:border-0">
                    <td className="py-3 text-gray-900">{item.description}</td>
                    <td className="py-3 text-right text-gray-600">{item.quantity}</td>
                    <td className="py-3 text-right text-gray-600">{formatAmount(item.unit_price, coin.symbol)}</td>
                    <td className="py-3 text-right font-medium text-gray-900">{formatAmount(item.amount, coin.symbol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Total */}
          <div className="px-8 py-5 bg-gray-50 border-t border-gray-100">
            <div className="flex justify-between items-baseline">
              <div className="text-sm text-gray-500">Total</div>
              <div className="text-right">
                <div className="text-2xl font-bold text-gray-900">{formatAmount(invoice.amount, coin.symbol)}</div>
                <div className="text-xs text-gray-500 mt-0.5">{coin.symbol} · {coin.name}</div>
              </div>
            </div>
          </div>

          {/* Memo */}
          {invoice.memo && (
            <div className="px-8 py-4 border-t border-gray-100">
              <p className="text-xs font-medium text-gray-500 mb-1">Memo</p>
              <p className="text-sm text-gray-700">{invoice.memo}</p>
            </div>
          )}
        </div>

        {!isPaid && !isVoid && <PhoneQr print className="mt-6" />}

        {/* Pay section */}
        {!isPaid && !isVoid && (
          <div className="mt-6 bg-white rounded-xl border border-gray-200 p-6 print:hidden">
            <h2 className="text-base font-semibold text-gray-900 mb-4">Pay with {coin.symbol}</h2>
            <div>
              <p className="text-xs font-medium text-gray-500 mb-2">Choose network</p>
              <div className="flex flex-wrap gap-2">
                {chains.map(c => (
                  <button
                    key={c}
                    onClick={() => setSelectedChain(c)}
                    className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                      activeChain === c ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                    }`}
                  >
                    <ChainBadge chain={c} />
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={handlePay}
              disabled={paying}
              style={{ backgroundColor: brand?.color ?? '#2563eb' }}
              className="w-full mt-5 h-12 text-white text-sm font-semibold rounded-lg hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {paying ? (
                <>
                  <Clock size={16} className="animate-spin" />
                  Opening checkout...
                </>
              ) : (
                <>
                  Pay {formatAmount(invoice.amount, coin.symbol)}
                  <ExternalLink size={14} />
                </>
              )}
            </button>

            <p className="text-[11px] text-gray-400 text-center mt-3">
              You&rsquo;ll be redirected to a secure checkout to complete payment with your wallet.
            </p>
            <PhoneQr invoiceId={merchantName ? invoice.id : null} className="mt-5" />
          </div>
        )}

        {isPaid && receiptHref && (
          <div className="mt-6 text-center">
            <Link href={receiptHref} className="text-sm text-blue-600 hover:text-blue-700 font-medium">
              View receipt →
            </Link>
          </div>
        )}

        <p className="text-center mt-6">
          <Link href="/security" className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-blue-500 transition-colors">
            <ShieldCheck size={11} /> Secured by <span className="font-medium">Chain Payments</span>
          </Link>
        </p>
      </div>
    </div>
  );
}
