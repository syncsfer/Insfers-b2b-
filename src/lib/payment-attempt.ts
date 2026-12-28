import type { Chain } from '@/types';

/**
 * A payment that has been broadcast for a checkout session.
 *
 * Kept in the browser so a reload, or Back and return, resumes watching the
 * same transaction instead of offering a fresh Pay button beside it.
 */
export interface PaymentAttempt {
  chain: Chain;
  hash: string;
  settled: boolean;
  /** EVM: exact base units expected, to match against the receipt. */
  units?: string;
  /** Solana: block height after which the transaction can no longer land. */
  lastValidBlockHeight?: number;
}

const key = (sessionId: string) => `cp.attempt.${sessionId}`;

export function loadAttempt(sessionId: string): PaymentAttempt | null {
  try {
    const a = JSON.parse(window.localStorage.getItem(key(sessionId)) ?? 'null');
    return a && typeof a.hash === 'string' && typeof a.chain === 'string' ? a : null;
  } catch {
    return null;
  }
}

export function saveAttempt(sessionId: string, attempt: PaymentAttempt | null) {
  try {
    if (attempt) window.localStorage.setItem(key(sessionId), JSON.stringify(attempt));
    else window.localStorage.removeItem(key(sessionId));
  } catch { /* storage unavailable: this tab still tracks it in memory */ }
}
