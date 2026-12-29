'use client';

import { useCallback, useMemo } from 'react';
import { api, ApiError } from '@/lib/api';
import { mockRefunds, mockTransfers } from '@/lib/mock-data';
import { useList, useRefresh } from '@/lib/records';
import { newId, useCollection } from '@/lib/use-collection';
import type { PaymentAttempt } from '@/lib/payment-attempt';
import type { Chain, Currency, Refund, Transfer } from '@/types';

export type TransferRequest = { amount: number; label?: string | null; memo?: string | null } & (
  | { kind: 'send'; to: string; chain: Chain; currency: Currency }
  | { kind: 'refund'; paymentId: string; method: 'direct' | 'claimable'; email?: string | null }
  | { kind: 'payout'; paymentId: string; accountId: string }
);

/** Money going out. Creating one only saves it: `TransferDialog` is where it is signed. */
export function useTransfers() {
  const local = useCollection<Transfer>('transfers', mockTransfers);
  const list = useList<Transfer>('transfers', local.items);
  const refresh = useRefresh();
  const { real } = list;
  const { add, update } = local;

  const create = async (t: TransferRequest): Promise<Transfer> => {
    if (real) {
      const { transfer } = await api<{ transfer: Transfer }>('/api/data/transfers', 'POST', t);
      await refresh();
      return transfer;
    }
    if (t.kind !== 'send') throw new Error('Connect a database to do this with real payments.');
    const transfer: Transfer = {
      id: newId('tr'), kind: 'send', recipient_address: t.to, recipient_label: t.label ?? null, amount: t.amount,
      fee: 0, net_amount: t.amount, chain: t.chain, currency: t.currency, status: 'draft', tx_hash: null,
      memo: t.memo ?? null, created_at: new Date().toISOString(), confirmed_at: null,
    };
    add(transfer);
    return transfer;
  };

  /** Passes on what the wallet did. The server checks the chain before believing it. */
  const report = useCallback(async (id: string, attempt: PaymentAttempt) => {
    if (!real) {
      update(id, {
        tx_hash: attempt.hash, status: attempt.settled ? 'completed' : 'confirming',
        confirmed_at: attempt.settled ? new Date().toISOString() : null,
      });
      return;
    }
    for (const wait of [0, 2_000, 5_000, 15_000]) {
      await new Promise(r => setTimeout(r, wait));
      try {
        const { status } = await api<{ status: string }>(
          `/api/data/transfers/${id}`, 'POST', { chain: attempt.chain, hash: attempt.hash });
        await refresh();
        // The list keeps checking an unconfirmed one, so once it is noted this is done.
        if (status === 'completed' || !attempt.settled) return;
      } catch (error) {
        if (error instanceof ApiError && error.status < 500) return;
      }
    }
  }, [real, update, refresh]);

  const cancel = async (id: string) => {
    if (!real) return update(id, { status: 'canceled' });
    await api(`/api/data/transfers/${id}`, 'DELETE');
    await refresh();
  };

  return { ...list, create, report, cancel };
}

function toRefund(t: Transfer): Refund {
  const claimable = t.details?.method === 'claimable';
  const expiresAt = t.details?.claimExpiresAt ?? null;
  const lapsed = !!expiresAt && new Date(expiresAt) < new Date();
  return {
    id: t.id, payment_intent_id: t.ref ?? '', amount: t.amount, currency: t.currency, chain: t.chain,
    method: claimable ? 'claimable' : 'direct', reason: t.details?.reason ?? '', tx_hash: t.tx_hash,
    status: t.status === 'completed' ? 'completed' : t.status === 'confirming' ? 'processing'
      : t.status === 'canceled' ? 'expired'
      : t.recipient_address ? 'created' : lapsed ? 'expired' : 'awaiting_claim',
    created_at: t.created_at, completed_at: t.confirmed_at, claim_link: claimable ? `/claim/${t.id}` : null,
    claim_expires_at: expiresAt, claimed_by: claimable ? t.recipient_address || null : null,
    claimed_at: t.details?.claimedAt ?? null, recipient_email: t.details?.email ?? null,
    claim_notified_at: null, claim_reminders_sent: 0,
    claim_revoked_at: t.status === 'canceled' ? t.created_at : null,
  };
}

export function useRefunds() {
  const transfers = useTransfers();
  const { items, real } = transfers;
  const refunds = useMemo(
    () => (real ? items.filter(t => t.kind === 'refund').map(toRefund) : mockRefunds), [items, real]);
  return { ...transfers, transfers: items, items: refunds };
}

/** How much of a payment has been used up by refunds or payouts that still stand. */
export const usedOf = (paymentId: string, kind: 'refund' | 'payout', transfers: Transfer[]) =>
  transfers.filter(t => t.ref === paymentId && t.kind === kind && t.status !== 'canceled'
    && !(t.status === 'draft' && !t.recipient_address && new Date(t.details?.claimExpiresAt ?? 0) < new Date()))
    .reduce((sum, t) => sum + t.amount, 0);
