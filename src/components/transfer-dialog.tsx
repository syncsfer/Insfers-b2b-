'use client';

import { useCallback, useState } from 'react';
import { Modal } from '@/components/ui/modal';
import { LiveSettlement } from '@/app/checkout/[sessionId]/live-settlement';
import { useSettlement } from '@/hooks/use-settlement';
import { useSolanaSettlement } from '@/hooks/use-solana-settlement';
import { loadAttempt, saveAttempt, type PaymentAttempt } from '@/lib/payment-attempt';
import { payoutFor, toTokenUnits, type EvmChain } from '@/lib/settlement';
import { useTransfers } from '@/lib/transfers';
import { truncateAddress } from '@/lib/utils';
import type { Settlement } from '@/lib/settlement-types';
import type { Transfer } from '@/types';

/**
 * Signs a saved transfer with the merchant's own wallet.
 *
 * It uses the same checked path as checkout, pointed the other way, so a
 * reload picks the transaction back up instead of offering to send it twice.
 */
export function TransferDialog({ transfer, title, onClose }: { transfer: Transfer; title: string; onClose: () => void }) {
  const { report } = useTransfers();
  const { id, chain, currency, amount, tx_hash: hash, status } = transfer;
  const [resume] = useState<PaymentAttempt | null>(() => {
    if (status === 'completed') return { chain, hash: hash!, settled: true };
    const saved = loadAttempt(id);
    if (saved) return saved;
    // Signed in another browser: the record knows which transaction to follow.
    return status === 'confirming' && hash
      ? { chain, hash, settled: false, units: toTokenUnits(amount, currency, 6).toString() } : null;
  });
  const onAttempt = useCallback((attempt: PaymentAttempt | null) => {
    saveAttempt(id, attempt);
    if (attempt) void report(id, attempt);
  }, [id, report]);

  const Flow = chain === 'solana' ? SolanaTransfer : EvmTransfer;
  return (
    <Modal open onClose={onClose} title={title}>
      {payoutFor({ evm: transfer.recipient_address, solana: transfer.recipient_address }, chain)
        ? <Flow transfer={transfer} resume={resume} onAttempt={onAttempt} />
        : <p className="py-6 text-center text-sm text-gray-500">This transfer has no valid wallet address to go to.</p>}
    </Modal>
  );
}

interface FlowProps {
  transfer: Transfer;
  resume: PaymentAttempt | null;
  onAttempt: (attempt: PaymentAttempt | null) => void;
}

function EvmTransfer({ transfer: t, resume, onAttempt }: FlowProps) {
  const settlement = useSettlement({
    amountMinor: t.amount, currency: t.currency, chain: t.chain as EvmChain,
    payout: { evm: t.recipient_address, solana: '' }, entityId: t.id, resume, onAttempt,
  });
  return <View transfer={t} settlement={settlement} />;
}

function SolanaTransfer({ transfer: t, resume, onAttempt }: FlowProps) {
  const settlement = useSolanaSettlement({
    enabled: true, amountMinor: t.amount, currency: t.currency,
    payout: { evm: '', solana: t.recipient_address }, entityId: t.id, resume, onAttempt,
  });
  return <View transfer={t} settlement={settlement} />;
}

function View({ transfer: t, settlement }: { transfer: Transfer; settlement: Settlement }) {
  const busy = ['signing', 'confirming', 'settled'].includes(settlement.phase) || settlement.uncertain;
  return (
    <div>
      <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2.5">
        <p className="text-xs font-medium text-blue-900">Going to {t.recipient_label}</p>
        <p className="mt-0.5 break-all font-mono text-[11px] text-blue-800">{t.recipient_address}</p>
      </div>
      <LiveSettlement
        sending
        settlement={settlement}
        amountMinor={t.amount}
        currency={t.currency}
        chain={t.chain}
        merchantName={t.recipient_label || truncateAddress(t.recipient_address)}
      />
      {settlement.address && !busy && (
        <div className="mt-4 flex items-center justify-between border-t border-gray-100 pt-3">
          <span className="font-mono text-xs text-gray-400">From {truncateAddress(settlement.address)}</span>
          <button onClick={settlement.disconnect} className="text-xs text-gray-400 hover:text-gray-600">Disconnect</button>
        </div>
      )}
    </div>
  );
}
