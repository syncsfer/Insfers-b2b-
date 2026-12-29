'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Ban, Copy, ExternalLink, Mail, Plus, Search, Send } from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinBadge, Money } from '@/components/ui/coin-badge';
import { DataTable, type Column } from '@/components/ui/data-table';
import { EmailPreviewModal } from '@/components/ui/email-preview-modal';
import {
  Button, Empty, Field, inputClass, PageHeader, parseMinor, Tabs, useAction, useCopy,
} from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { getStatusSummary } from '@/components/ui/status-explainer';
import { StatusPill } from '@/components/ui/status-pill';
import { TransferDialog } from '@/components/transfer-dialog';
import { useMail, useSettings } from '@/lib/account';
import { formatAmount, getCoin } from '@/lib/currencies';
import { renderClaimLinkEmail } from '@/lib/email';
import { usePayments } from '@/lib/records';
import { explorerTxUrl, networkLabel } from '@/lib/settlement';
import { usedOf, useRefunds } from '@/lib/transfers';
import { cn, formatDate, formatRelativeTime, truncateAddress } from '@/lib/utils';
import type { PaymentIntent, Refund } from '@/types';

type Tab = 'all' | 'created' | 'awaiting_claim' | 'processing' | 'completed' | 'expired';
const TABS: { value: Tab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'created', label: 'To sign' },
  { value: 'awaiting_claim', label: 'Awaiting claim' },
  { value: 'processing', label: 'Processing' },
  { value: 'completed', label: 'Completed' },
  { value: 'expired', label: 'Closed' },
];

export default function RefundsPage() {
  return <Suspense><Refunds /></Suspense>;
}

function Refunds() {
  const refunds = useRefunds();
  const { items, transfers, loading, error, create, cancel } = refunds;
  const payments = usePayments();
  const router = useRouter();
  const requested = useSearchParams().get('payment');
  const [tab, setTab] = useState<Tab>('all');
  const [search, setSearch] = useState('');
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [signingId, setSigningId] = useState<string | null>(null);

  const open = items.find(r => r.id === openId);
  const signing = transfers.find(t => t.id === signingId);
  const q = search.trim().toLowerCase();
  const shown = items.filter(r => (tab === 'all' || r.status === tab)
    && (!q || [r.id, r.payment_intent_id, r.recipient_email ?? ''].some(v => v.toLowerCase().includes(q))));

  const columns: Column<Refund>[] = [
    {
      key: 'status', header: 'Status', width: '170px',
      render: r => (
        <div>
          <StatusPill status={r.claim_revoked_at ? 'canceled' : r.status} size="sm" />
          <div className="mt-0.5 text-[10px] leading-tight text-gray-400">
            {r.claim_revoked_at ? 'You canceled this refund' : getStatusSummary('refund', r.status)}
          </div>
        </div>
      ),
    },
    { key: 'amount', header: 'Amount', width: '110px', align: 'right', render: r => <span className="font-semibold"><Money minor={r.amount} currency={r.currency} showTicker={false} /></span> },
    { key: 'coin', header: 'Currency', width: '90px', render: r => <CoinBadge currency={r.currency} size="sm" /> },
    { key: 'chain', header: 'Network', width: '100px', render: r => <ChainBadge chain={r.chain} /> },
    { key: 'payment', header: 'Payment', width: '130px', render: r => <Link href={`/dashboard/payments/${r.payment_intent_id}`} onClick={e => e.stopPropagation()} className="font-mono text-sm text-blue-600">{truncateAddress(r.payment_intent_id)}</Link> },
    { key: 'method', header: 'Method', width: '100px', render: r => <span className="text-sm text-gray-600">{r.method === 'claimable' ? 'Claim link' : 'Direct'}</span> },
    { key: 'created', header: 'Created', width: '110px', render: r => <span className="text-xs text-gray-500">{formatRelativeTime(r.created_at)}</span> },
    {
      key: 'action', header: '', width: '110px', align: 'right',
      render: r => r.status === 'created' && refunds.real
        ? <Button small icon={Send} onClick={e => { e.stopPropagation(); setSigningId(r.id); }}>Sign</Button>
        : <Button small tone="plain">Manage</Button>,
    },
  ];

  const closeForm = () => { setAdding(false); if (requested) router.replace('/dashboard/refunds'); };

  return (
    <div>
      <PageHeader title="Refunds" description="Send money back to customers, from your own wallet">
        <Button icon={Plus} onClick={() => setAdding(true)}>Issue refund</Button>
      </PageHeader>
      <Tabs value={tab} onChange={setTab} tabs={TABS.map(t => ({ ...t, count: items.filter(r => t.value === 'all' || r.status === t.value).length }))} />
      <div className="relative mb-4 max-w-md">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input className={cn(inputClass, 'pl-9')} placeholder="Search by refund, payment or customer email" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <DataTable
          columns={columns}
          data={shown}
          keyExtractor={r => r.id}
          onRowClick={r => setOpenId(r.id)}
          emptyMessage={error ?? (loading ? 'Loading…' : 'No refunds here')}
        />
      </div>

      {(adding || (requested && !payments.loading)) && (
        <RefundForm
          payments={payments.items.filter(p => p.status === 'succeeded')}
          left={p => p.amount - usedOf(p.id, 'refund', transfers)}
          initial={requested}
          onClose={closeForm}
          onCreate={async request => {
            const refund = await create(request);
            closeForm();
            if (request.method === 'direct') setSigningId(refund.id); else setOpenId(refund.id);
          }}
        />
      )}
      {open && !signing && (
        <RefundDetail
          refund={open}
          real={refunds.real}
          onClose={() => setOpenId(null)}
          onSign={() => setSigningId(open.id)}
          onCancel={() => cancel(open.id)}
        />
      )}
      {signing && (
        <TransferDialog
          transfer={signing}
          title={`Refund ${formatAmount(signing.amount, signing.currency)} ${signing.currency}`}
          onClose={() => { setSigningId(null); setOpenId(null); }}
        />
      )}
    </div>
  );
}

function RefundForm({ payments, left, initial, onClose, onCreate }: {
  payments: PaymentIntent[];
  left: (p: PaymentIntent) => number;
  initial: string | null;
  onClose: () => void;
  onCreate: (r: { kind: 'refund'; paymentId: string; amount: number; memo: string; method: 'direct' | 'claimable'; email: string | null }) => Promise<void>;
}) {
  const [paymentId, setPaymentId] = useState(payments.some(p => p.id === initial) ? initial! : '');
  const [method, setMethod] = useState<'direct' | 'claimable'>('claimable');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('Customer requested');
  const { run, busy } = useAction();
  const payment = payments.find(p => p.id === paymentId);
  const coin = getCoin(payment?.currency);
  const available = payment ? left(payment) : 0;
  const minor = amount ? parseMinor(amount, coin.minorUnits) : available;

  return (
    <Modal
      open
      onClose={onClose}
      title="Issue refund"
      size="lg"
      footer={<>
        <Button tone="plain" onClick={onClose}>Cancel</Button>
        <Button
          busy={busy}
          disabled={!payment || !(minor > 0) || minor > available}
          onClick={() => run(() => onCreate({
            kind: 'refund', paymentId, amount: minor, memo: reason, method, email: payment?.customer_email ?? null,
          }))}
        >
          {method === 'direct' ? 'Continue to sign' : 'Create claim link'}
        </Button>
      </>}
    >
      {payments.length === 0 ? <Empty title="No payments to refund yet">Refunds start from a payment you have received.</Empty> : (
        <div className="space-y-5">
          <Field label="Payment">
            <select className={inputClass} value={paymentId} onChange={e => { setPaymentId(e.target.value); setAmount(''); }}>
              <option value="">Choose a payment</option>
              {payments.map(p => (
                <option key={p.id} value={p.id} disabled={left(p) <= 0}>
                  {formatAmount(p.amount, p.currency)} {p.currency} from {p.customer_email ?? truncateAddress(p.from_address)}, {formatDate(p.created_at)}{left(p) <= 0 ? ' (refunded)' : ''}
                </option>
              ))}
            </select>
          </Field>
          {payment && <>
            <div className="space-y-2">
              {([
                ['claimable', 'Claim link (recommended)', 'The customer opens a private link and says which address to send it to. Safe when they paid from an exchange.'],
                ['direct', 'Back to the wallet that paid', `Goes to ${truncateAddress(payment.from_address)}. Do not use this if they paid from an exchange: the money could be lost.`],
              ] as const).map(([value, title, text]) => (
                <label key={value} className={cn('flex cursor-pointer gap-3 rounded-lg border p-4', method === value ? 'border-blue-500 bg-blue-50' : 'border-gray-200')}>
                  <input type="radio" name="method" checked={method === value} onChange={() => setMethod(value)} className="mt-1" />
                  <span><span className="block text-sm font-semibold text-gray-900">{title}</span><span className="text-xs text-gray-500">{text}</span></span>
                </label>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={`Amount (${payment.currency})`}
                hint={`Up to ${formatAmount(available, payment.currency)}, on ${networkLabel(payment.chain)}`}
                error={amount !== '' && !(minor > 0 && minor <= available) && `Enter up to ${formatAmount(available, payment.currency)}`}
              >
                <input className={inputClass} type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} placeholder={(available / coin.minorUnits).toFixed(coin.precision)} />
              </Field>
              <Field label="Reason">
                <select className={inputClass} value={reason} onChange={e => setReason(e.target.value)}>
                  {['Customer requested', 'Duplicate charge', 'Service not rendered', 'Other'].map(r => <option key={r}>{r}</option>)}
                </select>
              </Field>
            </div>
            <p className="text-xs text-gray-500">The money leaves your wallet only when you sign. Until then you can cancel.</p>
          </>}
        </div>
      )}
    </Modal>
  );
}

function RefundDetail({ refund: r, real, onClose, onSign, onCancel }: {
  refund: Refund; real: boolean; onClose: () => void; onSign: () => void; onCancel: () => Promise<void>;
}) {
  const [preview, setPreview] = useState(false);
  const { run, busy } = useAction();
  const copy = useCopy();
  const { brand } = useSettings();
  const { merchantName } = brand;
  const autoMail = useMail();
  const url = r.claim_link ? `${window.location.origin}${r.claim_link}` : null;
  const amount = `${formatAmount(r.amount, r.currency)} ${r.currency}`;
  const mail = `mailto:${encodeURIComponent(r.recipient_email ?? '')}?subject=${encodeURIComponent(`Your ${amount} refund from ${merchantName}`)}&body=${encodeURIComponent(
    `Hello,\n\nYour refund of ${amount} is ready. Open this link to say where we should send it:\n\n${url}\n\nThe link works until ${r.claim_expires_at ? formatDate(r.claim_expires_at) : 'you use it'}. Please keep it private.\n\n${merchantName}`)}`;

  const steps = [
    { text: 'Refund created', at: r.created_at },
    r.claimed_at && { text: `Customer chose ${truncateAddress(r.claimed_by ?? '')}`, at: r.claimed_at },
    r.status === 'expired' && !r.claim_revoked_at && r.claim_expires_at && { text: 'Link expired. Nothing left your wallet.', at: r.claim_expires_at },
    r.completed_at && { text: 'Sent and confirmed on-chain', at: r.completed_at },
  ].filter(s => !!s);

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title="Refund"
        size="lg"
        footer={<>
          {real && (r.status === 'created' || r.status === 'awaiting_claim') && (
            <Button tone="danger" icon={Ban} busy={busy} onClick={async () => { if (await run(onCancel, 'Refund canceled')) onClose(); }}>Cancel refund</Button>
          )}
          {real && r.status === 'created' && <Button icon={Send} onClick={onSign}>Sign and send</Button>}
          {real && r.status === 'processing' && <Button onClick={onSign}>View progress</Button>}
          {r.tx_hash && (
            <a href={explorerTxUrl(r.chain, r.tx_hash)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-blue-600">
              View on explorer <ExternalLink size={13} />
            </a>
          )}
        </>}
      >
        <div className="space-y-5">
          <div className="flex items-start justify-between rounded-xl bg-gray-50 p-4">
            <div>
              <div className="text-2xl font-bold text-gray-900">{formatAmount(r.amount, r.currency)}</div>
              <div className="mt-1.5 flex gap-2"><CoinBadge currency={r.currency} size="sm" /><ChainBadge chain={r.chain} /></div>
              {r.reason && <p className="mt-2 text-sm text-gray-500">{r.reason}</p>}
            </div>
            <StatusPill status={r.claim_revoked_at ? 'canceled' : r.status} />
          </div>
          {url && r.status === 'awaiting_claim' && (
            <div>
              <p className="mb-1.5 text-sm font-medium text-gray-700">Claim link</p>
              <div className="truncate rounded-lg border border-gray-200 bg-gray-50 p-2.5 font-mono text-xs text-gray-700">{url}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button small icon={Copy} onClick={() => copy(url, 'Claim link')}>Copy link</Button>
                <a href={mail} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"><Mail size={12} /> Write email</a>
                <Button small tone="plain" onClick={() => setPreview(true)}>{autoMail.on ? 'Send by email' : 'Preview email design'}</Button>
              </div>
              <p className="mt-2 text-[11px] text-gray-400">
                Only share it with {r.recipient_email ?? 'the customer'}. Whoever opens it first chooses the address, so check with the customer before you sign.
              </p>
            </div>
          )}
          {r.claimed_by && (
            <div className="rounded-xl border border-green-200 bg-green-50 px-4 py-3 text-[13px] text-green-900">
              {r.status === 'completed' ? 'Sent to' : 'The customer asked for it at'}
              <p className="mt-0.5 break-all font-mono text-xs">{r.claimed_by}</p>
            </div>
          )}
          <ol className="space-y-2">
            {steps.map(s => (
              <li key={s.text} className="flex justify-between text-[13px]"><span className="text-gray-900">{s.text}</span><span className="text-gray-400">{formatDate(s.at)}</span></li>
            ))}
          </ol>
        </div>
      </Modal>
      <EmailPreviewModal
        open={preview}
        onClose={() => setPreview(false)}
        title="Claim link email"
        send={real && r.recipient_email ? { kind: 'refund', id: r.id, to: r.recipient_email } : undefined}
        email={preview ? renderClaimLinkEmail(r, 'ready', window.location.origin, brand) : null}
      />
    </>
  );
}
