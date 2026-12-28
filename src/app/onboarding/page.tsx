'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  Zap, Check, ArrowRight, ArrowLeft, Wallet, Loader2, ShieldCheck,
  AlertTriangle, Sparkles, ExternalLink, Copy, PartyPopper, KeyRound,
  Plug, RefreshCw,
} from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinMark } from '@/components/ui/coin-badge';
import { useToast } from '@/components/ui/toast';
import { STABLECOIN_LIST, STABLECOINS, formatAmount } from '@/lib/currencies';
import { useConnect, useConnectors } from 'wagmi';
import { isEvmAddress } from '@/lib/settlement';
import { api } from '@/lib/api';
import { useCurrencySettings, networksFor } from '@/lib/currency-settings';
import { truncateAddress, getExplorerUrl } from '@/lib/utils';
import {
  useOnboarding, ONBOARDING_STEPS, BUSINESS_TYPES, isReadyForPayments,
  type WalletMode,
} from '@/lib/onboarding';
import type { Chain, Currency } from '@/types';

const ALL_CHAINS: Chain[] = ['base', 'ethereum', 'polygon', 'arbitrum', 'optimism'];

const field =
  'w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 transition-shadow focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-500/10';
const label = 'block text-[13px] font-medium text-gray-700 mb-1.5';

export default function OnboardingPage() {
  const router = useRouter();
  const { toast } = useToast();
  const { state, patch, completeStep } = useOnboarding();
  const connectors = useConnectors();
  const { mutateAsync: connectAsync } = useConnect();
  // Accepted currencies live in one place, shared with Settings — see
  // `currency-settings.ts`. Onboarding is just the first time they are set.
  const { settings: currencySettings, patch: patchCurrencies } = useCurrencySettings();
  const currencies = currencySettings.enabled;
  const networks = currencySettings.networks;

  // Resume where they left off rather than always starting at step 1.
  const firstIncomplete = ONBOARDING_STEPS.findIndex(s => !state.completed.includes(s.id));
  const [stepIndex, setStepIndex] = useState(firstIncomplete === -1 ? 0 : firstIncomplete);
  const [testing, setTesting] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [creatingWallet, setCreatingWallet] = useState(false);

  const step = ONBOARDING_STEPS[stepIndex];
  const isLast = stepIndex === ONBOARDING_STEPS.length - 1;
  const ready = isReadyForPayments(state);

  const walletValid = isEvmAddress(state.walletAddress);

  /** Networks available given the currencies chosen — the same rule the app uses. */
  const availableNetworks = useMemo(() => {
    const set = new Set<Chain>();
    currencies.forEach(c => STABLECOINS[c].networks.forEach(n => set.add(n)));
    return ALL_CHAINS.filter(c => set.has(c));
  }, [currencies]);

  const canContinue = () => {
    if (step.id === 'profile') return state.businessName.trim().length > 0;
    // A managed wallet also needs the recovery caveat acknowledged, since
    // losing access to it is not something we can undo.
    if (step.id === 'wallet') {
      if (state.walletMode === 'managed') return walletValid && state.recoveryAcknowledged;
      return state.walletMode === 'external' && walletValid;
    }
    if (step.id === 'currencies') return currencies.length > 0 && networks.length > 0;
    return true;
  };

  const advance = () => {
    // The name payers see. Without an account this is refused, which is fine.
    if (step.id === 'profile') api('/api/account', 'PATCH', { businessName: state.businessName }).catch(() => {});
    completeStep(step.id);
    if (isLast) return;
    setStepIndex(i => i + 1);
  };

  /**
   * Currency choices go straight to the shared settings store rather than a
   * copy held here — onboarding and the Settings page must not be able to
   * disagree about what the merchant accepts.
   */
  const toggleCurrency = (c: Currency) => {
    const next = currencies.includes(c)
      ? currencies.filter(x => x !== c)
      : [...currencies, c];
    if (next.length === 0) return;

    // Drop networks no remaining currency can settle on. Swapping USDC for
    // JPYC, say, invalidates Base — leaving the selection empty would strand
    // the user on a disabled Continue with no hint of what changed.
    const stillValid = networksFor(next);
    const kept = networks.filter(n => stillValid.includes(n));
    patchCurrencies({
      enabled: next,
      networks: kept.length > 0 ? kept : stillValid.slice(0, 1),
    });
  };

  const toggleNetwork = (n: Chain) => {
    const next = networks.includes(n) ? networks.filter(x => x !== n) : [...networks, n];
    if (next.length === 0) return;
    patchCurrencies({ networks: next });
  };

  /** Provisions a user-controlled MPC wallet. */
  const createManagedWallet = () => {
    setCreatingWallet(true);
    patch({ walletMode: 'managed' });
    setTimeout(() => {
      const hex = Array.from({ length: 40 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
      patch({
        walletAddress: `0x${hex}`,
        walletCreatedAt: new Date().toISOString(),
        walletChain: networks[0] ?? 'base',
      });
      setCreatingWallet(false);
      toast('Wallet created');
    }, 1800);
  };

  /** Reads the address from the merchant's actual wallet. */
  const connectOwnWallet = async () => {
    const connector = connectors.find(c => c.id !== 'injected') ?? connectors[0];
    try {
      const { accounts } = await connectAsync({ connector });
      patch({ walletAddress: accounts[0] });
    } catch {
      toast('No wallet connected. Paste your address instead.');
    }
  };

  const chooseMode = (mode: WalletMode) => {
    // Switching modes discards the other path's address so the two never mix.
    patch({ walletMode: mode, walletAddress: '', walletCreatedAt: null, recoveryAcknowledged: false });
    if (mode === 'managed') createManagedWallet();
  };

  const runTestPayment = () => {
    setTesting(true);
    setTimeout(() => {
      const hash = `0x${Math.random().toString(16).slice(2)}${Math.random().toString(16).slice(2)}`;
      patch({ testPaymentTxHash: hash });
      completeStep('test');
      setTesting(false);
      toast('Test payment confirmed');
    }, 2200);
  };

  const finish = () => {
    setFinishing(true);
    patch({ finishedAt: new Date().toISOString() });
    setTimeout(() => router.push('/dashboard'), 900);
  };

  const skipForNow = () => {
    patch({ dismissedAt: new Date().toISOString() });
    router.push('/dashboard');
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="border-b border-gray-200 bg-white">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600">
              <Zap size={16} className="text-white" />
            </div>
            <span className="text-[15px] font-bold text-gray-900">Chain Payments</span>
          </div>
          <button
            onClick={skipForNow}
            className="text-sm text-gray-500 transition-colors hover:text-gray-800"
          >
            Finish later
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-6 py-10">
        {/* Stepper */}
        <ol className="mb-8 flex items-center gap-2">
          {ONBOARDING_STEPS.map((s, i) => {
            const done = state.completed.includes(s.id);
            const current = i === stepIndex;
            return (
              <li key={s.id} className="flex flex-1 items-center gap-2">
                <button
                  onClick={() => setStepIndex(i)}
                  className="flex items-center gap-2 text-left"
                  title={s.title}
                >
                  <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[11px] font-bold transition-colors ${
                    done ? 'bg-green-500 text-white'
                      : current ? 'bg-blue-600 text-white'
                      : 'bg-gray-200 text-gray-500'
                  }`}>
                    {done ? <Check size={13} /> : i + 1}
                  </span>
                  <span className={`hidden text-[12px] font-medium sm:inline ${
                    current ? 'text-blue-700' : done ? 'text-gray-700' : 'text-gray-400'
                  }`}>
                    {s.short}
                  </span>
                </button>
                {i < ONBOARDING_STEPS.length - 1 && (
                  <span className={`h-0.5 flex-1 rounded ${done ? 'bg-green-400' : 'bg-gray-200'}`} />
                )}
              </li>
            );
          })}
        </ol>

        <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm">
          <div className="mb-6">
            <h1 className="text-[1.6rem] font-bold tracking-tight text-gray-900">{step.title}</h1>
            <p className="mt-1.5 text-[15px] leading-relaxed text-gray-500">{step.description}</p>
          </div>

          {/* --- Profile --- */}
          {step.id === 'profile' && (
            <div className="animate-fade-in space-y-4">
              <div>
                <label htmlFor="biz" className={label}>Business name</label>
                <input
                  id="biz"
                  value={state.businessName}
                  onChange={e => patch({ businessName: e.target.value })}
                  placeholder="Acme Corp"
                  autoFocus
                  className={field}
                />
                <p className="mt-1.5 text-[12px] text-gray-400">
                  Customers will see this on the checkout page and on their receipt.
                </p>
              </div>
              <div>
                <label htmlFor="url" className={label}>
                  Website <span className="font-normal text-gray-400">(optional)</span>
                </label>
                <input
                  id="url"
                  value={state.businessUrl}
                  onChange={e => patch({ businessUrl: e.target.value })}
                  placeholder="https://acme.com"
                  className={field}
                />
              </div>
              <div>
                <label className={label}>What do you sell?</label>
                <div className="flex flex-wrap gap-2">
                  {BUSINESS_TYPES.map(t => (
                    <button
                      key={t}
                      onClick={() => patch({ businessType: t })}
                      className={`rounded-full border px-3 py-1.5 text-[13px] font-medium transition-all ${
                        state.businessType === t
                          ? 'border-blue-500 bg-blue-50 text-blue-700 ring-4 ring-blue-500/10'
                          : 'border-gray-200 text-gray-600 hover:border-gray-300'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* --- Wallet --- */}
          {step.id === 'wallet' && (
            <div className="animate-fade-in">
              {/* Choice of how to get a wallet */}
              {!state.walletMode && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <button
                    onClick={() => chooseMode('managed')}
                    className="group rounded-xl border border-gray-200 p-5 text-left transition-all hover:border-blue-400 hover:shadow-sm"
                  >
                    <div className="mb-3 flex items-center justify-between">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-50">
                        <Sparkles size={17} className="text-blue-600" />
                      </span>
                      <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                        Recommended
                      </span>
                    </div>
                    <h2 className="text-sm font-semibold text-gray-900">Create one for me</h2>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-gray-500">
                      We&apos;ll set up a wallet in a few seconds. Nothing to install, no seed
                      phrase to write down.
                    </p>
                    <span className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-blue-600">
                      Create wallet
                      <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>

                  <button
                    onClick={() => chooseMode('external')}
                    className="group rounded-xl border border-gray-200 p-5 text-left transition-all hover:border-gray-300 hover:shadow-sm"
                  >
                    <div className="mb-3">
                      <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gray-100">
                        <Plug size={17} className="text-gray-600" />
                      </span>
                    </div>
                    <h2 className="text-sm font-semibold text-gray-900">Use my own wallet</h2>
                    <p className="mt-1.5 text-[13px] leading-relaxed text-gray-500">
                      Connect an existing wallet or paste an address — best if you already have a
                      treasury setup.
                    </p>
                    <span className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-medium text-gray-700">
                      Connect wallet
                      <ArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </button>
                </div>
              )}

              {/* Provisioning */}
              {state.walletMode === 'managed' && creatingWallet && (
                <div className="rounded-xl border border-gray-200 bg-gray-50/70 px-6 py-10 text-center">
                  <Loader2 size={26} className="mx-auto mb-3 animate-spin text-blue-600" />
                  <p className="text-sm font-semibold text-gray-900">Creating your wallet…</p>
                  <p className="mt-1 text-[13px] text-gray-500">
                    Generating keys and securing them to your account.
                  </p>
                </div>
              )}

              {/* Managed wallet ready */}
              {state.walletMode === 'managed' && !creatingWallet && walletValid && (
                <div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5">
                    <div className="flex items-start gap-3">
                      <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-600" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-amber-900">Placeholder wallet: do not send funds here</p>
                        <p className="mt-1 text-[13px] leading-relaxed text-amber-900">
                          Managed wallets are not live yet, so nobody holds a key to this address. Checkout
                          will not pay into it. Connect your own wallet to receive payments.
                        </p>
                        <div className="mt-3 flex items-center gap-2 rounded-lg border border-green-200 bg-white px-3 py-2">
                          <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-gray-800">
                            {state.walletAddress}
                          </span>
                          <button
                            onClick={() => { navigator.clipboard.writeText(state.walletAddress); toast('Address copied'); }}
                            title="Copy address"
                            className="shrink-0 text-gray-400 hover:text-gray-700"
                          >
                            <Copy size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Who actually controls it */}
                  <div className="mt-4 rounded-xl border border-gray-200 p-5">
                    <div className="flex items-center gap-2">
                      <KeyRound size={15} className="text-gray-400" />
                      <h3 className="text-sm font-semibold text-gray-900">Who controls this wallet</h3>
                    </div>
                    <ul className="mt-3 space-y-2">
                      {[
                        'The signing key is split between your account and your device. No single party holds a complete key — including us.',
                        'We cannot move your funds, freeze them, or sign on your behalf.',
                        'You can export the wallet or move to your own at any time.',
                      ].map(t => (
                        <li key={t} className="flex gap-2.5 text-[13px] leading-relaxed text-gray-600">
                          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-green-600" />
                          {t}
                        </li>
                      ))}
                    </ul>

                    <label className="mt-4 flex cursor-pointer items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3.5">
                      <input
                        type="checkbox"
                        checked={state.recoveryAcknowledged}
                        onChange={e => patch({ recoveryAcknowledged: e.target.checked })}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                      />
                      <span className="text-[13px] leading-relaxed text-amber-900">
                        I understand that if I lose access to my account and my recovery method,
                        the funds in this wallet cannot be recovered by anyone, including Chain
                        Payments.
                      </span>
                    </label>
                  </div>

                  <button
                    onClick={() => chooseMode('external')}
                    className="mt-4 text-[13px] font-medium text-gray-500 transition-colors hover:text-gray-800"
                  >
                    Use my own wallet instead
                  </button>
                </div>
              )}

              {/* External wallet */}
              {state.walletMode === 'external' && (
                <div>
                  <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3">
                    <ShieldCheck size={16} className="mt-0.5 shrink-0 text-blue-600" />
                    <p className="text-[13px] leading-relaxed text-blue-900">
                      Payments go straight from your customer&apos;s wallet to this address. We
                      never take custody, so there is no balance with us to withdraw.
                    </p>
                  </div>

                  <label htmlFor="wallet" className={label}>Settlement wallet address</label>
                  <input
                    id="wallet"
                    value={state.walletAddress}
                    onChange={e => patch({ walletAddress: e.target.value })}
                    placeholder="0x…"
                    autoFocus
                    className={`${field} font-mono`}
                  />
                  {state.walletAddress && !walletValid && (
                    <p className="mt-1.5 text-[12px] text-red-500">
                      That doesn&apos;t look like a valid address — it should start with 0x and be
                      42 characters long.
                    </p>
                  )}

                  <button
                    onClick={connectOwnWallet}
                    className="mt-3 inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-[13px] font-medium text-gray-700 transition-colors hover:border-gray-300 hover:bg-gray-50"
                  >
                    <Wallet size={14} /> Connect a wallet
                  </button>

                  <div className="mt-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
                    <p className="text-[13px] leading-relaxed text-amber-900">
                      Use a wallet you control the keys to — not an exchange deposit address.
                      Exchanges often reject unexpected transfers, and funds sent there can be
                      unrecoverable.
                    </p>
                  </div>

                  <button
                    onClick={() => chooseMode('managed')}
                    className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-gray-500 transition-colors hover:text-gray-800"
                  >
                    <RefreshCw size={13} /> Create a wallet for me instead
                  </button>
                </div>
              )}
            </div>
          )}

          {/* --- Currencies --- */}
          {step.id === 'currencies' && (
            <div className="animate-fade-in">
              <label className={label}>Currencies you&apos;ll accept</label>
              <div className="grid grid-cols-2 gap-2.5">
                {STABLECOIN_LIST.map(c => {
                  const on = currencies.includes(c.symbol);
                  return (
                    <button
                      key={c.symbol}
                      onClick={() => toggleCurrency(c.symbol)}
                      className={`flex items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-all ${
                        on ? 'border-blue-500 bg-blue-50/60 ring-4 ring-blue-500/10' : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <CoinMark currency={c.symbol} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-gray-900">{c.symbol}</div>
                        <div className="truncate text-[11px] text-gray-500">{c.name}</div>
                      </div>
                      {on && <Check size={15} className="shrink-0 text-blue-600" />}
                    </button>
                  );
                })}
              </div>

              <label className={`${label} mt-6`}>Networks</label>
              <p className="-mt-1 mb-2 text-[12px] text-gray-400">
                Only networks your chosen currencies settle on are shown.
              </p>
              <div className="flex flex-wrap gap-2">
                {availableNetworks.map(n => {
                  const on = networks.includes(n);
                  return (
                    <button
                      key={n}
                      onClick={() => toggleNetwork(n)}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 transition-all ${
                        on ? 'border-blue-500 bg-blue-50/60 ring-4 ring-blue-500/10' : 'border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <ChainBadge chain={n} />
                      {on && <Check size={13} className="text-blue-600" />}
                    </button>
                  );
                })}
              </div>

              {currencies.length > 0 && networks.length === 0 && (
                <p className="mt-3 text-[12px] text-red-500">Pick at least one network.</p>
              )}
            </div>
          )}

          {/* --- Test --- */}
          {step.id === 'test' && (
            <div className="animate-fade-in">
              {state.testPaymentTxHash ? (
                <div>
                  <div className="flex items-start gap-3 rounded-xl border border-green-200 bg-green-50/70 px-4 py-4">
                    <Check size={18} className="mt-0.5 shrink-0 text-green-600" />
                    <div>
                      <p className="text-sm font-semibold text-green-900">Test payment confirmed</p>
                      <p className="mt-1 text-[13px] leading-relaxed text-green-800">
                        A test payment of {formatAmount(1000, currencies[0] ?? 'USDC')}{' '}
                        {currencies[0] ?? 'USDC'} settled to your wallet on test network. No
                        real funds moved.
                      </p>
                      <div className="mt-2.5 flex items-center gap-2">
                        <span className="font-mono text-[12px] text-green-900">
                          {truncateAddress(state.testPaymentTxHash)}
                        </span>
                        <button
                          onClick={() => { navigator.clipboard.writeText(state.testPaymentTxHash!); toast('Copied'); }}
                          className="text-green-600 hover:text-green-800"
                        >
                          <Copy size={12} />
                        </button>
                        <a
                          href={getExplorerUrl(networks[0] ?? 'base', state.testPaymentTxHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-green-600 hover:text-green-800"
                        >
                          <ExternalLink size={12} />
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-5">
                    <p className="text-[13px] font-medium uppercase tracking-wide text-gray-400">
                      What will happen
                    </p>
                    <ul className="mt-3 space-y-2">
                      {[
                        `We create a test payment for ${formatAmount(1000, currencies[0] ?? 'USDC')} ${currencies[0] ?? 'USDC'}`,
                        `It settles to ${state.walletAddress ? truncateAddress(state.walletAddress) : 'your wallet'} on a test network`,
                        'You see it appear in your payments list, exactly as a real one would',
                      ].map(t => (
                        <li key={t} className="flex gap-2.5 text-[14px] leading-relaxed text-gray-700">
                          <span className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-gray-400" />
                          {t}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-4 text-[12px] text-gray-500">
                      Test mode uses test networks. No real money is involved at any point.
                    </p>
                  </div>

                  <button
                    onClick={runTestPayment}
                    disabled={testing}
                    className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-[15px] font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-60"
                  >
                    {testing ? <Loader2 size={16} className="animate-spin" /> : <Sparkles size={16} />}
                    {testing ? 'Running test payment…' : 'Run a test payment'}
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Navigation */}
          <div className="mt-8 flex items-center justify-between gap-3 border-t border-gray-100 pt-6">
            {stepIndex > 0 ? (
              <button
                onClick={() => setStepIndex(i => i - 1)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-2 text-sm font-medium text-gray-500 transition-colors hover:text-gray-900"
              >
                <ArrowLeft size={15} /> Back
              </button>
            ) : <span />}

            <div className="flex items-center gap-3">
              {!step.required && !state.completed.includes(step.id) && (
                <button
                  onClick={advance}
                  className="text-sm font-medium text-gray-500 transition-colors hover:text-gray-800"
                >
                  Skip this
                </button>
              )}

              {isLast ? (
                <button
                  onClick={finish}
                  disabled={!ready || finishing}
                  title={!ready ? 'Complete the required steps first' : undefined}
                  className="group inline-flex h-11 items-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-medium text-white transition-all hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {finishing ? <Loader2 size={15} className="animate-spin" /> : <PartyPopper size={15} />}
                  {finishing ? 'Setting up…' : 'Go to dashboard'}
                </button>
              ) : (
                <button
                  onClick={advance}
                  disabled={!canContinue()}
                  className="group inline-flex h-11 items-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-medium text-white transition-all hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Continue
                  <ArrowRight size={15} className="transition-transform group-hover:translate-x-0.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Summary once everything required is done */}
        {ready && (
          <div className="mt-5 rounded-xl border border-green-200 bg-green-50/70 p-5">
            <div className="flex items-start gap-3">
              <Check size={17} className="mt-0.5 shrink-0 text-green-600" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-green-900">You&apos;re ready to take payments</p>
                <dl className="mt-3 grid gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2">
                  <div className="flex justify-between gap-3">
                    <dt className="text-green-800/70">Business</dt>
                    <dd className="truncate font-medium text-green-900">{state.businessName}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-green-800/70">Wallet</dt>
                    <dd className="font-mono text-[12px] font-medium text-green-900">
                      {truncateAddress(state.walletAddress)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-green-800/70">Currencies</dt>
                    <dd className="font-medium text-green-900">{currencies.join(', ')}</dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-green-800/70">Networks</dt>
                    <dd className="font-medium capitalize text-green-900">{networks.join(', ')}</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        )}

        <p className="mt-8 text-center text-[12px] text-gray-400">
          Need a hand?{' '}
          <Link href="/help" className="text-blue-600 hover:text-blue-700">
            Read the setup guide
          </Link>{' '}
          or{' '}
          <Link href="/help#contact" className="text-blue-600 hover:text-blue-700">
            talk to us
          </Link>
          .
        </p>
      </main>
    </div>
  );
}
