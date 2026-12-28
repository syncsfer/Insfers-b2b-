'use client';

import { use, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  AlertTriangle, Loader2, Check, X, ExternalLink, Copy, ShieldCheck, Mail, ArrowLeft,
} from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinBadge } from '@/components/ui/coin-badge';
import { truncateAddress, getExplorerUrl } from '@/lib/utils';
import { formatAmount, getCoin } from '@/lib/currencies';
import { estimateFee, estimateTime, gasAsset } from '@/lib/network-fees';
import { useCheckoutSession, PROBLEM_COPY, type CheckoutSession } from '@/lib/checkout-session';
import { settlementBlocker, networkLabel, payoutFor, BLOCKER_COPY } from '@/lib/settlement';
import { loadAttempt, saveAttempt, type PaymentAttempt } from '@/lib/payment-attempt';
import { reportPayment } from '@/lib/records';
import { useMounted } from '@/hooks/use-mounted';
import { StepIndicator } from './step-indicator';
import { LivePayment } from './live-settlement';
import type { CheckoutState, Chain } from '@/types';

const SIM_STEPS = ['Connect', 'Approve', 'Pay'];

function WalletButton({ name, color, onClick }: { name: string; color: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full sm:w-60 h-14 flex items-center gap-3 px-4 bg-white border border-gray-200 rounded-xl hover:border-gray-300 hover:shadow-sm transition-all"
    >
      <div className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold" style={{ backgroundColor: color }}>
        {name[0]}
      </div>
      <span className="text-sm font-medium text-gray-900">{name}</span>
    </button>
  );
}

/** Shown when the session cannot be paid, with the reason stated plainly. */
function Unavailable({ problem }: { problem: keyof typeof PROBLEM_COPY }) {
  const copy = PROBLEM_COPY[problem];
  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl p-8 text-center">
        <div className="w-12 h-12 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-4">
          <AlertTriangle size={20} className="text-gray-400" />
        </div>
        <h1 className="text-lg font-semibold text-gray-900">{copy.title}</h1>
        <p className="text-sm text-gray-500 mt-2 leading-relaxed">{copy.detail}</p>
        <Link
          href="/security"
          className="mt-6 inline-flex items-center gap-1.5 text-[11px] text-gray-400 hover:text-blue-500"
        >
          <ShieldCheck size={11} /> Secured by Chain Payments
        </Link>
      </div>
    </div>
  );
}

export default function CheckoutPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const { session, problem } = useCheckoutSession(sessionId, useSearchParams().get('d'));
  // Links, settings and wallets all live in the browser, so nothing on this
  // page is known until it is running there.
  const mounted = useMounted();

  if (mounted && problem) return <Unavailable problem={problem} />;
  if (!mounted || !session) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 size={24} className="animate-spin text-gray-300" />
      </div>
    );
  }
  return <CheckoutView session={session} />;
}

/**
 * Split from the guards above so the settlement hooks — which need a resolved
 * session — still run unconditionally on every render.
 */
function CheckoutView({ session }: { session: CheckoutSession }) {
  const [state, setState] = useState<CheckoutState>('not_connected');
  const [connectedWallet, setConnectedWallet] = useState('');
  // null until the payer types, so the field can fall back to the address on
  // the invoice. Derived rather than copied in an effect, which would both lag
  // a render behind and clobber whatever they had typed when the session
  // resolved from local storage.
  const [typedEmail, setTypedEmail] = useState<string | null>(null);
  const [emailTouched, setEmailTouched] = useState(false);
  // The payer already chose a network on the link page; keep it.
  const requested = useSearchParams().get('chain') as Chain | null;
  // A payment already sent for this session, picked back up after a reload.
  const [resume, setResume] = useState(() => loadAttempt(session.id));
  const [pickedChain, setPickedChain] = useState<Chain | null>(resume?.chain ?? requested);
  // Set while a real transfer is in flight, so the network cannot change under it.
  const [locked, setLocked] = useState(false);
  const [round, setRound] = useState(0);
  const { id: sessionId, entityId, stored } = session;
  const onAttempt = useCallback((a: PaymentAttempt | null) => {
    saveAttempt(sessionId, a);
    if (a && stored) void reportPayment(entityId, a.chain, a.hash);
  }, [sessionId, entityId, stored]);
  // Said again on return, in case the first report never got through.
  useEffect(() => {
    if (resume && stored) void reportPayment(entityId, resume.chain, resume.hash);
  }, [resume, entityId, stored]);

  const coin = getCoin(session.currency);
  const chain: Chain = pickedChain && session.chains.includes(pickedChain)
    ? pickedChain
    : session.chains[0];

  const amount = session.amount;

  // 'disabled' runs the simulated flow and says so. Any other blocker means the
  // payment genuinely cannot be taken, and pretending otherwise would mislead.
  const blocker = settlementBlocker({ currency: session.currency, chain, payout: session.payout });
  const simulated = blocker === 'disabled';

  const fee = estimateFee(chain, session.currency);
  // Gas is paid separately in the network's own coin, never out of the payment.
  const total = simulated ? amount + fee : amount;
  const money = (minor: number) => formatAmount(minor, coin.symbol);

  // A balance the payer is short by, so the insufficient-funds copy quotes real
  // figures rather than a fixed dollar amount.
  const simulatedBalance = Math.floor(total * 0.4);

  const txHash = '0xabc123def456789abc123def456789abc123def456789abc123def456789abcd';
  const receiptUrl = '/r/rcpt_demo';
  const email = typedEmail ?? session.customerEmail ?? '';
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const initials = session.merchantName.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();

  const currentStep = state === 'not_connected' || state === 'connecting' ? 0 :
    state === 'wrong_chain' || state === 'checking_balance' || state === 'insufficient_usdc' ||
    state === 'insufficient_gas' || state === 'ready_for_approval' || state === 'approval_pending' ||
    state === 'approval_failed' ? 1 :
    2;

  const simulateFlow = () => {
    setState('connecting');
    setTimeout(() => {
      setConnectedWallet('0x1a2b3c4d5e6f7890abcdef1234567890abcdef12');
      setState('checking_balance');
      setTimeout(() => setState('ready_for_approval'), 1000);
    }, 1500);
  };

  const chainLabel = networkLabel(chain);

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
      <div className="w-full max-w-[600px] bg-white rounded-2xl shadow-xl overflow-hidden">
        <div className="flex flex-col sm:flex-row">
          {/* Left panel: order summary */}
          <div className="sm:w-[40%] bg-gray-50 p-6 border-b sm:border-b-0 sm:border-r border-gray-200">
            <div className="w-10 h-10 rounded-lg bg-blue-600 flex items-center justify-center mb-3">
              <span className="text-white font-bold text-sm">{initials}</span>
            </div>
            <h2 className="text-base font-bold text-gray-900">{session.merchantName}</h2>
            <p className="text-sm text-gray-500 mt-1 break-words">{session.description}</p>

            <div className="mt-6 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <span className="text-gray-500">Subtotal</span>
                <span className="text-gray-900 tabular-nums">{money(amount)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-gray-500">Network fee</span>
                <span className="text-gray-900 tabular-nums">
                  {simulated ? `~${money(fee)}` : `Paid in ${gasAsset(chain)}`}
                </span>
              </div>
              <div className="border-t border-gray-200 pt-2 flex justify-between gap-2 font-semibold">
                <span className="text-gray-900">Total</span>
                <span className="text-gray-900 tabular-nums">{money(total)}</span>
              </div>
            </div>

            <div className="mt-4">
              <CoinBadge currency={coin.symbol} size="sm" showName />
            </div>

            {/* Network choice — it changes the fee, so it belongs with the total. */}
            <div className="mt-4">
              <p className="text-[11px] font-medium text-gray-500 mb-1.5">
                {session.chains.length > 1 ? 'Choose network' : 'Network'}
              </p>
              {session.chains.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {session.chains.map(c => (
                    <button
                      key={c}
                      onClick={() => setPickedChain(c)}
                      disabled={state !== 'not_connected' || locked}
                      title={`${estimateFee(c, session.currency) === fee ? '' : 'Fee '}~${formatAmount(estimateFee(c, session.currency), coin.symbol)} · ${estimateTime(c)}`}
                      className={`px-2 py-1 rounded-lg border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                        chain === c ? 'border-blue-500 bg-blue-50' : 'border-gray-200 bg-white hover:bg-gray-50'
                      }`}
                    >
                      <ChainBadge chain={c} />
                    </button>
                  ))}
                </div>
              ) : (
                <ChainBadge chain={chain} />
              )}
              <p className="mt-1.5 text-[11px] text-gray-400">{chainLabel} · {estimateTime(chain)} to settle</p>
              {!simulated && payoutFor(session.payout, chain) && (
                <p className="mt-3 text-[11px] text-gray-500">
                  Paid to
                  <span className="mt-0.5 block break-all font-mono text-gray-700">
                    {payoutFor(session.payout, chain)}
                  </span>
                </p>
              )}
            </div>

            <Link
              href={session.originUrl}
              className="mt-5 inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-gray-600"
            >
              <ArrowLeft size={11} /> Back
            </Link>
          </div>

          {/* Right panel: payment flow */}
          <div className="sm:w-[60%] p-6">
            {!blocker && (
              // Keyed by chain so nothing from one network's attempt carries over.
              <LivePayment
                key={`${chain}-${round}`}
                resume={resume?.chain === chain ? resume : null}
                onAttempt={onAttempt}
                onPayAgain={() => {
                  saveAttempt(session.id, null);
                  setResume(null);
                  setLocked(false);
                  setRound(n => n + 1);
                }}
                session={session}
                chain={chain}
                onLockChange={setLocked}
              />
            )}

            {blocker && !simulated && (
              <div className="py-8 text-center">
                <AlertTriangle size={28} className="mx-auto mb-3 text-amber-500" />
                <h3 className="text-base font-semibold text-gray-900">
                  Can&rsquo;t take {coin.symbol} on {chainLabel}
                </h3>
                <p className="mt-1.5 text-sm text-gray-500">{BLOCKER_COPY[blocker]}</p>
              </div>
            )}

            {simulated && (
              <>
                <StepIndicator currentStep={currentStep} steps={SIM_STEPS} />
                <div className="mb-5 rounded-lg border border-amber-200 bg-amber-50 p-3 flex gap-2.5">
                  <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                  <p className="text-[12px] leading-relaxed text-amber-900">
                    <span className="font-semibold">Simulated payment.</span>{' '}
                    {BLOCKER_COPY.disabled} Nothing below moves real funds.
                  </p>
                </div>
              </>
            )}

            {simulated && (<>

            {state === 'not_connected' && (
              <div className="text-center">
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Connect your wallet</h3>
                <p className="text-sm text-gray-500 mb-6">Choose a wallet to pay with {coin.symbol}</p>
                <div className="flex flex-col items-center gap-3">
                  <WalletButton name="MetaMask" color="#E2761B" onClick={simulateFlow} />
                  <WalletButton name="WalletConnect" color="#3B99FC" onClick={simulateFlow} />
                  <WalletButton name="Coinbase Wallet" color="#0052FF" onClick={simulateFlow} />
                </div>
              </div>
            )}

            {state === 'connecting' && (
              <div className="text-center py-8">
                <Loader2 size={32} className="animate-spin mx-auto text-blue-600 mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Connecting...</h3>
                <p className="text-sm text-gray-500">Approve connection in your wallet</p>
              </div>
            )}

            {state === 'wrong_chain' && (
              <div className="text-center py-4">
                <AlertTriangle size={32} className="mx-auto text-amber-500 mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Wrong network</h3>
                <p className="text-sm text-gray-500 mb-4">
                  Your wallet is on a different network. Please switch to {chainLabel}.
                </p>
                <div className="flex items-center justify-center gap-3 mb-6">
                  <span className="px-3 py-1 text-xs font-medium bg-amber-50 text-amber-700 rounded-full border border-amber-200">
                    Current network
                  </span>
                  <span className="text-gray-400">→</span>
                  <ChainBadge chain={chain} />
                </div>
                <button onClick={() => setState('checking_balance')} className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700">
                  Switch to {chainLabel}
                </button>
                <button onClick={() => setState('not_connected')} className="block mx-auto mt-3 text-sm text-gray-500 hover:text-gray-700">Cancel</button>
              </div>
            )}

            {state === 'checking_balance' && (
              <div className="text-center py-8">
                <Loader2 size={32} className="animate-spin mx-auto text-blue-600 mb-4" />
                <p className="text-sm text-gray-500">Checking {coin.symbol} balance...</p>
              </div>
            )}

            {state === 'insufficient_usdc' && (
              <div className="text-center py-4">
                <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
                  <X size={20} className="text-red-600" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Insufficient {coin.symbol}</h3>
                <p className="text-sm text-gray-500 mb-2">
                  You need {money(total)} {coin.symbol} but only have {money(simulatedBalance)}.
                </p>
                <p className="text-sm text-gray-500 mb-6">
                  Short by {money(total - simulatedBalance)}.
                </p>
                <button className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 mb-3">
                  Get {coin.symbol}
                </button>
                <button onClick={() => setState('not_connected')} className="block mx-auto text-sm text-gray-500 hover:text-gray-700">
                  Use different wallet
                </button>
              </div>
            )}

            {state === 'insufficient_gas' && (
              <div className="text-center py-4">
                <AlertTriangle size={32} className="mx-auto text-amber-500 mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 mb-1">
                  Insufficient {gasAsset(chain)} for gas
                </h3>
                <p className="text-sm text-gray-500 mb-6">
                  You need a small amount of {gasAsset(chain)} on {chainLabel} to pay transaction fees.
                </p>
                <button className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 mb-3">
                  Get {gasAsset(chain)}
                </button>
                <button onClick={() => setState('not_connected')} className="block mx-auto text-sm text-gray-500 hover:text-gray-700">
                  Use different wallet
                </button>
              </div>
            )}

            {state === 'ready_for_approval' && (
              <div className="text-center py-4">
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Approve {coin.symbol} spending</h3>
                <p className="text-sm text-gray-500 mb-4">
                  One-time approval to allow Chain Payments to move your {coin.symbol}. This is a standard security step.
                </p>
                <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 mb-4 text-left">
                  <p className="text-xs text-blue-700">
                    You&apos;ll approve up to {money(total)} {coin.symbol}. This is the maximum that can be spent.
                  </p>
                </div>
                <p className="text-xs text-gray-400 mb-4">Estimated gas: ~{money(fee)}</p>
                <button
                  onClick={() => {
                    setState('approval_pending');
                    setTimeout(() => setState('ready_to_pay'), 2000);
                  }}
                  className="w-full px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700"
                >
                  Approve {coin.symbol}
                </button>
              </div>
            )}

            {state === 'approval_pending' && (
              <div className="text-center py-8">
                <Loader2 size={32} className="animate-spin mx-auto text-blue-600 mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Approving...</h3>
                <p className="text-sm text-gray-500">Confirm in your wallet</p>
              </div>
            )}

            {state === 'approval_failed' && (
              <div className="text-center py-4">
                <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
                  <X size={20} className="text-red-600" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Approval failed</h3>
                <p className="text-sm text-gray-500 mb-6">User rejected transaction</p>
                <button onClick={() => setState('ready_for_approval')} className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 mb-3">
                  Try again
                </button>
                <button onClick={() => setState('not_connected')} className="block mx-auto text-sm text-gray-500 hover:text-gray-700">
                  Use different wallet
                </button>
              </div>
            )}

            {state === 'ready_to_pay' && (
              <div className="py-4">
                <h3 className="text-lg font-semibold text-gray-900 mb-4 text-center">Complete payment</h3>
                <div className="bg-gray-50 rounded-lg p-4 space-y-2 mb-6 text-sm">
                  <div className="flex justify-between gap-2"><span className="text-gray-500">Amount</span><span className="font-medium tabular-nums">{money(amount)} {coin.symbol}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-gray-500">Network fee</span><span className="tabular-nums">~{money(fee)}</span></div>
                  <div className="flex justify-between gap-2"><span className="text-gray-500">Total</span><span className="font-semibold tabular-nums">{money(total)}</span></div>
                  <div className="flex justify-between items-center gap-2"><span className="text-gray-500">Recipient</span><span className="font-medium">{session.merchantName}</span></div>
                  <div className="flex justify-between items-center gap-2"><span className="text-gray-500">Network</span><ChainBadge chain={chain} /></div>
                </div>

                <div className="mb-5">
                  <label htmlFor="receipt-email" className="block text-sm font-medium text-gray-700 mb-1.5">
                    Email for receipt <span className="font-normal text-gray-400">(optional)</span>
                  </label>
                  <div className="relative">
                    <Mail size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      id="receipt-email"
                      type="email"
                      value={email}
                      onChange={e => setTypedEmail(e.target.value)}
                      onBlur={() => setEmailTouched(true)}
                      placeholder="you@example.com"
                      className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                    />
                  </div>
                  {emailTouched && email && !emailValid ? (
                    <p className="text-xs text-red-500 mt-1">Enter a valid email address</p>
                  ) : (
                    <p className="text-[11px] text-gray-400 mt-1">
                      We&apos;ll email you a receipt with the transaction details.
                    </p>
                  )}
                </div>

                <button
                  onClick={() => {
                    setState('payment_pending');
                    setTimeout(() => setState('payment_succeeded'), 3000);
                  }}
                  disabled={Boolean(email) && !emailValid}
                  className="w-full px-6 py-3 bg-green-600 text-white text-sm font-semibold rounded-lg hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Pay {money(total)} {coin.symbol}
                </button>
              </div>
            )}

            {state === 'payment_pending' && (
              <div className="text-center py-8">
                <Loader2 size={32} className="animate-spin mx-auto text-blue-600 mb-4" />
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Processing payment...</h3>
                <p className="text-sm text-gray-500 mb-3">Awaiting confirmation...</p>
                <div className="flex items-center justify-center gap-2 text-xs text-gray-400">
                  <span className="font-mono">{truncateAddress(txHash)}</span>
                  <a href={getExplorerUrl(chain, txHash)} target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">
                    <ExternalLink size={11} />
                  </a>
                </div>
                <p className="text-xs text-gray-400 mt-2">{estimateTime(chain)} on {chainLabel}</p>
              </div>
            )}

            {state === 'payment_succeeded' && (
              <div className="text-center py-4 animate-fade-in">
                <div className="w-14 h-14 rounded-full bg-green-100 flex items-center justify-center mx-auto mb-4">
                  <Check size={28} className="text-green-600" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Payment successful!</h3>
                <p className="text-2xl font-bold text-gray-900 mb-3">{money(amount)} {coin.symbol}</p>
                <p className="text-sm text-gray-500 mb-1">to {session.merchantName}</p>
                <div className="flex items-center justify-center gap-2 text-xs text-gray-400 mb-6">
                  <span className="font-mono">{truncateAddress(txHash)}</span>
                  <button onClick={() => navigator.clipboard.writeText(txHash)} className="hover:text-gray-600">
                    <Copy size={11} />
                  </button>
                  <a href={getExplorerUrl(chain, txHash)} target="_blank" rel="noopener noreferrer" className="hover:text-gray-600">
                    <ExternalLink size={11} />
                  </a>
                </div>

                {emailValid ? (
                  <div className="mb-5 bg-green-50 border border-green-200 rounded-lg p-3 flex items-center gap-2.5 text-left">
                    <Mail size={15} className="text-green-600 shrink-0" />
                    <p className="text-xs text-green-800">
                      Receipt sent to <span className="font-semibold">{email}</span>
                    </p>
                  </div>
                ) : (
                  <div className="mb-5 text-left">
                    <label htmlFor="post-pay-email" className="block text-xs font-medium text-gray-600 mb-1.5">
                      Want a receipt by email?
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Mail size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                        <input
                          id="post-pay-email"
                          type="email"
                          value={email}
                          onChange={e => setTypedEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full pl-8 pr-3 py-2 text-sm border border-gray-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                        />
                      </div>
                      <button
                        disabled={!emailValid}
                        className="px-3 py-2 text-sm font-medium text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
                      >
                        Send
                      </button>
                    </div>
                  </div>
                )}

                <div className="flex justify-center gap-3">
                  <Link
                    href={receiptUrl}
                    className="px-4 py-2 text-sm font-medium text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-50"
                  >
                    View receipt
                  </Link>
                  <button
                    onClick={() => window.open(receiptUrl, '_blank')}
                    className="px-4 py-2 text-sm font-medium text-gray-600 border border-gray-200 rounded-lg hover:bg-gray-50"
                  >
                    Download receipt
                  </button>
                </div>
              </div>
            )}

            {state === 'payment_failed' && (
              <div className="text-center py-4">
                <div className="w-14 h-14 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-4">
                  <X size={28} className="text-red-600" />
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-1">Payment failed</h3>
                <p className="text-sm text-gray-500 mb-6">Transaction reverted: Insufficient balance</p>
                <button onClick={() => setState('ready_to_pay')} className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-white text-sm font-medium rounded-lg hover:bg-blue-700 mb-3">
                  Try again
                </button>
                <button className="block mx-auto text-sm text-gray-500 hover:text-gray-700">
                  Contact support
                </button>
              </div>
            )}

            </>)}

            {simulated && connectedWallet && state !== 'not_connected' && state !== 'connecting' && state !== 'payment_succeeded' && (
              <div className="mt-4 pt-4 border-t border-gray-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-green-500" />
                  <span className="text-xs font-mono text-gray-400">{truncateAddress(connectedWallet)}</span>
                </div>
                <button onClick={() => { setState('not_connected'); setConnectedWallet(''); }} className="text-xs text-gray-400 hover:text-gray-600">
                  Disconnect
                </button>
              </div>
            )}

            <div className="mt-6 text-center">
              <Link href="/security" className="inline-flex items-center gap-1 text-[10px] text-gray-400 hover:text-blue-500 transition-colors">
                <ShieldCheck size={10} /> Secured by Chain Payments
              </Link>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
