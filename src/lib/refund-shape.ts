import type { Refund, Transfer } from '@/types';

export function toRefund(t: Transfer): Refund {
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
