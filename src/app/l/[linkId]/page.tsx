'use client';

import { useState, use } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { Zap, Clock, ShieldCheck, AlertCircle, ExternalLink, Loader2 } from 'lucide-react';
import { MerchantMark } from '@/components/ui/merchant-mark';
import { PhoneQr } from '@/components/pay-by-phone';
import { ChainBadge } from '@/components/ui/chain-badge';
import { useToast } from '@/components/ui/toast';
import { getCoin, formatAmount } from '@/lib/currencies';
import { mockPaymentLinks } from '@/lib/mock-data';
import { useCollection } from '@/lib/use-collection';
import { usePublicItem } from '@/lib/records';
import { decodeLink } from '@/lib/portable-link';
import { networkLabel } from '@/lib/settlement';
import { useCurrencySettings } from '@/lib/currency-settings';
import type { Chain, PaymentLink } from '@/types';

export default function PublicPaymentLinkPage({ params }: { params: Promise<{ linkId: string }> }) {
  const { linkId } = use(params);
  const { toast } = useToast();
  const router = useRouter();
  const data = useSearchParams().get('d');

  // Terms carried in the URL work in any browser. The dashboard's local store
  // only resolves in the browser that created the link.
  const { item, loading, failed } = usePublicItem(linkId);
  const stored = item?.kind === 'link' ? item.link : null;
  const merchant = item?.merchantName ?? 'Acme Corp';
  const portable = stored ?? decodeLink(linkId, data);
  const { items: links } = useCollection<PaymentLink>('payment-links', mockPaymentLinks);
  const link = portable ?? links.find(l => l.id === linkId) ?? null;
  const { settings } = useCurrencySettings();

  const [selectedChain, setSelectedChain] = useState<Chain>('base');
  const [customAmount, setCustomAmount] = useState('');
  const [paying, setPaying] = useState(false);

  const coin = getCoin(link?.currency);
  // The payer's typed amount is in whole units; storage is minor units, and the
  // divisor differs per coin (yen has no subunit).
  const effectiveAmount = link?.amount ?? (customAmount ? Math.round(parseFloat(customAmount) * coin.minorUnits) : 0);
  const isInactive = !!link && !link.active;
  // The merchant may have stopped accepting this currency since the link was
  // made. Taking payment in it anyway would settle into a currency they have
  // turned off, so the link stops working rather than quietly ignoring that.
  const currencyDropped = !portable && !!link && !settings.enabled.includes(link.currency);
  const usableChains = link ? link.chains.filter(c => portable || settings.networks.includes(c)) : [];
  const noNetwork = !!link && !currencyDropped && usableChains.length === 0;
  // Falls back to the link's first network until the payer picks one, which
  // also keeps the selection valid if the merchant changes the coin.
  const activeChain = usableChains.includes(selectedChain)
    ? selectedChain
    : usableChains[0] ?? 'base';

  function handlePay() {
    if (!link) return;
    if (!effectiveAmount || effectiveAmount <= 0) {
      toast('Please enter an amount');
      return;
    }
    setPaying(true);
    const query = new URLSearchParams({ chain: activeChain });
    if (!stored && portable && data) query.set('d', data);
    router.push(`/checkout/sess_${link.id}_${effectiveAmount}?${query}`);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 size={24} className="animate-spin text-gray-300" />
      </div>
    );
  }
  if (failed && !portable) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center px-6 text-center">
        <div>
          <h1 className="text-lg font-semibold text-gray-900">We couldn’t load this link</h1>
          <p className="mt-2 text-sm text-gray-500">Check your connection and reload the page.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Top bar */}
      <div className="bg-white border-b border-gray-200">
        <div className="max-w-md mx-auto px-6 h-14 flex items-center">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-lg bg-blue-600 flex items-center justify-center">
              <Zap size={14} className="text-white" />
            </div>
            <span className="text-sm font-semibold text-gray-900">Chain Payments</span>
          </div>
        </div>
      </div>

      <div className="flex-1 flex items-start justify-center px-4 pt-10 pb-10">
        <div className="w-full max-w-md">
          {!link || isInactive || currencyDropped || noNetwork ? (
            <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
              <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
                <AlertCircle size={20} className="text-gray-400" />
              </div>
              <h2 className="text-lg font-semibold text-gray-900">Link unavailable</h2>
              <p className="text-sm text-gray-500 mt-2">
                {!link
                  ? 'We couldn’t find a payment link at this address. Check the URL with whoever sent it.'
                  : currencyDropped
                    ? `${coin.name} is no longer accepted here. Ask the merchant for a link in a currency they take.`
                    : noNetwork
                      ? 'None of this link’s networks are currently accepted. Ask the merchant for an updated link.'
                      : 'This payment link has been disabled by the merchant.'}
              </p>
            </div>
          ) : (
            <>
              {/* Merchant header */}
              <div className="bg-white rounded-t-xl border border-gray-200 border-b-0 p-6 text-center">
                <div className="mb-3"><MerchantMark name={merchant} brand={item?.brand} /></div>
                <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">{merchant}</p>
                <h1 className="text-xl font-bold text-gray-900 mt-1">{link.name}</h1>
              </div>

              {/* Amount */}
              <div className="bg-white border border-gray-200 border-t-0 p-6">
                {link.amount !== null ? (
                  <div className="text-center mb-6">
                    <div className="text-4xl font-bold text-gray-900">
                      {formatAmount(link.amount, coin.symbol)}
                    </div>
                    <div className="text-xs text-gray-500 mt-1">{coin.symbol} · {coin.name}</div>
                  </div>
                ) : (
                  <div className="mb-6">
                    <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">
                      Amount in {coin.symbol}
                    </label>
                    <div className="relative mt-2">
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-lg font-semibold">{coin.sign}</span>
                      <input
                        type="number"
                        inputMode="decimal"
                        value={customAmount}
                        onChange={e => setCustomAmount(e.target.value.replace(/[^0-9.]/g, ''))}
                        placeholder={coin.precision === 0 ? '0' : '0.00'}
                        className="w-full pl-8 pr-16 py-3 text-2xl font-semibold border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-gray-400 font-medium">{coin.symbol}</span>
                    </div>
                  </div>
                )}

                {/* Network selector */}
                <div className="mb-5">
                  <p className="text-xs font-medium text-gray-500 mb-2">Choose network</p>
                  <div className="flex flex-wrap gap-2">
                    {usableChains.map(c => (
                      <button
                        key={c}
                        onClick={() => setSelectedChain(c)}
                        className={`px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                          activeChain === c ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:bg-gray-50'
                        }`}
                      >
                        <ChainBadge chain={c} />
                        <span className="sr-only">{networkLabel(c)}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Pay button */}
                <button
                  onClick={handlePay}
                  disabled={paying || (link.amount === null && !customAmount)}
                  style={{ backgroundColor: item?.brand.color ?? '#2563eb' }}
                  className="w-full h-12 text-white text-sm font-semibold rounded-lg hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {paying ? (
                    <>
                      <Clock size={16} className="animate-spin" />
                      Opening checkout...
                    </>
                  ) : (
                    <>
                      {effectiveAmount > 0 ? `Pay ${formatAmount(effectiveAmount, coin.symbol)}` : 'Continue'}
                      <ExternalLink size={14} />
                    </>
                  )}
                </button>

                <PhoneQr className="mt-5" />

                <div className="mt-4 flex items-center justify-center gap-1.5 text-[11px] text-gray-400">
                  <ShieldCheck size={11} />
                  Secured by on-chain {coin.symbol} payments
                </div>
                {item?.brand.supportEmail && (
                  <p className="mt-2 text-center text-[11px] text-gray-400">Questions? <a href={`mailto:${item.brand.supportEmail}`} className="text-blue-600">{item.brand.supportEmail}</a></p>
                )}
              </div>
            </>
          )}

          <p className="text-center mt-5">
            <Link href="/security" className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-blue-500 transition-colors">
              <ShieldCheck size={11} /> Secured by <span className="font-medium">Chain Payments</span>
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
