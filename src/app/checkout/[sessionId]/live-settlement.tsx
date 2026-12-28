'use client';

import { AlertTriangle, Check, Copy, ExternalLink, Loader2, X, Wallet } from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { formatAmount, getCoin } from '@/lib/currencies';
import { truncateAddress, getExplorerUrl } from '@/lib/utils';
import { IS_TESTNET, TESTNET_LABELS, FAUCETS } from '@/lib/settlement';
import type { Settlement } from '@/hooks/use-settlement';
import type { Chain, Currency } from '@/types';

/**
 * The real payment flow: one ERC-20 transfer, signed by the payer.
 *
 * Distinct from the simulated flow so neither pretends to be the other. Every
 * figure here comes from the chain — the balance is read from the token
 * contract, the hash is the real one, and failures surface the wallet's own
 * message rather than a stock sentence.
 */
export function LiveSettlement({
  settlement, amountMinor, currency, chain, merchantName, onDone,
}: {
  settlement: Settlement;
  amountMinor: number;
  currency: Currency;
  chain: Chain;
  merchantName: string;
  onDone?: () => void;
}) {
  const coin = getCoin(currency);
  const money = (minor: number) => `${formatAmount(minor, coin.symbol)} ${coin.symbol}`;
  // On a testnet, name the actual network — "Base" would be misleading when
  // the funds are moving on Base Sepolia.
  const chainLabel = IS_TESTNET
    ? TESTNET_LABELS[chain]
    : chain.charAt(0).toUpperCase() + chain.slice(1);
  const { phase } = settlement;

  const testnetNote = IS_TESTNET ? (
    <p className="mt-4 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
      Test network — these are test funds with no real value.
    </p>
  ) : null;

  if (phase === 'disconnected' || phase === 'connecting') {
    return (
      <div className="text-center">
        <h3 className="text-lg font-semibold text-gray-900 mb-1">Connect your wallet</h3>
        <p className="text-sm text-gray-500 mb-6">
          Pay {money(amountMinor)} on {chainLabel}
        </p>
        {settlement.connectors.length === 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-left">
            <p className="text-sm font-medium text-amber-900">No wallet detected</p>
            <p className="text-xs text-amber-800 mt-1">
              Install a browser wallet such as MetaMask, then reload this page.
            </p>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-3">
            {settlement.connectors.map(c => (
              <button
                key={c.id}
                onClick={() => settlement.connect(c.id)}
                disabled={phase === 'connecting'}
                className="w-full sm:w-60 h-14 flex items-center gap-3 px-4 bg-white border border-gray-200 rounded-xl hover:border-gray-300 hover:shadow-sm transition-all disabled:opacity-60"
              >
                <div className="w-8 h-8 rounded-lg bg-gray-900 flex items-center justify-center">
                  <Wallet size={15} className="text-white" />
                </div>
                <span className="text-sm font-medium text-gray-900">{c.name}</span>
                {phase === 'connecting' && <Loader2 size={14} className="ml-auto animate-spin text-gray-400" />}
              </button>
            ))}
          </div>
        )}
        {testnetNote}
      </div>
    );
  }

  if (phase === 'wrong_network') {
    return (
      <div className="text-center py-4">
        <AlertTriangle size={32} className="mx-auto text-amber-500 mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 mb-1">Wrong network</h3>
        <p className="text-sm text-gray-500 mb-4">
          This payment settles on {chainLabel}. Switch your wallet to continue.
        </p>
        <div className="flex items-center justify-center mb-6">
          <ChainBadge chain={chain} />
        </div>
        <button
          onClick={settlement.switchNetwork}
          className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
        >
          Switch to {chainLabel}
        </button>
      </div>
    );
  }

  if (phase === 'loading') {
    return (
      <div className="text-center py-8">
        <Loader2 size={32} className="animate-spin mx-auto text-blue-600 mb-4" />
        <p className="text-sm text-gray-500">Reading your {coin.symbol} balance…</p>
      </div>
    );
  }

  if (phase === 'insufficient') {
    const short = settlement.balanceMinor !== null ? amountMinor - settlement.balanceMinor : null;
    return (
      <div className="text-center py-4">
        <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
          <X size={20} className="text-red-600" />
        </div>
        <h3 className="text-lg font-semibold text-gray-900 mb-1">Insufficient {coin.symbol}</h3>
        <p className="text-sm text-gray-500 mb-2">
          You need {money(amountMinor)} but hold{' '}
          {settlement.balanceMinor !== null ? money(settlement.balanceMinor) : '—'} on {chainLabel}.
        </p>
        {short !== null && short > 0 && (
          <p className="text-sm text-gray-500 mb-6">Short by {money(short)}.</p>
        )}
        {IS_TESTNET && (
          <div className="mb-5 rounded-lg border border-gray-200 bg-gray-50 p-3 text-left">
            <p className="text-[12px] font-medium text-gray-700 mb-1.5">Get test funds</p>
            <ul className="space-y-1">
              {FAUCETS.map(f => (
                <li key={f.url}>
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[12px] text-blue-600 hover:underline"
                  >
                    {f.name}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button onClick={settlement.disconnect} className="block mx-auto text-sm text-gray-500 hover:text-gray-700">
          Use a different wallet
        </button>
      </div>
    );
  }

  if (phase === 'ready' || phase === 'signing') {
    return (
      <div className="py-4">
        <h3 className="text-lg font-semibold text-gray-900 mb-4 text-center">Confirm payment</h3>
        <div className="bg-gray-50 rounded-lg p-4 space-y-2 mb-5 text-sm">
          <div className="flex justify-between gap-2"><span className="text-gray-500">Amount</span><span className="font-medium tabular-nums">{money(amountMinor)}</span></div>
          <div className="flex justify-between gap-2"><span className="text-gray-500">To</span><span className="font-medium">{merchantName}</span></div>
          <div className="flex justify-between items-center gap-2"><span className="text-gray-500">Network</span><ChainBadge chain={chain} /></div>
          <div className="flex justify-between gap-2"><span className="text-gray-500">Your balance</span><span className="tabular-nums">{settlement.balanceMinor !== null ? money(settlement.balanceMinor) : '—'}</span></div>
        </div>
        <p className="text-[11px] text-gray-400 mb-4 text-center">
          One signature sends {coin.symbol} straight to the merchant. You still pay network gas.
        </p>
        <button
          onClick={settlement.pay}
          disabled={phase === 'signing'}
          className="w-full px-6 py-3 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-60 inline-flex items-center justify-center gap-2"
        >
          {phase === 'signing' && <Loader2 size={15} className="animate-spin" />}
          {phase === 'signing' ? 'Confirm in your wallet…' : `Pay ${money(amountMinor)}`}
        </button>
      </div>
    );
  }

  if (phase === 'confirming') {
    return (
      <div className="text-center py-8">
        <Loader2 size={32} className="animate-spin mx-auto text-blue-600 mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 mb-1">Settling on-chain…</h3>
        <p className="text-sm text-gray-500 mb-3">Waiting for confirmation on {chainLabel}.</p>
        {settlement.txHash && (
          <div className="flex items-center justify-center gap-2 text-xs text-gray-400">
            <span className="font-mono">{truncateAddress(settlement.txHash)}</span>
            <a href={getExplorerUrl(chain, settlement.txHash)} target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">
              <ExternalLink size={11} />
            </a>
          </div>
        )}
      </div>
    );
  }

  if (phase === 'settled') {
    return (
      <div className="text-center py-4">
        <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
          <Check size={28} className="text-green-600" />
        </div>
        <h3 className="text-lg font-semibold text-gray-900 mb-1">Payment settled</h3>
        <p className="text-2xl font-bold text-gray-900 mb-3">{money(amountMinor)}</p>
        <p className="text-sm text-gray-500 mb-1">to {merchantName}</p>
        {settlement.txHash && (
          <div className="flex items-center justify-center gap-2 text-xs text-gray-400 mb-5">
            <span className="font-mono">{truncateAddress(settlement.txHash)}</span>
            <button onClick={() => navigator.clipboard.writeText(settlement.txHash!)} className="hover:text-gray-600">
              <Copy size={11} />
            </button>
            <a href={getExplorerUrl(chain, settlement.txHash)} target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">
              <ExternalLink size={11} />
            </a>
          </div>
        )}
        <p className="text-[11px] text-gray-400">
          This transfer is final and recorded on {chainLabel}.
        </p>
        {onDone && (
          <button onClick={onDone} className="mt-5 px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50">
            Done
          </button>
        )}
      </div>
    );
  }

  // failed
  return (
    <div className="text-center py-4">
      <div className="w-14 h-14 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
        <X size={28} className="text-red-600" />
      </div>
      <h3 className="text-lg font-semibold text-gray-900 mb-1">Payment failed</h3>
      <p className="text-sm text-gray-500 mb-6 break-words px-2">
        {settlement.error ?? 'The transaction did not go through. No funds were moved.'}
      </p>
      <button onClick={settlement.pay} className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700">
        Try again
      </button>
    </div>
  );
}
