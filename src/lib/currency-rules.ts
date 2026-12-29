import { STABLECOINS } from './currencies';
import type { Chain, Currency } from '@/types';

/** The rules for accepted currencies, shared by the browser and the server. */

export interface CurrencySettings {
  /** Currencies customers may pay in. Never empty. */
  enabled: Currency[];
  /** Networks offered at checkout. Always a subset of the enabled coins' networks. */
  networks: Chain[];
  /** Preselected when creating something new. Always a member of `enabled`. */
  defaultCurrency: Currency;
}

export const DEFAULT_CURRENCY_SETTINGS: CurrencySettings = {
  enabled: ['USDC', 'EURC', 'JPYC', 'HTGC'],
  networks: ['base', 'ethereum', 'polygon', 'arbitrum', 'optimism', 'solana'],
  defaultCurrency: 'USDC',
};

/** Canonical display order, so networks never shuffle between renders. */
const ALL_CHAINS: Chain[] = ['base', 'ethereum', 'polygon', 'arbitrum', 'optimism', 'solana'];

/** Every network at least one of these currencies can settle on. */
export function networksFor(currencies: Currency[]): Chain[] {
  const set = new Set<Chain>();
  for (const c of currencies) {
    for (const n of STABLECOINS[c].networks) set.add(n);
  }
  return ALL_CHAINS.filter(n => set.has(n));
}

/**
 * Forces the invariants the rest of the app relies on: at least one currency,
 * a default that is actually enabled, and at least one reachable network.
 *
 * Every write goes through this, so no call site has to remember the rules.
 */
export function normalise(input: Partial<CurrencySettings>): CurrencySettings {
  const order: Currency[] = ['USDC', 'EURC', 'JPYC', 'HTGC'];

  // A merchant with no accepted currency could not be paid at all, so an empty
  // selection falls back rather than being stored.
  let enabled = order.filter(c => input.enabled?.includes(c));
  if (enabled.length === 0) enabled = ['USDC'];

  const possible = networksFor(enabled);
  let networks = possible.filter(n => input.networks?.includes(n));
  if (networks.length === 0) networks = possible;

  const defaultCurrency = input.defaultCurrency && enabled.includes(input.defaultCurrency)
    ? input.defaultCurrency
    : enabled[0];

  return { enabled, networks, defaultCurrency };
}

/** Whether a currency may be used for something new. */
export function isAccepted(settings: CurrencySettings, c: Currency): boolean {
  return settings.enabled.includes(c);
}

/** Networks a given currency can actually be paid on, given the settings. */
export function acceptedNetworks(settings: CurrencySettings, c: Currency): Chain[] {
  return STABLECOINS[c].networks.filter(n => settings.networks.includes(n));
}
