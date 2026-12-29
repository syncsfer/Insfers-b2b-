'use client';

import { useState } from 'react';
import { encodeFunctionData } from 'viem';
import { Copy, Plus } from 'lucide-react';
import { EvmWallet } from '@/components/evm-wallet';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CurrencySelect } from '@/components/ui/currency-select';
import { DataTable, type Column } from '@/components/ui/data-table';
import {
  Button, ChainPicker, Field, inputClass, PageHeader, parseMinor, Tabs, useAction, useCopy,
} from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { StatusPill } from '@/components/ui/status-pill';
import { useEvm } from '@/hooks/use-evm';
import { api } from '@/lib/api';
import { chainsFor } from '@/lib/balances';
import { formatAmount, getCoin } from '@/lib/currencies';
import { holdTerms } from '@/lib/holds';
import { HOLD_TOKEN_DECIMALS, HOLDS_ADDRESS, holdsAbi } from '@/lib/holds-contract';
import { mockHolds } from '@/lib/mock-data';
import { usePayoutAddresses } from '@/lib/payout-addresses';
import { useList, useRefresh } from '@/lib/records';
import { isEvmAddress, networkLabel, toTokenUnits, type EvmChain } from '@/lib/settlement';
import { formatDate, formatRelativeTime, truncateAddress } from '@/lib/utils';
import type { Chain, Currency, HoldRecord } from '@/types';

type Status = HoldRecord['status'];
const SAMPLE: HoldRecord[] = mockHolds.map(h => ({
  id: h.id, chain: 'base', currency: 'USDC', amount: h.amount, captured_amount: h.captured_amount,
  released_amount: h.released_amount, status: h.status as Status, merchant_address: '', merchant_name: 'Acme Corp',
  duration: 604_800, customer_email: null, memo: null, from_address: h.from_address, expires_at: h.expires_at, created_at: h.created_at,
}));
const DURATIONS = [[3_600, '1 hour'], [86_400, '1 day'], [259_200, '3 days'], [604_800, '7 days'], [1_209_600, '14 days'], [2_592_000, '30 days']] as const;
const left = (h: HoldRecord) => h.amount - h.captured_amount - h.released_amount;

export default function HoldsPage() {
  const { items, real, loading, error } = useList<HoldRecord>('holds', SAMPLE);
  const refresh = useRefresh();
  const { run } = useAction();
  const copy = useCopy();
  const [tab, setTab] = useState<Status | 'all'>('all');
  const [adding, setAdding] = useState(false);
  const [acting, setActing] = useState<{ hold: HoldRecord; action: 'capture' | 'release' } | null>(null);
  const link = (h: { id: string }) => `${window.location.origin}/hold/${h.id}`;

  const columns: Column<HoldRecord>[] = [
    { key: 'status', header: 'Status', width: '130px', render: h => h.status === 'awaiting_deposit'
      ? <span className="rounded-full border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">Awaiting deposit</span>
      : <StatusPill status={h.status} size="sm" /> },
    { key: 'amount', header: 'Amount', width: '110px', align: 'right', render: h => <span className="font-semibold">{formatAmount(h.amount, h.currency)}</span> },
    { key: 'captured', header: 'Captured', width: '100px', align: 'right', render: h => formatAmount(h.captured_amount, h.currency) },
    { key: 'held', header: 'Still held', width: '100px', align: 'right', render: h => (h.from_address ? formatAmount(left(h), h.currency) : '-') },
    { key: 'chain', header: 'Network', width: '100px', render: h => <ChainBadge chain={h.chain} /> },
    { key: 'customer', header: 'Customer', width: '170px', render: h => (
      <div>
        <div className="truncate text-sm text-gray-900">{h.customer_email ?? h.memo ?? ''}</div>
        <div className="font-mono text-xs text-gray-400">{h.from_address ? truncateAddress(h.from_address) : ''}</div>
      </div>
    ) },
    { key: 'expires', header: 'Capture by', width: '120px', render: h => <span className="text-xs text-gray-600">{h.status === 'active' && h.expires_at ? formatDate(h.expires_at) : '-'}</span> },
    { key: 'created', header: 'Created', width: '100px', render: h => <span className="text-xs text-gray-500">{formatRelativeTime(h.created_at)}</span> },
    {
      key: 'actions', header: '', width: '190px', align: 'right',
      render: h => real && (
        <div className="flex justify-end gap-1.5">
          {h.status === 'awaiting_deposit' && <>
            <Button small icon={Copy} onClick={() => copy(link(h), 'Hold link')}>Copy link</Button>
            <Button small tone="plain" onClick={() => run(async () => { await api(`/api/data/holds/${h.id}`, 'DELETE'); await refresh(); }, 'Hold canceled')}>Cancel</Button>
          </>}
          {h.status === 'active' && <Button small onClick={() => setActing({ hold: h, action: 'capture' })}>Capture</Button>}
          {(h.status === 'active' || h.status === 'expired') && <Button small tone="plain" onClick={() => setActing({ hold: h, action: 'release' })}>Release</Button>}
        </div>
      ),
    },
  ];

  const tabs: { value: Status | 'all'; label: string }[] = [
    { value: 'all', label: 'All' }, { value: 'awaiting_deposit', label: 'Awaiting deposit' }, { value: 'active', label: 'Active' },
    { value: 'captured', label: 'Captured' }, { value: 'released', label: 'Released' }, { value: 'expired', label: 'Expired' },
  ];

  return (
    <div>
      <PageHeader title="Holds & Captures" description="The customer’s money waits in an escrow contract until you capture it or let it go">
        {real && <Button icon={Plus} onClick={() => setAdding(true)}>New hold</Button>}
      </PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={tabs.map(t => ({ ...t, count: items.filter(h => t.value === 'all' || h.status === t.value).length }))} />
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <DataTable columns={columns} data={items.filter(h => tab === 'all' || h.status === tab)} keyExtractor={h => h.id}
          emptyMessage={error ?? (loading ? 'Loading…' : 'No holds here')} />
      </div>
      <p className="mt-3 text-xs text-gray-400">
        Holds run on test networks. The escrow contract has not had an independent security audit, so it is not offered with real money.
      </p>
      {adding && <NewHold onClose={() => setAdding(false)} onCreated={async id => { await refresh(); copy(link({ id }), 'Hold created. Link'); setAdding(false); }} />}
      {acting && <HoldAction {...acting} onClose={() => { setActing(null); refresh(); }} />}
    </div>
  );
}

function NewHold({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => Promise<void> }) {
  const { payout, setPayout } = usePayoutAddresses();
  const [currency, setCurrency] = useState<Currency>('USDC');
  const [chain, setChain] = useState<Chain>('base');
  const [amount, setAmount] = useState('');
  const [duration, setDuration] = useState(604_800);
  const [email, setEmail] = useState('');
  const [memo, setMemo] = useState('');
  const { run, busy } = useAction();
  const evm = (c: Currency) => chainsFor(c).filter(x => x !== 'solana');
  const minor = parseMinor(amount, getCoin(currency).minorUnits);

  return (
    <Modal open onClose={onClose} title="New hold" footer={<>
      <Button tone="plain" onClick={onClose}>Cancel</Button>
      <Button busy={busy} disabled={!(minor > 0) || !isEvmAddress(payout.evm)} onClick={() => run(async () => {
        const { id } = await api<{ id: string }>('/api/data/holds', 'POST',
          { currency, chain, amount: minor, duration, email: email || null, memo: memo || null, merchantAddress: payout.evm });
        await onCreated(id);
      })}>Create hold</Button>
    </>}>
      <div className="space-y-4">
        <Field label="Currency">
          <CurrencySelect value={currency} onChange={c => { setCurrency(c); if (!evm(c).includes(chain as EvmChain)) setChain(evm(c)[0]); }}
            isDisabled={c => (evm(c).length ? null : 'Not available for holds')} />
        </Field>
        <div><p className="mb-1.5 text-sm font-medium text-gray-700">Network</p><ChainPicker chains={evm(currency)} value={chain} onChange={setChain} /></div>
        <div className="grid grid-cols-2 gap-4">
          <Field label={`Amount (${currency})`}><input className={inputClass} type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
          <Field label="Time to capture" hint="Counted from the deposit">
            <select className={inputClass} value={duration} onChange={e => setDuration(Number(e.target.value))}>
              {DURATIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Your wallet" error={payout.evm && !isEvmAddress(payout.evm) && 'Enter a valid 0x wallet address'} hint="Captured money goes here, and only this wallet can capture. You need to be able to sign with it.">
          <input className={`${inputClass} font-mono`} value={payout.evm} onChange={e => setPayout({ evm: e.target.value.trim() })} placeholder="0x…" spellCheck={false} />
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Customer email (optional)"><input className={inputClass} type="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
          <Field label="What it is for (optional)" hint="The customer sees this"><input className={inputClass} value={memo} onChange={e => setMemo(e.target.value)} placeholder="e.g. Rental deposit" /></Field>
        </div>
      </div>
    </Modal>
  );
}

function HoldAction({ hold: h, action, onClose }: { hold: HoldRecord; action: 'capture' | 'release'; onClose: () => void }) {
  const { send } = useEvm();
  const { run, busy } = useAction();
  const [amount, setAmount] = useState('');
  const capturing = action === 'capture';
  const minor = capturing && amount ? parseMinor(amount, getCoin(h.currency).minorUnits) : left(h);
  const valid = minor > 0 && minor <= left(h);
  const label = `${formatAmount(valid ? minor : 0, h.currency)} ${h.currency}`;

  const submit = async () => {
    const { id } = holdTerms(h);
    const data = capturing
      ? encodeFunctionData({ abi: holdsAbi, functionName: 'capture', args: [id, toTokenUnits(minor, h.currency, HOLD_TOKEN_DECIMALS)] })
      : encodeFunctionData({ abi: holdsAbi, functionName: 'release', args: [id] });
    if (await run(() => send(h.chain, HOLDS_ADDRESS, data), capturing ? `Captured ${label}` : `Released ${label} to the customer`)) onClose();
  };

  return (
    <Modal open onClose={onClose} title={capturing ? 'Capture funds' : 'Release funds'}>
      <div className="space-y-4">
        <p className="text-sm text-gray-600">
          {capturing
            ? `Moves money from escrow to your wallet on ${networkLabel(h.chain)}. Anything you leave stays held until you capture or release it.`
            : `Returns ${label} to the customer’s wallet, ${truncateAddress(h.from_address ?? '')}. This cannot be undone.`}
        </p>
        {capturing && (
          <Field label={`Amount (${h.currency})`} hint={`Up to ${formatAmount(left(h), h.currency)}`} error={amount !== '' && !valid && `Enter up to ${formatAmount(left(h), h.currency)}`}>
            <input className={inputClass} type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} placeholder={(left(h) / getCoin(h.currency).minorUnits).toFixed(getCoin(h.currency).precision)} />
          </Field>
        )}
        <EvmWallet mustBe={h.status === 'expired' ? undefined : h.merchant_address}>
          <Button className="w-full" busy={busy} disabled={!valid} onClick={submit}>{capturing ? 'Capture' : 'Release'} {label}</Button>
        </EvmWallet>
      </div>
    </Modal>
  );
}
