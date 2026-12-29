'use client';

import { useCallback, useSyncExternalStore } from 'react';
import type { PayoutAddresses } from '@/types';

/**
 * The wallets a merchant is paid into.
 *
 * Seeded from onboarding only when they connected their *own* wallet. The
 * "managed" wallet onboarding creates is a random placeholder with no private
 * key behind it, so anything sent there would be lost.
 */
const KEY = 'cp.payout-addresses';
const EMPTY: PayoutAddresses = { evm: '', solana: '' };

let value: PayoutAddresses = EMPTY;
let hydrated = false;
const listeners = new Set<() => void>();

function read(): PayoutAddresses {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw) return { ...EMPTY, ...(JSON.parse(raw) as Partial<PayoutAddresses>) };
    const onboarding = JSON.parse(window.localStorage.getItem('cp.onboarding') ?? '{}');
    if (onboarding.walletMode === 'external' && onboarding.walletAddress) {
      return { ...EMPTY, evm: onboarding.walletAddress };
    }
  } catch { /* unreadable storage means nothing is configured */ }
  return EMPTY;
}

/**
 * Forgets wallets saved in this browser by a different account.
 * What was entered before anyone signed in is kept for the first to do so.
 * Settlement wallets saved to the account win, so every browser pays into the same place.
 */
export function adoptAccount(id: string, saved: PayoutAddresses | null) {
  try {
    const owner = window.localStorage.getItem('cp.account');
    if (owner !== id) {
      if (owner) {
        window.localStorage.removeItem(KEY);
        window.localStorage.removeItem('cp.onboarding');
      }
      window.localStorage.setItem('cp.account', id);
    }
    if (saved) window.localStorage.setItem(KEY, JSON.stringify(saved));
    hydrated = false;
  } catch { /* storage unavailable: nothing was saved to forget */ }
}

export function usePayoutAddresses() {
  const subscribe = useCallback((l: () => void) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  const getSnapshot = useCallback(() => {
    if (!hydrated) { value = read(); hydrated = true; }
    return value;
  }, []);
  const payout = useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);

  const setPayout = useCallback((changes: Partial<PayoutAddresses>) => {
    value = { ...value, ...changes };
    try { window.localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* memory only */ }
    listeners.forEach(l => l());
  }, []);

  return { payout, setPayout };
}
