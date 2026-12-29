import 'server-only';
import { STABLECOINS } from '@/lib/currencies';
import { isEvmAddress, isSolanaAddress, payoutFor, tokenAddressFor } from '@/lib/settlement';
import type { Account } from './auth';
import type { Chain, Currency, InvoiceItem, PayoutAddresses } from '@/types';

export const text = (v: unknown, max: number) =>
  typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null;

/** A positive whole number of minor units, small enough to add up safely. */
export const isAmount = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= 1e12;

export const isCurrency = (v: unknown): v is Currency =>
  typeof v === 'string' && Object.hasOwn(STABLECOINS, v);

/** Keeps only usable addresses, so a bad one is never stored to be paid later. */
export function readPayout(v: unknown): PayoutAddresses {
  const p = (v ?? {}) as Partial<Record<keyof PayoutAddresses, unknown>>;
  return {
    evm: typeof p.evm === 'string' && isEvmAddress(p.evm) ? p.evm : '',
    solana: typeof p.solana === 'string' && isSolanaAddress(p.solana) ? p.solana : '',
  };
}

/**
 * The wallets to be paid into. Only the owner may name new ones: anyone else
 * gets the business's own, so a member cannot route payments to themselves.
 */
export function payoutFrom(account: Account, v: unknown): PayoutAddresses | string {
  const asked = readPayout(v);
  if (account.role === 'owner') return asked;
  if (!account.payout) return 'The owner has not chosen a settlement wallet yet (Wallets)';
  const own = account.payout;
  const differs = (['evm', 'solana'] as const).some(k => asked[k] && asked[k].toLowerCase() !== own[k].toLowerCase());
  return differs ? 'Only the owner can change the wallet payments go to' : own;
}

/** Requested networks this currency exists on, or null if any cannot be paid out. */
export function readChains(v: unknown, currency: Currency, payout: PayoutAddresses): Chain[] | null {
  if (!Array.isArray(v)) return null;
  const chains = STABLECOINS[currency].networks.filter(c => v.includes(c));
  if (!chains.length || chains.length !== new Set(v).size) return null;
  return chains.every(c => !tokenAddressFor(currency, c) || payoutFor(payout, c)) ? chains : null;
}

/** Line totals are worked out here, not taken from the browser. */
export function readItems(v: unknown): InvoiceItem[] | null {
  if (!Array.isArray(v) || !v.length || v.length > 100) return null;
  const items: InvoiceItem[] = [];
  for (const raw of v as Partial<InvoiceItem>[]) {
    const description = text(raw?.description, 200);
    if (!description || !isAmount(raw.unit_price) || !isAmount(raw.quantity)) return null;
    const catalogId = text(raw.catalog_id, 60);
    items.push({
      description, quantity: raw.quantity, unit_price: raw.unit_price, amount: raw.unit_price * raw.quantity,
      ...(catalogId && { catalog_id: catalogId }),
    });
  }
  return items;
}

export const isChain = (v: unknown): v is Chain =>
  typeof v === 'string' && STABLECOINS.USDC.networks.includes(v as Chain);

/** An address that can receive on this network, or null. */
export const readAddress = (v: unknown, chain: Chain) =>
  typeof v === 'string' ? payoutFor({ evm: v.trim(), solana: v.trim() }, chain) : null;

/** A transaction hash in this network's own format, or null. */
export function readHash(v: unknown, chain: Chain): string | null {
  if (typeof v !== 'string') return null;
  if (chain === 'solana') return /^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(v) ? v : null;
  return /^0x[0-9a-fA-F]{64}$/.test(v) ? v.toLowerCase() : null;
}

export const PASSWORD_RULE = 'Use a password of at least 8 characters';
export const isPassword = (v: unknown): v is string => typeof v === 'string' && v.length >= 8 && v.length <= 200;
