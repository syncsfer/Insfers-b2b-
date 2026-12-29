'use client';

import { useState } from 'react';
import { Copy, Pencil, Plus } from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Button, Empty, Field, inputClass, PageHeader, Tabs, useAction, useCopy } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { StatusPill } from '@/components/ui/status-pill';
import { WalletChip } from '@/components/ui/wallet-chip';
import { TransferDialog } from '@/components/transfer-dialog';
import { accountStatus, splitOf, useAccounts, type MarketplaceAccount } from '@/lib/connect';
import { formatAmount, toUsdCents } from '@/lib/currencies';
import { usePayments } from '@/lib/records';
import { isEvmAddress, isSolanaAddress, networkLabel } from '@/lib/settlement';
import { usedOf, useTransfers } from '@/lib/transfers';
import { formatDate, formatUSDC, truncateAddress } from '@/lib/utils';
import type { PaymentIntent, Transfer } from '@/types';

type Tab = 'accounts' | 'splits' | 'payouts';
const percent = (bps: number) => `${bps / 100}%`;

export default function ConnectPage() {
  const accounts = useAccounts();
  const transfers = useTransfers();
  const payments = usePayments();
  const { run } = useAction();
  const copy = useCopy();
  const [tab, setTab] = useState<Tab>('accounts');
  const [editing, setEditing] = useState<MarketplaceAccount | 'new' | null>(null);
  const [signing, setSigning] = useState<Transfer | null>(null);
  const payouts = transfers.items.filter(t => t.kind === 'payout');
  const { real } = accounts;
  const paidTo = (id: string) => payouts.filter(t => t.status === 'completed' && t.details?.accountId === id)
    .reduce((sum, t) => sum + toUsdCents(t.amount, t.currency), 0);

  const columns: Column<MarketplaceAccount>[] = [
    { key: 'name', header: 'Account', width: '200px', render: a => <div><div className="text-sm font-medium text-gray-900">{a.business_name}</div><div className="text-xs text-gray-400">{a.email}</div></div> },
    { key: 'status', header: 'Status', width: '110px', render: a => <StatusPill status={accountStatus(a)} size="sm" /> },
    { key: 'wallets', header: 'Wallets', width: '200px', render: a => (
      <div className="space-y-1">
        {a.evm && <WalletChip address={a.evm} showExplorer={false} />}{a.solana && <WalletChip address={a.solana} chain="solana" showExplorer={false} />}
        {!a.evm && !a.solana && <span className="text-xs text-gray-400">Not given yet</span>}
      </div>
    ) },
    { key: 'share', header: 'Share', width: '80px', align: 'right', render: a => percent(a.share_bps) },
    { key: 'paid', header: 'Paid out', width: '110px', align: 'right', render: a => <span className="font-semibold">≈ {formatUSDC(paidTo(a.id))}</span> },
    { key: 'actions', header: '', width: '240px', align: 'right', render: a => (
      <div className="flex justify-end gap-1.5">
        {real && accountStatus(a) === 'onboarding' && <Button small icon={Copy} onClick={() => copy(`${window.location.origin}/connect/${a.id}`, 'Setup link')}>Setup link</Button>}
        <Button small tone="plain" icon={Pencil} onClick={() => setEditing(a)}>Edit</Button>
        <Button small tone="plain" onClick={() => run(() => accounts.update(a.id, { suspended: !a.suspended }), a.suspended ? 'Account restored' : 'Account suspended')}>
          {a.suspended ? 'Restore' : 'Suspend'}
        </Button>
      </div>
    ) },
  ];

  const payoutColumns: Column<Transfer>[] = [
    { key: 'status', header: 'Status', width: '120px', render: t => <StatusPill status={t.status} size="sm" /> },
    { key: 'to', header: 'To', width: '200px', render: t => <div><div className="text-sm font-medium text-gray-900">{t.recipient_label}</div><div className="font-mono text-xs text-gray-400">{truncateAddress(t.recipient_address)}</div></div> },
    { key: 'amount', header: 'Amount', width: '130px', align: 'right', render: t => <span className="font-semibold">{formatAmount(t.amount, t.currency)} {t.currency}</span> },
    { key: 'chain', header: 'Network', width: '100px', render: t => <ChainBadge chain={t.chain} /> },
    { key: 'created', header: 'Created', width: '140px', render: t => <span className="text-xs text-gray-500">{formatDate(t.created_at)}</span> },
    { key: 'actions', header: '', width: '160px', align: 'right', render: t => (
      <div className="flex justify-end gap-1.5">
        {t.status === 'draft' && <Button small tone="plain" onClick={() => run(() => transfers.cancel(t.id), 'Payout canceled')}>Cancel</Button>}
        {(t.status === 'draft' || t.status === 'confirming') && <Button small onClick={() => setSigning(t)}>{t.status === 'draft' ? 'Sign' : 'View'}</Button>}
      </div>
    ) },
  ];

  return (
    <div>
      <PageHeader title="Connect (Marketplace)" description="Share your payments with the sellers on your platform">
        <Button icon={Plus} onClick={() => setEditing('new')}>Add account</Button>
      </PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'accounts', label: 'Accounts', count: accounts.items.length },
        { value: 'splits', label: 'Split a payment' },
        { value: 'payouts', label: 'Payouts', count: payouts.length },
      ]} />
      {tab === 'accounts' && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <DataTable columns={columns} data={accounts.items} keyExtractor={a => a.id} emptyMessage={accounts.error ?? (accounts.loading ? 'Loading…' : 'No accounts yet')} />
        </div>
      )}
      {tab === 'splits' && (
        <SplitPayment
          accounts={accounts.items}
          payments={payments.items.filter(p => p.status === 'succeeded')}
          transfers={transfers.items}
          onCreate={async (payment, parts) => {
            for (const p of parts) await transfers.create({ kind: 'payout', paymentId: payment.id, accountId: p.account.id, amount: p.amount });
            setTab('payouts');
          }}
        />
      )}
      {tab === 'payouts' && (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <DataTable columns={payoutColumns} data={payouts} keyExtractor={t => t.id} emptyMessage="No payouts yet. Split a payment to create them." />
        </div>
      )}
      {editing && <AccountForm account={editing === 'new' ? null : editing} accounts={accounts} onClose={() => setEditing(null)} />}
      {signing && <TransferDialog transfer={signing} title={`Pay ${signing.recipient_label}`} onClose={() => setSigning(null)} />}
    </div>
  );
}

function SplitPayment({ accounts, payments, transfers, onCreate }: {
  accounts: MarketplaceAccount[]; payments: PaymentIntent[]; transfers: Transfer[];
  onCreate: (payment: PaymentIntent, parts: ReturnType<typeof splitOf>['parts']) => Promise<void>;
}) {
  const [id, setId] = useState('');
  const { run, busy } = useAction();
  const unsplit = payments.filter(p => usedOf(p.id, 'payout', transfers) === 0);
  const payment = unsplit.find(p => p.id === id);
  const sharing = accounts.some(a => !a.suspended && a.share_bps > 0);
  if (!sharing) return <Empty title="No shares set">Edit an account and give it a share of each payment first.</Empty>;
  const { parts, kept } = payment ? splitOf(payment.amount, payment.chain, accounts) : { parts: [], kept: 0 };
  const ready = parts.filter(p => p.wallet && p.amount > 0);
  const money = (minor: number) => `${formatAmount(minor, payment!.currency)} ${payment!.currency}`;
  return (
    <div className="max-w-2xl space-y-5 rounded-xl border border-gray-200 bg-white p-6">
      <Field label="Payment to split" hint="Payments you have already split are not listed">
        <select className={inputClass} value={id} onChange={e => setId(e.target.value)}>
          <option value="">Choose a payment</option>
          {unsplit.map(p => <option key={p.id} value={p.id}>{formatAmount(p.amount, p.currency)} {p.currency}, {formatDate(p.created_at)}</option>)}
        </select>
      </Field>
      {payment && <>
        <ul className="divide-y divide-gray-100 rounded-lg bg-gray-50 px-4 text-sm">
          {parts.map(p => (
            <li key={p.account.id} className="flex justify-between py-2.5">
              <span className="text-gray-700">{p.account.business_name} ({percent(p.account.share_bps)}){!p.wallet && <span className="ml-2 text-xs text-amber-600">No wallet for {networkLabel(payment.chain)}</span>}</span>
              <span className="font-medium">{money(p.amount)}</span>
            </li>
          ))}
          <li className="flex justify-between py-2.5 font-semibold"><span>You keep</span><span>{money(kept)}</span></li>
        </ul>
        <p className="text-xs text-gray-500">The payment is already in your wallet. This prepares one transfer per account for you to sign.</p>
        <Button busy={busy} disabled={!ready.length} onClick={() => run(() => onCreate(payment, ready), 'Payouts ready to sign')}>Prepare {ready.length} payout{ready.length === 1 ? '' : 's'}</Button>
      </>}
    </div>
  );
}

function AccountForm({ account, accounts, onClose }: { account: MarketplaceAccount | null; accounts: ReturnType<typeof useAccounts>; onClose: () => void }) {
  const [form, setForm] = useState({
    business_name: account?.business_name ?? '', email: account?.email ?? '', evm: account?.evm ?? '', solana: account?.solana ?? '',
    share: String((account?.share_bps ?? 0) / 100),
  });
  const { run, busy } = useAction();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [key]: e.target.value }));
  const bps = Math.round(Number(form.share) * 100);
  const others = accounts.items.filter(a => a.id !== account?.id && !a.suspended).reduce((sum, a) => sum + a.share_bps, 0);
  const shareOk = bps >= 0 && bps + others <= 10_000;
  const evmOk = !form.evm || isEvmAddress(form.evm.trim());
  const solanaOk = !form.solana || isSolanaAddress(form.solana.trim());
  const save = async () => {
    const data = { business_name: form.business_name.trim(), email: form.email.trim() || null, evm: form.evm.trim(), solana: form.solana.trim(), share_bps: bps, suspended: account?.suspended ?? false };
    if (await run(() => (account ? accounts.update(account.id, data) : accounts.add(data)), 'Account saved')) onClose();
  };
  return (
    <Modal open onClose={onClose} title={account ? `Edit ${account.business_name}` : 'Add account'} footer={<>
      <Button tone="plain" onClick={onClose}>Cancel</Button>
      <Button busy={busy} onClick={save} disabled={!form.business_name.trim() || !shareOk || !evmOk || !solanaOk}>Save account</Button>
    </>}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Business name"><input className={inputClass} value={form.business_name} onChange={set('business_name')} /></Field>
          <Field label="Email (optional)"><input className={inputClass} type="email" value={form.email} onChange={set('email')} /></Field>
        </div>
        <Field label="Share of each split payment (%)" hint={`${percent(10_000 - others)} is not promised to other accounts`} error={!shareOk && `Shares cannot add up to more than 100%. ${percent(10_000 - others)} is left.`}>
          <input className={inputClass} type="number" min="0" max="100" value={form.share} onChange={set('share')} />
        </Field>
        <p className="text-xs text-gray-500">Leave both wallets empty to send the seller a setup link where they enter their own.</p>
        <Field label="Ethereum-style wallet (0x…)" error={!evmOk && 'Enter a valid 0x wallet address'}><input className={`${inputClass} font-mono`} value={form.evm} onChange={set('evm')} spellCheck={false} /></Field>
        <Field label="Solana wallet" error={!solanaOk && 'Enter a valid Solana wallet address'}><input className={`${inputClass} font-mono`} value={form.solana} onChange={set('solana')} spellCheck={false} /></Field>
      </div>
    </Modal>
  );
}
