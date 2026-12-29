'use client';

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { AlertTriangle, Check, Copy, ExternalLink, Loader2, X, Wallet } from 'lucide-react';
import { OpenInWallet, PhoneQr } from '@/components/pay-by-phone';
import { ChainBadge } from '@/components/ui/chain-badge';
import { formatAmount, getCoin } from '@/lib/currencies';
import { gasAsset } from '@/lib/network-fees';
import { truncateAddress } from '@/lib/utils';
import {
  BLOCKER_COPY, IS_TESTNET, explorerTxUrl, faucetsFor, networkLabel, type EvmChain,
} from '@/lib/settlement';
import { useSettlement } from '@/hooks/use-settlement';
import { useSolanaSettlement } from '@/hooks/use-solana-settlement';
import { StepIndicator } from './step-indicator';
import type { CheckoutSession } from '@/lib/checkout-session';
import type { PaymentAttempt } from '@/lib/payment-attempt';
import type { Settlement } from '@/lib/settlement-types';
import type { Chain, Currency } from '@/types';

/** Offered by the Solana library on every Android phone, whether or not a wallet is installed. */
const ANDROID_ADAPTER = 'Mobile Wallet Adapter';

interface LivePaymentProps {
  session: CheckoutSession;
  chain: Chain;
  /** Raised while a transfer is in flight or done, so the network stays put. */
  onLockChange: (locked: boolean) => void;
  resume: PaymentAttempt | null;
  onAttempt: (attempt: PaymentAttempt | null) => void;
  onPayAgain: () => void;
}

/** A real payment on whichever kind of network the payer picked. */
export function LivePayment(props: LivePaymentProps) {
  return props.chain === 'solana' ? <SolanaPayment {...props} /> : <EvmPayment {...props} />;
}

function EvmPayment(props: LivePaymentProps) {
  const { session, chain, resume, onAttempt } = props;
  const settlement = useSettlement({
    amountMinor: session.amount, currency: session.currency,
    chain: chain as EvmChain, payout: session.payout,
    entityId: session.entityId, resume, onAttempt,
  });
  return <LiveFlow {...props} settlement={settlement} />;
}

function SolanaPayment(props: LivePaymentProps) {
  const { session, resume, onAttempt } = props;
  const settlement = useSolanaSettlement({
    enabled: true, amountMinor: session.amount, currency: session.currency, payout: session.payout,
    entityId: session.entityId, resume, onAttempt,
  });
  return <LiveFlow {...props} settlement={settlement} />;
}

function LiveFlow({ session, chain, onLockChange, onPayAgain, settlement }: LivePaymentProps & { settlement: Settlement }) {
  const { phase } = settlement;
  const locked = phase === 'signing' || phase === 'confirming' || phase === 'settled' || settlement.uncertain;
  useEffect(() => { onLockChange(locked); }, [locked, onLockChange]);

  const step = phase === 'settled' ? 2 : phase === 'disconnected' || phase === 'connecting' ? 0 : 1;
  const blocked = useBlocked(session, settlement.address);
  if (blocked && !locked) {
    return (
      <div className="py-8 text-center">
        <AlertTriangle size={28} className="mx-auto mb-3 text-amber-500" />
        <h3 className="text-base font-semibold text-gray-900">{session.merchantName} isn’t accepting payments from this wallet</h3>
        <p className="mt-1.5 text-sm text-gray-500">Contact them if you think this is a mistake. Nothing has been sent.</p>
        <button onClick={settlement.disconnect} className="mt-4 text-sm font-medium text-blue-600 hover:underline">Use a different wallet</button>
      </div>
    );
  }
  return (
    <>
      <StepIndicator currentStep={step} steps={['Connect', 'Pay']} />
      <LiveSettlement
        settlement={settlement}
        amountMinor={session.amount}
        currency={session.currency}
        chain={chain}
        merchantName={session.merchantName}
        phone={<PhoneQr chain={chain} invoiceId={session.stored && session.entityId.startsWith('inv_') ? session.entityId : null} className="mt-6" />}
      />
      {phase === 'settled' && session.emailsReceipts && settlement.txHash && (
        <EmailReceipt session={session} chain={chain} hash={settlement.txHash} />
      )}
      {phase === 'settled' && (
        <button onClick={onPayAgain} className="block mx-auto text-xs text-gray-400 hover:text-gray-600">
          Make another payment
        </button>
      )}
      {settlement.address && !locked && (
        <div className="mt-4 pt-4 border-t border-gray-100 flex items-center justify-between">
          <span className="text-xs font-mono text-gray-400">{truncateAddress(settlement.address)}</span>
          <button onClick={settlement.disconnect} className="text-xs text-gray-400 hover:text-gray-600">
            Disconnect
          </button>
        </div>
      )}
    </>
  );
}

/** Offers a receipt by email. An invoice already knows who to send it to. */
function EmailReceipt({ session, chain, hash }: { session: CheckoutSession; chain: Chain; hash: string }) {
  const [email, setEmail] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'sent'>('idle');
  const [error, setError] = useState('');
  if (session.customerEmail || state === 'sent') {
    return <p className="mb-5 rounded-lg border border-green-200 bg-green-50 p-3 text-center text-xs text-green-800">Your receipt goes to {session.customerEmail ?? email}</p>;
  }
  const send = async () => {
    setState('busy'); setError('');
    // Our own check of the chain can be a few seconds behind the wallet's.
    for (const wait of [0, 3_000, 5_000, 10_000, 15_000]) {
      await new Promise(r => setTimeout(r, wait));
      try {
        await api('/api/public/receipts', 'POST', { entityId: session.entityId, chain, hash, email });
        setState('sent');
        return;
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : 'The receipt could not be sent.');
        if (!(reason instanceof ApiError) || reason.status !== 404) break;
      }
    }
    setState('idle');
  };
  return (
    <form className="mb-5" onSubmit={e => { e.preventDefault(); void send(); }}>
      <label htmlFor="receipt-email" className="mb-1.5 block text-xs font-medium text-gray-600">Want a receipt by email?</label>
      <div className="flex gap-2">
        <input
          id="receipt-email" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@example.com"
          className="min-w-0 flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
        <button disabled={state === 'busy'} className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50">
          {state === 'busy' ? 'Sending…' : 'Send'}
        </button>
      </div>
      {error && state === 'idle' && <p className="mt-1.5 text-xs text-red-600">{error}</p>}
    </form>
  );
}

/** Whether the merchant has turned this wallet away. An unanswered check lets the payment go on. */
function useBlocked(session: CheckoutSession, wallet: string | undefined) {
  return useQuery({
    queryKey: ['blocked', session.entityId, wallet],
    enabled: session.stored && !!wallet,
    queryFn: async () =>
      (await api<{ blocked: boolean }>(`/api/public/blocked?item=${session.entityId}&wallet=${wallet}`)).blocked,
  }).data ?? false;
}

/** Test-token and gas faucets, shown where the payer finds out they are short. */
export function Faucets({ chain }: { chain: Chain }) {
  if (!IS_TESTNET) return null;
  return (
    <div className="mb-5 rounded-lg border border-gray-200 bg-gray-50 p-3 text-left">
      <p className="text-[12px] font-medium text-gray-700 mb-1.5">Get test funds</p>
      <ul className="space-y-1">
        {faucetsFor(chain).map(f => (
          <li key={f.url}>
            <a href={f.url} target="_blank" rel="noopener noreferrer" className="text-[12px] text-blue-600 hover:underline">
              {f.name}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Every figure here comes from the chain: the balance is read from the token,
 * the hash is the real one, and failures say what is known about the funds.
 */
export function LiveSettlement({
  settlement, amountMinor, currency, chain, merchantName, sending = false, phone,
}: {
  /** Offered beside the wallet buttons, to someone who would rather pay from their phone. */
  phone?: React.ReactNode;
  /** The merchant sending money out, rather than a customer paying. */
  sending?: boolean;
  settlement: Settlement;
  amountMinor: number;
  currency: Currency;
  chain: Chain;
  merchantName: string;
}) {
  const coin = getCoin(currency);
  const money = (minor: number) => `${formatAmount(minor, coin.symbol)} ${coin.symbol}`;
  const chainLabel = networkLabel(chain);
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
          {sending ? 'Send' : 'Pay'} {money(amountMinor)} on {chainLabel}
        </p>
        {settlement.connectors.length === 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-left pointer-coarse:hidden">
            <p className="text-sm font-medium text-amber-900">No wallet detected</p>
            <p className="text-xs text-amber-800 mt-1">
              {chain === 'solana'
                ? 'Install a Solana wallet such as Phantom or Solflare, then reload.'
                : 'Install a wallet such as MetaMask or Coinbase Wallet, then reload.'}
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
                {c.icon ? (
                  // eslint-disable-next-line @next/next/no-img-element -- wallet-supplied data URI
                  <img src={c.icon} alt="" className="w-8 h-8 rounded-lg" />
                ) : (
                  <span className="w-8 h-8 rounded-lg bg-gray-900 flex items-center justify-center">
                    <Wallet size={15} className="text-white" />
                  </span>
                )}
                <span className="text-sm font-medium text-gray-900">{c.name === ANDROID_ADAPTER ? 'Wallet app on this phone' : c.name}</span>
                {phase === 'connecting' && <Loader2 size={14} className="ml-auto animate-spin text-gray-400" />}
              </button>
            ))}
          </div>
        )}
        {settlement.connectors.every(c => c.name === ANDROID_ADAPTER) && <div className="mt-4"><OpenInWallet chain={chain} /></div>}
        {settlement.error && <p className="mt-4 text-[12px] text-red-600">{settlement.error}</p>}
        {phase === 'disconnected' && phone}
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
          This {sending ? 'transfer' : 'payment'} settles on {chainLabel}. Switch your wallet to continue.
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
        {settlement.error && <p className="mt-3 text-[12px] text-red-600">{settlement.error}</p>}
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

  if (phase === 'unreachable' || phase === 'no_gas') {
    const gas = phase === 'no_gas';
    return (
      <div className="text-center py-4">
        <AlertTriangle size={32} className="mx-auto text-amber-500 mb-4" />
        <h3 className="text-lg font-semibold text-gray-900 mb-1">
          {gas ? `You need ${gasAsset(chain)} for the network fee` : `Can’t reach ${chainLabel}`}
        </h3>
        <p className="text-sm text-gray-500 mb-5">
          {gas
            ? `Your wallet has the ${coin.symbol}, but not enough ${gasAsset(chain)} on ${chainLabel} to send it.`
            : 'The network did not answer, so your balance could not be read. Nothing has been sent.'}
        </p>
        {gas && <Faucets chain={chain} />}
        <button onClick={settlement.retry} className="px-5 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700">
          {gas ? 'Check again' : 'Try again'}
        </button>
      </div>
    );
  }

  if (phase === 'blocked') {
    return (
      <p className="py-8 text-center text-sm text-gray-500">
        {settlement.blocker ? BLOCKER_COPY[settlement.blocker] : 'This payment cannot be taken.'}
      </p>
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
        <Faucets chain={chain} />
        <button onClick={settlement.retry} className="px-5 py-2.5 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700">
          Check again
        </button>
      </div>
    );
  }

  if (phase === 'ready' || phase === 'signing') {
    return (
      <div className="py-4">
        <h3 className="text-lg font-semibold text-gray-900 mb-4 text-center">Confirm {sending ? 'transfer' : 'payment'}</h3>
        <div className="bg-gray-50 rounded-lg p-4 space-y-2 mb-5 text-sm">
          <div className="flex justify-between gap-2"><span className="text-gray-500">Amount</span><span className="font-medium tabular-nums">{money(amountMinor)}</span></div>
          <div className="flex justify-between gap-2"><span className="text-gray-500">To</span><span className="font-medium">{merchantName}</span></div>
          <div className="flex justify-between items-center gap-2"><span className="text-gray-500">Network</span><ChainBadge chain={chain} /></div>
          <div className="flex justify-between gap-2"><span className="text-gray-500">Your balance</span><span className="tabular-nums">{settlement.balanceMinor !== null ? money(settlement.balanceMinor) : '—'}</span></div>
        </div>
        <p className="text-[11px] text-gray-400 mb-4 text-center">
          One signature sends {coin.symbol} straight to {sending ? 'them' : 'the merchant'}. You still pay network gas.
        </p>
        <button
          onClick={settlement.pay}
          disabled={phase === 'signing'}
          className="w-full px-6 py-3 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-60 inline-flex items-center justify-center gap-2"
        >
          {phase === 'signing' && <Loader2 size={15} className="animate-spin" />}
          {phase === 'signing' ? 'Confirm in your wallet…' : `${sending ? 'Send' : 'Pay'} ${money(amountMinor)}`}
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
            <a href={explorerTxUrl(chain, settlement.txHash)} target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">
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
        <h3 className="text-lg font-semibold text-gray-900 mb-1">{sending ? 'Transfer complete' : 'Payment settled'}</h3>
        <p className="text-2xl font-bold text-gray-900 mb-3">{money(amountMinor)}</p>
        <p className="text-sm text-gray-500 mb-1">to {merchantName}</p>
        {settlement.txHash && (
          <div className="flex items-center justify-center gap-2 text-xs text-gray-400 mb-5">
            <span className="font-mono">{truncateAddress(settlement.txHash)}</span>
            <button onClick={() => navigator.clipboard.writeText(settlement.txHash!)} className="hover:text-gray-600">
              <Copy size={11} />
            </button>
            <a href={explorerTxUrl(chain, settlement.txHash)} target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">
              <ExternalLink size={11} />
            </a>
          </div>
        )}
        <p className="text-[11px] text-gray-400">
          This transfer is final and recorded on {chainLabel}.
        </p>
        {settlement.txHash && (
          <a
            href={explorerTxUrl(chain, settlement.txHash)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-5 inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-50"
          >
            View on explorer <ExternalLink size={13} />
          </a>
        )}
      </div>
    );
  }

  // failed. When the outcome is unknown, offer the explorer instead of a second payment.
  return (
    <div className="text-center py-4">
      <div className={`w-14 h-14 rounded-full flex items-center justify-center mx-auto mb-4 ${settlement.uncertain ? 'bg-amber-100' : 'bg-red-100'}`}>
        {settlement.uncertain
          ? <AlertTriangle size={26} className="text-amber-600" />
          : <X size={28} className="text-red-600" />}
      </div>
      <h3 className="text-lg font-semibold text-gray-900 mb-1">
        {sending ? 'Transfer' : 'Payment'} {settlement.uncertain ? 'not confirmed yet' : 'not completed'}
      </h3>
      <p className="text-sm text-gray-500 mb-6 break-words px-2">
        {settlement.error ?? 'The transfer did not go through.'}
      </p>
      {settlement.txHash && (
        <a href={explorerTxUrl(chain, settlement.txHash)} target="_blank" rel="noopener noreferrer" className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 hover:underline">
          View transaction <ExternalLink size={13} />
        </a>
      )}
      {settlement.uncertain && (
        <button onClick={settlement.checkAgain} className="block mx-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700">
          Check again
        </button>
      )}
      {!settlement.uncertain && (
        <button onClick={settlement.pay} className="block mx-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700">
          Try again
        </button>
      )}
    </div>
  );
}
