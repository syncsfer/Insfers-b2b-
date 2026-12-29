'use client';

import { useState } from 'react';
import { ArrowRight, Copy, ExternalLink, Plus, Send, Star, Trash2 } from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinBadge, Money } from '@/components/ui/coin-badge';
import { CurrencySelect } from '@/components/ui/currency-select';
import { DataTable, type Column } from '@/components/ui/data-table';
import {
  Button, ChainPicker, Empty, Field, inputClass, PageHeader, parseMinor, Stat, Tabs, useAction, useCopy,
} from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { StatusPill } from '@/components/ui/status-pill';
import { TransferDialog } from '@/components/transfer-dialog';
import { chainsFor, useBalances } from '@/lib/balances';
import { formatAmount, getCoin, toUsdCents } from '@/lib/currencies';
import { mockSavedRecipients } from '@/lib/mock-data';
import { usePayoutAddresses } from '@/lib/payout-addresses';
import { useRecords } from '@/lib/records';
import { explorerTxUrl, networkLabel, payoutFor } from '@/lib/settlement';
import { useTransfers } from '@/lib/transfers';
import { formatRelativeTime, formatUSDC, truncateAddress } from '@/lib/utils';
import type { Chain, Currency, SavedRecipient, Transfer } from '@/types';

type Tab = 'send' | 'history' | 'recipients';
const ALL_CHAINS = chainsFor('USDC');
const addressOk = (address: string, chain: Chain) => !!payoutFor({ evm: address, solana: address }, chain);

export default function SendMoneyPage() {
  const [tab, setTab] = useState<Tab>('send');
  const [prefill, setPrefill] = useState<SavedRecipient | null>(null);
  const [signing, setSigning] = useState<Transfer | null>(null);
  const transfers = useTransfers();
  const recipients = useRecords<SavedRecipient>('recipients', mockSavedRecipients);

  return (
    <div>
      <PageHeader title="Send Money" description="Send stablecoins straight from your wallet to anyone’s, on any network" />
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'send', label: 'Send' },
          { value: 'history', label: 'History', count: transfers.items.length },
          { value: 'recipients', label: 'Recipients', count: recipients.items.length },
        ]}
      />
      {tab === 'send' && (
        <SendForm key={prefill?.id} prefill={prefill} recipients={recipients} create={transfers.create} onSign={setSigning} />
      )}
      {tab === 'history' && <History transfers={transfers} onSign={setSigning} onSend={() => setTab('send')} />}
      {tab === 'recipients' && (
        <Recipients
          recipients={recipients}
          transfers={transfers.items}
          onSend={r => { setPrefill(r); setTab('send'); }}
        />
      )}
      {signing && (
        <TransferDialog
          transfer={signing}
          title={`Send ${formatAmount(signing.amount, signing.currency)} ${signing.currency}`}
          onClose={() => { setSigning(null); setTab('history'); }}
        />
      )}
    </div>
  );
}

type RecipientList = ReturnType<typeof useRecords<SavedRecipient>>;
type TransferList = ReturnType<typeof useTransfers>;

function SendForm({ prefill, recipients, create, onSign }: {
  prefill: SavedRecipient | null; recipients: RecipientList; create: TransferList['create']; onSign: (t: Transfer) => void;
}) {
  const [address, setAddress] = useState(prefill?.address ?? '');
  const [label, setLabel] = useState(prefill?.label ?? '');
  const [currency, setCurrency] = useState<Currency>('USDC');
  const [chain, setChain] = useState<Chain>(prefill?.chain ?? 'base');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [save, setSave] = useState(false);
  const { run, busy } = useAction();
  const { payout } = usePayoutAddresses();
  const { balances } = useBalances(payout);

  const coin = getCoin(currency);
  const chains = chainsFor(currency);
  const minor = parseMinor(amount, coin.minorUnits);
  const valid = addressOk(address, chain);
  const balance = balances.find(b => b.chain === chain && b.currency === currency)?.minor;
  const known = recipients.items.some(r => r.address === address);

  const submit = () => run(async () => {
    if (save && !known) {
      await recipients.add({ label: label || truncateAddress(address), full_name: label || 'Unnamed recipient', email: null, address, chain });
    }
    onSign(await create({ kind: 'send', to: address, chain, currency, amount: minor, label: label || null, memo: memo || null }));
  });

  return (
    <div className="mx-auto max-w-2xl space-y-5 rounded-xl border border-gray-200 bg-white p-6">
      {recipients.items.length > 0 && (
        <Field label="Saved recipient">
          <select
            className={inputClass}
            value={recipients.items.find(r => r.address === address && r.chain === chain)?.id ?? ''}
            onChange={e => {
              const r = recipients.items.find(x => x.id === e.target.value);
              if (!r) return;
              setAddress(r.address);
              setLabel(r.label);
              if (chainsFor(currency).includes(r.chain)) setChain(r.chain);
              else { setCurrency('USDC'); setChain(r.chain); }
            }}
          >
            <option value="">Someone new</option>
            {recipients.items.map(r => <option key={r.id} value={r.id}>{r.label} ({networkLabel(r.chain)})</option>)}
          </select>
        </Field>
      )}
      <Field label="Currency">
        <CurrencySelect
          value={currency}
          onChange={c => { setCurrency(c); if (!chainsFor(c).includes(chain)) setChain(chainsFor(c)[0]); }}
          isDisabled={c => (chainsFor(c).length ? null : 'Not available to send yet')}
        />
      </Field>
      <div>
        <p className="mb-1.5 text-sm font-medium text-gray-700">Network</p>
        <ChainPicker chains={chains} value={chain} onChange={setChain} />
      </div>
      <Field
        label="Recipient’s wallet address"
        error={address && !valid && `Enter a wallet address for ${networkLabel(chain)}`}
        hint="Check it carefully. A transfer cannot be reversed."
      >
        <input
          className={`${inputClass} font-mono`}
          value={address}
          onChange={e => setAddress(e.target.value.trim())}
          placeholder={chain === 'solana' ? 'Solana address' : '0x…'}
          spellCheck={false}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name (optional)">
          <input className={inputClass} value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. Vendor A" />
        </Field>
        <Field
          label={`Amount (${currency})`}
          hint={balance != null && `Your settlement wallet holds ${formatAmount(balance, currency)} on ${networkLabel(chain)}`}
        >
          <input className={inputClass} type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} placeholder={coin.precision ? '0.00' : '0'} />
        </Field>
      </div>
      <Field label="Memo (optional)" hint="For your records. It is not written on the blockchain.">
        <input className={inputClass} value={memo} onChange={e => setMemo(e.target.value)} placeholder="e.g. Invoice #1234" />
      </Field>
      {valid && !known && (
        <label className="flex cursor-pointer items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={save} onChange={e => setSave(e.target.checked)} /> Save this recipient
        </label>
      )}
      <div className="flex items-center justify-between gap-4 border-t border-gray-100 pt-5">
        <p className="text-xs text-gray-500">Next you connect the wallet to send from and sign. You pay the network fee; we charge nothing.</p>
        <Button onClick={submit} busy={busy} disabled={!valid || !(minor > 0)}>Continue <ArrowRight size={15} /></Button>
      </div>
    </div>
  );
}

function History({ transfers, onSign, onSend }: { transfers: TransferList; onSign: (t: Transfer) => void; onSend: () => void }) {
  const { run } = useAction();
  const { items, loading, error, cancel } = transfers;
  const sent = items.filter(t => t.status === 'completed');
  const usd = sent.reduce((sum, t) => sum + toUsdCents(t.amount, t.currency), 0);

  const columns: Column<Transfer>[] = [
    { key: 'status', header: 'Status', width: '130px', render: t => <StatusPill status={t.status} size="sm" /> },
    {
      key: 'to', header: 'To', width: '200px',
      render: t => (
        <div>
          {t.recipient_label && <div className="text-sm font-medium text-gray-900">{t.recipient_label}</div>}
          <div className="font-mono text-xs text-gray-500">{t.recipient_address ? truncateAddress(t.recipient_address) : 'Waiting for the customer'}</div>
        </div>
      ),
    },
    { key: 'kind', header: 'Type', width: '90px', render: t => <span className="text-sm capitalize text-gray-600">{t.details?.agentId ? `${t.kind} (agent)` : t.kind ?? 'send'}</span> },
    { key: 'amount', header: 'Amount', width: '110px', align: 'right', render: t => <span className="font-semibold"><Money minor={t.amount} currency={t.currency} showTicker={false} /></span> },
    { key: 'coin', header: 'Currency', width: '90px', render: t => <CoinBadge currency={t.currency} size="sm" /> },
    { key: 'chain', header: 'Network', width: '100px', render: t => <ChainBadge chain={t.chain} /> },
    { key: 'memo', header: 'Memo', width: '140px', render: t => <span className="text-sm text-gray-500">{t.memo || '-'}</span> },
    { key: 'time', header: 'Created', width: '110px', render: t => <span className="text-xs text-gray-500">{formatRelativeTime(t.created_at)}</span> },
    {
      key: 'action', header: '', width: '150px', align: 'right',
      render: t => t.status === 'draft' && t.recipient_address ? (
        <div className="flex justify-end gap-2">
          <Button small tone="plain" onClick={() => run(() => cancel(t.id), 'Transfer canceled')}>Cancel</Button>
          <Button small onClick={() => onSign(t)}>Sign</Button>
        </div>
      ) : t.status === 'confirming' ? (
        <Button small tone="plain" onClick={() => onSign(t)}>View</Button>
      ) : t.tx_hash && (
        <a href={explorerTxUrl(t.chain, t.tx_hash)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-blue-600">
          Explorer <ExternalLink size={11} />
        </a>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat label="Total sent" value={`≈ ${formatUSDC(usd)}`} note="US dollar equivalent, confirmed on-chain" />
        <Stat label="Completed" value={sent.length} />
        <Stat label="Waiting for your signature" value={items.filter(t => t.status === 'draft' && t.recipient_address).length} />
      </div>
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <DataTable
          columns={columns}
          data={items}
          keyExtractor={t => t.id}
          emptyMessage={error ?? (loading ? 'Loading…' : 'Nothing sent yet')}
          emptyAction={!loading && !error && <button onClick={onSend} className="text-sm font-medium text-blue-600">Send your first transfer</button>}
        />
      </div>
    </div>
  );
}

function Recipients({ recipients, transfers, onSend }: {
  recipients: RecipientList; transfers: Transfer[]; onSend: (r: SavedRecipient) => void;
}) {
  const [adding, setAdding] = useState(false);
  const { run } = useAction();
  const copy = useCopy();
  return (
    <div>
      <div className="mb-4 flex justify-end"><Button icon={Plus} onClick={() => setAdding(true)}>Add Recipient</Button></div>
      {recipients.items.length === 0 && (
        <Empty title={recipients.error ?? (recipients.loading ? 'Loading…' : 'No saved recipients')}>
          {!recipients.loading && 'Save the people and companies you pay often.'}
        </Empty>
      )}
      <div className="space-y-3">
        {recipients.items.map(r => {
          const paid = transfers.filter(t => t.status === 'completed' && t.recipient_address === r.address);
          const total = recipients.real ? paid.reduce((sum, t) => sum + toUsdCents(t.amount, t.currency), 0) : r.total_sent;
          return (
            <div key={r.id} className="flex flex-wrap items-center gap-4 rounded-xl border border-gray-200 bg-white p-4">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-blue-50 text-blue-600"><Star size={18} /></div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-gray-900">{r.label}</span><ChainBadge chain={r.chain} />
                </div>
                <div className="mt-0.5 text-xs text-gray-600">{r.full_name}{r.email && ` · ${r.email}`}</div>
                <div className="mt-0.5 truncate font-mono text-xs text-gray-400">{r.address}</div>
              </div>
              <div className="text-right">
                <div className="text-sm font-semibold text-gray-900">≈ {formatUSDC(total)}</div>
                <div className="text-xs text-gray-400">{recipients.real ? paid.length : r.transfer_count} transfers</div>
              </div>
              <div className="flex items-center gap-2">
                <Button small tone="plain" icon={Send} onClick={() => onSend(r)}>Send</Button>
                <button aria-label="Copy address" onClick={() => copy(r.address, 'Address')} className="p-1.5 text-gray-400 hover:text-gray-600"><Copy size={14} /></button>
                <button aria-label={`Remove ${r.label}`} onClick={() => run(() => recipients.remove(r.id), `${r.label} removed`)} className="p-1.5 text-gray-400 hover:text-red-600"><Trash2 size={14} /></button>
              </div>
            </div>
          );
        })}
      </div>
      {adding && <AddRecipient recipients={recipients} onClose={() => setAdding(false)} />}
    </div>
  );
}

function AddRecipient({ recipients, onClose }: { recipients: RecipientList; onClose: () => void }) {
  const [form, setForm] = useState({ label: '', full_name: '', email: '', address: '', chain: 'base' as Chain });
  const { run, busy } = useAction();
  const set = (changes: Partial<typeof form>) => setForm(f => ({ ...f, ...changes }));
  const valid = addressOk(form.address, form.chain);
  const emailOk = !form.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email);
  const save = async () => {
    if (await run(() => recipients.add({
      ...form, email: form.email || null, total_sent: 0, transfer_count: 0, last_sent_at: null,
    }), `${form.full_name} saved`)) onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Add Recipient"
      footer={<>
        <Button tone="plain" onClick={onClose}>Cancel</Button>
        <Button onClick={save} busy={busy} disabled={!form.label.trim() || !form.full_name.trim() || !valid || !emailOk}>Save Recipient</Button>
      </>}
    >
      <div className="space-y-4">
        <Field label="Label"><input className={inputClass} value={form.label} onChange={e => set({ label: e.target.value })} placeholder="e.g. Marketing agency" /></Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Full Name"><input className={inputClass} value={form.full_name} onChange={e => set({ full_name: e.target.value })} /></Field>
          <Field label="Email" error={!emailOk && 'Enter a valid email'}><input className={inputClass} type="email" value={form.email} onChange={e => set({ email: e.target.value })} /></Field>
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-gray-700">Network</p>
          <ChainPicker chains={ALL_CHAINS} value={form.chain} onChange={chain => set({ chain })} />
        </div>
        <Field label="Wallet Address" error={form.address && !valid && `Enter a wallet address for ${networkLabel(form.chain)}`}>
          <input className={`${inputClass} font-mono`} value={form.address} onChange={e => set({ address: e.target.value.trim() })} spellCheck={false} />
        </Field>
      </div>
    </Modal>
  );
}
