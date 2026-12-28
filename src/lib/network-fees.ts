import type { Chain, Currency } from '@/types';

/**
 * Network cost and timing estimates, shared by every surface that quotes them.
 *
 * These lived inside the Send Money page. Checkout needs the same figures, and
 * two copies would eventually disagree — a payer being quoted one fee at
 * checkout while the dashboard shows another is the kind of discrepancy that
 * costs trust rather than money.
 */

/**
 * Network fee in the paying currency's minor units.
 *
 * Gas is denominated in the chain's native asset and priced in USD, so the
 * estimate converts into whichever coin is actually moving.
 */
export function estimateFee(chain: Chain, currency: Currency): number {
  const usdCents: Record<Chain, number> = {
    base: 1, arbitrum: 2, optimism: 2, polygon: 1, ethereum: 250, solana: 1,
  };
  const perUsdCent: Record<Currency, number> = {
    USDC: 1, EURC: 0.93, JPYC: 1.56, HTGC: 1.32,
  };
  return Math.max(1, Math.round(usdCents[chain] * perUsdCent[currency]));
}

/** Rough wall-clock time to settlement, for setting a payer's expectations. */
export function estimateTime(chain: Chain): string {
  const times: Record<Chain, string> = {
    base: '~2 seconds',
    arbitrum: '~3 seconds',
    optimism: '~3 seconds',
    polygon: '~5 seconds',
    ethereum: '~15 seconds',
    solana: '~1 second',
  };
  return times[chain] ?? '~5 seconds';
}

/** The native asset a payer needs for gas on a given chain. */
export function gasAsset(chain: Chain): string {
  if (chain === 'solana') return 'SOL';
  return chain === 'polygon' ? 'POL' : 'ETH';
}
