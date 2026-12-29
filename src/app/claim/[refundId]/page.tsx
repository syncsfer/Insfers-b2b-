'use client';

import { use, useState } from 'react';
import { Ban, Check, Clock, ExternalLink, Loader2, Wallet, XCircle } from 'lucide-react';
import { useConnect } from 'wagmi';
import { Notice, PublicShell } from '@/components/public-shell';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinBadge } from '@/components/ui/coin-badge';
import { Button, Field, inputClass, useAction } from '@/components/ui/form';
import { api } from '@/lib/api';
import { formatAmount } from '@/lib/currencies';
import { mockRefunds } from '@/lib/mock-data';
import { usePublic } from '@/lib/records';
import { useAccountInfo } from '@/lib/account';
import { explorerTxUrl, networkLabel, payoutFor } from '@/lib/settlement';
import { formatDate, truncateAddress } from '@/lib/utils';
import type { PublicRefund } from '@/lib/server/transfers';
import type { Refund } from '@/types';

const fromSample = (r: Refund): PublicRefund => ({
  id: r.id, amount: r.amount, currency: r.currency, chain: r.chain, reason: r.reason, merchantName: 'Acme Corp',
  expiresAt: r.claim_expires_at, address: r.claimed_by, txHash: r.tx_hash,
  status: r.claim_revoked_at ? 'canceled' : r.claimed_at ? 'sent'
    : new Date(r.claim_expires_at ?? 0) < new Date() ? 'expired' : 'open',
});

export default function ClaimRefundPage({ params }: { params: Promise<{ refundId: string }> }) {
  const { refundId } = use(params);
  const { database } = useAccountInfo();
  const { item, loading, failed, refetch } = usePublic<PublicRefund>(`refunds/${refundId}`, 8_000);
  const sample = !database ? mockRefunds.find(r => r.id === refundId && r.method === 'claimable') : undefined;
  const refund = item ?? (sample ? fromSample(sample) : null);

  if (!refund) {
    if (loading) return <PublicShell><Loader2 className="mx-auto animate-spin text-gray-300" /></PublicShell>;
    return (
      <PublicShell>
        {failed && database
          ? <Notice icon={XCircle} title="Could not load this refund">Check your connection and reload the page.</Notice>
          : <Notice icon={XCircle} title="Claim link not found">Check the link you were sent, or contact the merchant.</Notice>}
      </PublicShell>
    );
  }

  const { merchantName, currency, chain } = refund;
  const amount = `${formatAmount(refund.amount, currency)} ${currency}`;
  return (
    <PublicShell>
      {refund.status === 'canceled' && <Notice icon={Ban} title="This refund was canceled">Contact {merchantName} if you think this is a mistake.</Notice>}
      {refund.status === 'expired' && <Notice icon={Clock} title="This refund link has expired">Contact {merchantName} to ask for a new one.</Notice>}
      {refund.status === 'claimed' && (
        <Notice icon={Check} tone="green" title={`${merchantName} has your address`}>
          They will send {amount} to <span className="font-mono">{truncateAddress(refund.address ?? '')}</span> on {networkLabel(chain)}.
          This page updates when it is on its way. If that is not your address, contact them now.
        </Notice>
      )}
      {refund.status === 'sent' && (
        <Notice icon={Check} tone="green" title="Refund sent">
          {amount} went to <span className="font-mono">{truncateAddress(refund.address ?? '')}</span>.
          {refund.txHash && (
            <a href={explorerTxUrl(chain, refund.txHash)} target="_blank" rel="noopener noreferrer" className="mt-4 flex items-center justify-center gap-1.5 font-medium text-blue-600">
              View on explorer <ExternalLink size={13} />
            </a>
          )}
        </Notice>
      )}
      {refund.status === 'open' && <>
        <div className="mb-6 text-center">
          <h1 className="text-lg font-semibold text-gray-900">Refund from {merchantName}</h1>
          <p className="mt-3 text-3xl font-bold text-gray-900">{formatAmount(refund.amount, currency)}</p>
          <div className="mt-2 flex justify-center gap-2"><CoinBadge currency={currency} showName /><ChainBadge chain={chain} /></div>
          {refund.reason && <p className="mt-3 text-sm text-gray-500">{refund.reason}</p>}
        </div>
        <Claim refund={refund} sample={!!sample} onDone={refetch} />
      </>}
    </PublicShell>
  );
}

function Claim({ refund, sample, onDone }: { refund: PublicRefund; sample: boolean; onDone: () => void }) {
  const { chain, currency } = refund;
  const [address, setAddress] = useState('');
  const { run, busy } = useAction();
  const { connectAsync, connectors } = useConnect();
  const valid = !!payoutFor({ evm: address, solana: address }, chain);

  const submit = () => run(async () => {
    if (sample) throw new Error('This is a sample refund, so there is nothing to claim.');
    await api(`/api/public/refunds/${refund.id}`, 'POST', { address });
    onDone();
  });

  return (
    <div className="space-y-4">
      <Field
        label="Where should we send it?"
        error={address && !valid && `Enter a wallet address for ${networkLabel(chain)}`}
        hint={`It must be able to receive ${currency} on ${networkLabel(chain)}. This can only be set once.`}
      >
        <input className={`${inputClass} font-mono`} value={address} onChange={e => setAddress(e.target.value.trim())} placeholder={chain === 'solana' ? 'Solana address' : '0x…'} spellCheck={false} />
      </Field>
      {chain !== 'solana' && connectors.map(connector => (
        <Button
          key={connector.uid}
          tone="plain"
          icon={Wallet}
          className="w-full"
          onClick={() => run(async () => setAddress((await connectAsync({ connector })).accounts[0]))}
        >
          Use the address from {connector.name === 'Injected' ? 'my browser wallet' : connector.name}
        </Button>
      ))}
      <Button className="w-full" onClick={submit} busy={busy} disabled={!valid}>Send my refund here</Button>
      {refund.expiresAt && <p className="text-center text-xs text-gray-400">This link works until {formatDate(refund.expiresAt)}</p>}
    </div>
  );
}
