'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowUpFromLine, Copy, ExternalLink, Eye, EyeOff, Plus, Trash2 } from 'lucide-react';
import { PayoutFields, payoutNeeds } from '@/components/payout-fields';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinBadge } from '@/components/ui/coin-badge';
import { Button, Empty, Field, inputClass, PageHeader, parseMinor, Stat, Tabs, useAction, useCopy } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { TransferDialog } from '@/components/transfer-dialog';
import { useAccountInfo } from '@/lib/account';
import { api } from '@/lib/api';
import { chainsFor, SETTLING, useBalancesOf, type Balance } from '@/lib/balances';
import { formatAmount, getCoin, STABLECOIN_LIST, toUsdCents } from '@/lib/currencies';
import { usePayoutAddresses } from '@/lib/payout-addresses';
import { usePayments, useRecords } from '@/lib/records';
import { explorerAddressUrl, isEvmAddress, isSolanaAddress, networkLabel, payoutFor } from '@/lib/settlement';
import { useTransfers } from '@/lib/transfers';
import { formatRelativeTime, formatUSDC, truncateAddress } from '@/lib/utils';
import type { Chain, Transfer } from '@/types';

interface SavedWallet { id: string; label: string; address: string; created_at: string }
interface WalletView { key: string; label: string; address: string; savedId: string | null; settlement: boolean; balances: Balance[]; loading: boolean }

const usd = (balances: Balance[]) => balances.reduce((sum, b) => sum + toUsdCents(b.minor ?? 0, b.currency), 0);
const ALL = chainsFor('USDC');

export default function WalletsPage() {
  const { payout } = usePayoutAddresses();
  const saved = useRecords<SavedWallet>('wallets', []);
  const [tab, setTab] = useState<'overview' | 'settlement' | 'networks'>('overview');
  const [hidden, setHidden] = useState(false);
  const [adding, setAdding] = useState(false);
  const [depositing, setDepositing] = useState<WalletView | null>(null);
  const [withdrawing, setWithdrawing] = useState<WalletView | null>(null);
  const [signing, setSigning] = useState<Transfer | null>(null);
  const { run } = useAction();

  const settlement = [payoutFor(payout, 'base'), payoutFor(payout, 'solana')].filter(a => a !== null);
  const list = [
    ...settlement.map(address => ({ address, savedId: null, settlement: true, label: isEvmAddress(address) ? 'Settlement wallet' : 'Solana settlement wallet' })),
    ...saved.items.filter(w => !settlement.includes(w.address)).map(w => ({ address: w.address, savedId: w.id, settlement: false, label: w.label })),
  ];
  const held = useBalancesOf(list.map(w => w.address));
  const wallets: WalletView[] = list.map((w, i) => ({ ...w, key: `${w.savedId}${w.address}`, balances: held[i].balances, loading: held[i].loading }));
  const all = wallets.flatMap(w => w.balances);
  const unread = all.filter(b => b.minor === null).length;
  const shown = (value: string) => (hidden ? '••••' : value);

  return (
    <div>
      <PageHeader title="Wallets & Treasury" description="Balances are read live from each network. You hold the keys; we never do.">
        <Button tone="plain" icon={hidden ? Eye : EyeOff} onClick={() => setHidden(!hidden)}>{hidden ? 'Show' : 'Hide'} balances</Button>
        <Button icon={Plus} onClick={() => setAdding(true)}>Add wallet</Button>
      </PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'overview', label: 'Overview' }, { value: 'settlement', label: 'Where you get paid' }, { value: 'networks', label: 'Networks' },
      ]} />

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Total balance" value={shown(`≈ ${formatUSDC(usd(all))}`)}
              note={unread ? `${unread} balance${unread === 1 ? '' : 's'} could not be read` : 'US dollar equivalent'} />
            {STABLECOIN_LIST.filter(c => chainsFor(c.symbol).length).map(c => (
              <Stat key={c.symbol} label={c.symbol} value={shown(formatAmount(all.filter(b => b.currency === c.symbol).reduce((sum, b) => sum + (b.minor ?? 0), 0), c.symbol))} note="Across all wallets and networks" />
            ))}
          </div>
          <div className="grid items-start gap-6 lg:grid-cols-3">
            <div className="space-y-3 lg:col-span-2">
              {wallets.length === 0 && (
                <Empty title={saved.loading ? 'Loading…' : 'No wallets yet'}>Choose where you get paid, or add a wallet to watch its balance.</Empty>
              )}
              {wallets.map(w => (
                <div key={w.key} className="rounded-xl border border-gray-200 bg-white p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-gray-900">{w.label}</p>
                      <a href={explorerAddressUrl(isEvmAddress(w.address) ? 'base' : 'solana', w.address)} target="_blank" rel="noopener noreferrer"
                        className="mt-0.5 inline-flex items-center gap-1 font-mono text-xs text-gray-500 hover:text-blue-600">{truncateAddress(w.address)} <ExternalLink size={11} /></a>
                    </div>
                    <div className="flex gap-1.5">
                      <Button small tone="plain" icon={ArrowDownToLine} onClick={() => setDepositing(w)}>Deposit</Button>
                      <Button small tone="plain" icon={ArrowUpFromLine} onClick={() => setWithdrawing(w)}>Withdraw</Button>
                      {w.savedId && <Button small tone="danger" icon={Trash2} aria-label={`Remove ${w.label}`} title="Remove from this list" onClick={() => run(() => saved.remove(w.savedId!), 'Wallet removed from this list')} />}
                    </div>
                  </div>
                  <div className="mt-4 grid gap-2 sm:grid-cols-2">
                    {w.loading && <p className="text-xs text-gray-400">Reading balances…</p>}
                    {w.balances.map(b => (
                      <div key={b.chain + b.currency} className="flex items-center justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm">
                        <span className="flex items-center gap-1.5"><ChainBadge chain={b.chain} /><span className="text-xs text-gray-500">{b.currency}</span></span>
                        <span className="font-semibold tabular-nums text-gray-900">{b.minor === null ? <span className="text-xs font-normal text-amber-600">No answer</span> : shown(formatAmount(b.minor, b.currency))}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            <Activity />
          </div>
        </div>
      )}
      {tab === 'settlement' && <SettlementWallets />}
      {tab === 'networks' && (
        <div className="grid gap-3 sm:grid-cols-2">
          {ALL.map(chain => (
            <div key={chain} className="flex items-center justify-between rounded-xl border border-gray-200 bg-white p-4">
              <div><p className="text-sm font-semibold text-gray-900">{networkLabel(chain)}</p><p className="text-xs text-gray-500">{payoutFor(payout, chain) ? `Pays into ${truncateAddress(payoutFor(payout, chain)!)}` : 'No settlement wallet for this network'}</p></div>
              <div className="flex gap-1">{SETTLING.filter(s => s.chain === chain).map(s => <CoinBadge key={s.currency} currency={s.currency} size="sm" />)}</div>
            </div>
          ))}
          <p className="text-xs text-gray-400 sm:col-span-2">You choose the networks on each payment link. Payments go straight to your wallet, so there is no payout schedule to set.</p>
        </div>
      )}

      {adding && <AddWallet saved={saved} onClose={() => setAdding(false)} />}
      {depositing && <Deposit wallet={depositing} onClose={() => setDepositing(null)} />}
      {withdrawing && <Withdraw wallet={withdrawing} onClose={() => setWithdrawing(null)} onSign={t => { setWithdrawing(null); setSigning(t); }} />}
      {signing && <TransferDialog transfer={signing} title="Withdraw" onClose={() => setSigning(null)} />}
    </div>
  );
}

function Activity() {
  const payments = usePayments();
  const transfers = useTransfers();
  const rows = [
    ...payments.items.filter(p => p.status === 'succeeded').map(p => ({ id: p.id, sign: '+', label: 'Payment received', chain: p.chain, currency: p.currency, amount: p.amount, at: p.created_at })),
    ...transfers.items.filter(t => t.status === 'completed').map(t => ({ id: t.id, sign: '-', label: t.kind === 'refund' ? 'Refund sent' : t.kind === 'payout' ? 'Seller payout' : 'Sent', chain: t.chain, currency: t.currency, amount: t.amount, at: t.confirmed_at ?? t.created_at })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 10);
  return (
    <div className="rounded-xl border border-gray-200 bg-white">
      <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold text-gray-900">Recent activity</h2>
      {rows.length === 0 && <p className="px-4 py-6 text-sm text-gray-500">Payments and transfers show here.</p>}
      {rows.map(r => (
        <div key={r.id} className="flex items-center justify-between gap-2 border-b border-gray-50 px-4 py-3 last:border-0">
          <div><p className="flex items-center gap-1.5 text-sm text-gray-900">{r.label} <ChainBadge chain={r.chain} showLabel={false} /></p><p className="text-xs text-gray-400">{formatRelativeTime(r.at)}</p></div>
          <span className={`text-sm font-semibold ${r.sign === '+' ? 'text-green-700' : 'text-gray-900'}`}>{r.sign}{formatAmount(r.amount, r.currency)}</span>
        </div>
      ))}
    </div>
  );
}

function SettlementWallets() {
  const { payout, setPayout } = usePayoutAddresses();
  const { account } = useAccountInfo();
  const router = useRouter();
  const { run, busy } = useAction();
  const needs = payoutNeeds('USDC', ALL, payout);
  const valid = (!payout.evm || needs.evmOk) && (!payout.solana || needs.solanaOk);
  const saved = !!account?.payout && account.payout.evm === payout.evm && account.payout.solana === payout.solana;
  return (
    <div className="max-w-xl space-y-4">
      <PayoutFields needs={needs} payout={payout} setPayout={setPayout} note="Links and invoices you already made keep the wallet they were made with." />
      {account && (
        <div className="flex items-center gap-3">
          <Button busy={busy} disabled={!valid || saved || !(payout.evm || payout.solana)} onClick={() => run(async () => {
            await api('/api/account', 'PATCH', { payout });
            router.refresh();
          }, 'Settlement wallets saved')}>Save to my account</Button>
          <span className="text-xs text-gray-500">{saved ? 'Saved. Every browser you sign in from uses these.' : 'Not saved to your account yet. AI agents need this too.'}</span>
        </div>
      )}
    </div>
  );
}

function AddWallet({ saved, onClose }: { saved: ReturnType<typeof useRecords<SavedWallet>>; onClose: () => void }) {
  const [label, setLabel] = useState('');
  const [address, setAddress] = useState('');
  const { run, busy } = useAction();
  const valid = isEvmAddress(address) || isSolanaAddress(address);
  return (
    <Modal open onClose={onClose} title="Add wallet" footer={<>
      <Button tone="plain" onClick={onClose}>Cancel</Button>
      <Button busy={busy} disabled={!label.trim() || !valid} onClick={async () => { if (await run(() => saved.add({ label, address }), 'Wallet added')) onClose(); }}>Add wallet</Button>
    </>}>
      <div className="space-y-4">
        <p className="text-sm text-gray-500">This follows a wallet’s balance. To be paid into it, set it under “Where you get paid”.</p>
        <Field label="Label"><input className={inputClass} value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Savings" /></Field>
        <Field label="Wallet address" hint="Ethereum-style (0x…) or Solana" error={address && !valid && 'Enter a valid wallet address'}>
          <input className={`${inputClass} font-mono`} value={address} onChange={e => setAddress(e.target.value.trim())} spellCheck={false} />
        </Field>
      </div>
    </Modal>
  );
}

function Deposit({ wallet, onClose }: { wallet: WalletView; onClose: () => void }) {
  const copy = useCopy();
  const { data: qr } = useQuery({
    queryKey: ['qr', wallet.address],
    queryFn: async () => (await import('qrcode')).toDataURL(wallet.address, { width: 440, margin: 1 }),
  });
  const chains: Chain[] = isEvmAddress(wallet.address) ? ALL.filter(c => c !== 'solana') : ['solana'];
  return (
    <Modal open onClose={onClose} title={`Deposit to ${wallet.label}`}>
      <div className="text-center">
        {/* eslint-disable-next-line @next/next/no-img-element -- generated here, nothing to optimise */}
        {qr ? <img src={qr} alt={`QR code for ${wallet.address}`} width={220} height={220} className="mx-auto rounded-lg border border-gray-200" /> : <div className="mx-auto h-[220px] w-[220px]" />}
        <p className="mt-4 break-all font-mono text-xs text-gray-700">{wallet.address}</p>
        <Button small tone="plain" icon={Copy} className="mt-3" onClick={() => copy(wallet.address, 'Address')}>Copy address</Button>
        <p className="mt-4 text-xs text-gray-500">Send only on {chains.map(networkLabel).join(', ')}. Anything sent on another network may be lost.</p>
      </div>
    </Modal>
  );
}

function Withdraw({ wallet, onClose, onSign }: { wallet: WalletView; onClose: () => void; onSign: (t: Transfer) => void }) {
  const { create } = useTransfers();
  const options = wallet.balances.filter(b => (b.minor ?? 0) > 0);
  const [index, setIndex] = useState(0);
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const { run, busy } = useAction();
  const from = options[index];
  if (!from) return <Modal open onClose={onClose} title="Withdraw"><Empty title="Nothing to withdraw">This wallet holds no USDC or EURC on the networks we support.</Empty></Modal>;
  const coin = getCoin(from.currency);
  const minor = parseMinor(amount, coin.minorUnits);
  const toOk = !!payoutFor({ evm: to, solana: to }, from.chain);
  const over = minor > from.minor!;
  return (
    <Modal open onClose={onClose} title={`Withdraw from ${wallet.label}`} footer={<>
      <Button tone="plain" onClick={onClose}>Cancel</Button>
      <Button busy={busy} disabled={!toOk || !(minor > 0) || over} onClick={() => run(async () => {
        onSign(await create({ kind: 'send', to, chain: from.chain, currency: from.currency, amount: minor, label: 'Withdrawal' }));
      })}>Continue to sign</Button>
    </>}>
      <div className="space-y-4">
        <Field label="From">
          <select className={inputClass} value={index} onChange={e => { setIndex(Number(e.target.value)); setAmount(''); }}>
            {options.map((b, i) => <option key={b.chain + b.currency} value={i}>{formatAmount(b.minor!, b.currency)} {b.currency} on {networkLabel(b.chain)}</option>)}
          </select>
        </Field>
        <Field label="To" error={to && !toOk && `Enter a wallet address for ${networkLabel(from.chain)}`}>
          <input className={`${inputClass} font-mono`} value={to} onChange={e => setTo(e.target.value.trim())} spellCheck={false} />
        </Field>
        <Field label={`Amount (${from.currency})`} error={over && 'That is more than this wallet holds'}>
          <input className={inputClass} type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} />
        </Field>
        <button className="text-xs font-medium text-blue-600" onClick={() => setAmount((from.minor! / coin.minorUnits).toFixed(coin.precision))}>Use the full balance</button>
        <p className="text-xs text-gray-500">Connect {truncateAddress(wallet.address)} when you are asked to sign.</p>
      </div>
    </Modal>
  );
}
