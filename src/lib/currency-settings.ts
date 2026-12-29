'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { DEFAULT_CURRENCY_SETTINGS, networksFor, normalise, type CurrencySettings } from './currency-rules';
import type { Currency } from '@/types';

export * from './currency-rules';

/**
 * Which stablecoins this merchant accepts.
 *
 * This governs what a customer can pay in — payment links, invoices, catalog
 * prices, checkout. It deliberately does NOT govern treasury: a merchant who
 * stops accepting EURC still holds whatever EURC they already took, and must
 * be able to send, bridge, and withdraw it. Filtering the wallet by this
 * setting would hide real money.
 *
 * It also never applies retroactively. An invoice raised in EURC stays a EURC
 * invoice and renders as one forever; disabling a currency only removes it
 * from the choices offered when creating something new.
 */

const KEY = 'cp.currency-settings';
const SOLANA_ADDED = 'cp.currency-settings.solana-added';

let value: CurrencySettings = DEFAULT_CURRENCY_SETTINGS;
let hydrated = false;
const listeners = new Set<() => void>();
/** Saves to the signed-in account. Absent when there is none. */
let saveToAccount: ((next: CurrencySettings) => void) | null = null;

/** Starts from what the account has saved, and keeps it up to date from here. */
export function adoptCurrencies(saved: CurrencySettings | null, save: ((next: CurrencySettings) => void) | null) {
  value = saved ? normalise(saved) : read();
  hydrated = true;
  saveToAccount = save;
  try {
    // Chosen in this browser before the account could keep it.
    if (!saved && save && window.localStorage.getItem(KEY)) save(value);
    if (saved) window.localStorage.setItem(KEY, JSON.stringify(value));
  } catch { /* storage unavailable: the account still has it */ }
}

function read(): CurrencySettings {
  if (typeof window === 'undefined') return DEFAULT_CURRENCY_SETTINGS;
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return DEFAULT_CURRENCY_SETTINGS;
    const stored = JSON.parse(raw) as Partial<CurrencySettings>;
    // Solana was added after settings could already be saved. Offer it once to
    // existing merchants; if they then switch it off, that choice sticks.
    if (!window.localStorage.getItem(SOLANA_ADDED)) {
      stored.networks = [...(stored.networks ?? []), 'solana'];
      window.localStorage.setItem(SOLANA_ADDED, '1');
    }
    const settings = normalise(stored);

    // Heal a stored record that violates the invariants — an older shape, or a
    // hand-edited value. Writing straight to storage rather than through
    // `write` keeps this free of side effects during render.
    const healed = JSON.stringify(settings);
    if (healed !== raw) window.localStorage.setItem(KEY, healed);

    return settings;
  } catch {
    // Unparseable. Drop it rather than leaving a record that can never be
    // read and would shadow every future default.
    try { window.localStorage.removeItem(KEY); } catch { /* non-fatal */ }
    return DEFAULT_CURRENCY_SETTINGS;
  }
}

function write(next: CurrencySettings) {
  value = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(next));
      window.localStorage.setItem(SOLANA_ADDED, '1');
    } catch { /* non-fatal */ }
  }
  listeners.forEach(l => l());
  saveToAccount?.(next);
}

/** Read-and-write access to the merchant's accepted currencies. */
export function useCurrencySettings() {
  const subscribe = useCallback((l: () => void) => {
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);

  const getSnapshot = useCallback(() => {
    if (!hydrated) {
      value = read();
      hydrated = true;
    }
    return value;
  }, []);

  // The server cannot see localStorage, so it renders the default and the
  // client reconciles on hydration.
  const getServerSnapshot = useCallback(() => DEFAULT_CURRENCY_SETTINGS, []);

  const settings = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const patch = useCallback((changes: Partial<CurrencySettings>) => {
    write(normalise({ ...value, ...changes }));
  }, []);

  const toggleCurrency = useCallback((c: Currency) => {
    const next = value.enabled.includes(c)
      ? value.enabled.filter(x => x !== c)
      : [...value.enabled, c];
    // Turning a coin off can strand the networks it was the only user of, so
    // re-derive networks against what remains.
    const possible = networksFor(next.length ? next : ['USDC']);
    write(normalise({
      ...value,
      enabled: next,
      networks: value.networks.filter(n => possible.includes(n)),
    }));
  }, []);

  const reset = useCallback(() => {
    if (typeof window !== 'undefined') {
      try { window.localStorage.removeItem(KEY); } catch { /* non-fatal */ }
    }
    write(DEFAULT_CURRENCY_SETTINGS);
  }, []);

  return { settings, patch, toggleCurrency, reset };
}
