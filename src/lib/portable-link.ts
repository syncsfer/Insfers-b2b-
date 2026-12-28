import { STABLECOINS } from './currencies';
import { IS_TESTNET, payoutFor } from './settlement';
import type { Chain, Currency, PaymentLink } from '@/types';

/**
 * Payment links that work in any browser.
 *
 * There is no database yet: links live in the creating browser's localStorage,
 * so a bare /l/pl_x opened anywhere else cannot be found. The shared URL
 * therefore carries the link's own terms.
 *
 * Testnet only. The terms are readable and editable by whoever holds the URL,
 * so on mainnet anyone could mint a page on this domain paying themselves.
 * Mainnet needs server-side links.
 */
interface Terms {
  n: string;
  a: number | null;
  c: Currency;
  h: Chain[];
  e: string;
  s: string;
}

export function encodeLink(link: PaymentLink): string {
  const terms: Terms = {
    n: link.name, a: link.amount, c: link.currency, h: link.chains,
    e: link.payout?.evm ?? '', s: link.payout?.solana ?? '',
  };
  const bytes = new TextEncoder().encode(JSON.stringify(terms));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Rebuilds a link from its URL, or null if any part of it is not usable. */
export function decodeLink(id: string, data: string | null): PaymentLink | null {
  if (!data || !IS_TESTNET || data.length > 4000 || !/^pl_[A-Za-z0-9]+$/.test(id)) return null;
  try {
    const raw = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
    const t = JSON.parse(new TextDecoder().decode(Uint8Array.from(raw, ch => ch.charCodeAt(0)))) as Terms;
    if (typeof t.n !== 'string' || !Object.hasOwn(STABLECOINS, t.c) || !Array.isArray(t.h)) return null;
    if (t.a !== null && (!Number.isSafeInteger(t.a) || t.a <= 0)) return null;

    const payout = { evm: String(t.e ?? ''), solana: String(t.s ?? '') };
    // Only networks this coin exists on and the merchant can be paid on.
    const chains = STABLECOINS[t.c].networks.filter(c => t.h.includes(c) && payoutFor(payout, c));
    if (chains.length === 0) return null;

    return {
      id, name: t.n.slice(0, 120), amount: t.a, currency: t.c, chains, payout,
      url: `/l/${id}?d=${data}`, active: true, payment_count: 0, total_collected: 0,
      created_at: new Date(0).toISOString(),
    };
  } catch {
    return null;
  }
}

/** Path to share for a link: self-contained whenever it can be. */
export function sharePath(link: PaymentLink): string {
  return link.payout && IS_TESTNET ? `/l/${link.id}?d=${encodeLink(link)}` : `/l/${link.id}`;
}
