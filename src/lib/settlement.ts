import { getCoin } from '@/lib/currencies';
import { CONTRACT_ADDRESSES } from '@/lib/contracts';
import type { Chain, Currency } from '@/types';
import type { Address } from 'viem';

/**
 * Real on-chain settlement.
 *
 * Everything here moves actual funds, so it is deliberately conservative: it
 * refuses to act on anything it cannot verify rather than guessing. In
 * particular it will not invent a token address — a wrong one sends money to a
 * contract nobody controls, and that is unrecoverable.
 */

/**
 * Which set of networks this deployment settles on.
 *
 * Testnet is the default: a wrong address or a mistaken transfer costs
 * nothing there, so it is the only sensible place to exercise the signing and
 * broadcast path for the first time. Choosing mainnet is deliberate.
 */
export const CHAIN_ENV: 'testnet' | 'mainnet' =
  process.env.NEXT_PUBLIC_CHAIN_ENV === 'mainnet' ? 'mainnet' : 'testnet';

export const IS_TESTNET = CHAIN_ENV === 'testnet';

const MAINNET_CHAIN_IDS: Record<Chain, number> = {
  base: 8453,
  ethereum: 1,
  polygon: 137,
  arbitrum: 42161,
  optimism: 10,
};

/** The matching test network for each chain the product offers. */
const TESTNET_CHAIN_IDS: Record<Chain, number> = {
  base: 84532,         // Base Sepolia
  ethereum: 11155111,  // Ethereum Sepolia
  polygon: 80002,      // Polygon Amoy
  arbitrum: 421614,    // Arbitrum Sepolia
  optimism: 11155420,  // OP Sepolia
};

/** App chain name → EVM chain id, for whichever environment is selected. */
export const CHAIN_IDS: Record<Chain, number> =
  IS_TESTNET ? TESTNET_CHAIN_IDS : MAINNET_CHAIN_IDS;

/** Human label for the network a payer is actually on. */
export const TESTNET_LABELS: Record<Chain, string> = {
  base: 'Base Sepolia',
  ethereum: 'Ethereum Sepolia',
  polygon: 'Polygon Amoy',
  arbitrum: 'Arbitrum Sepolia',
  optimism: 'OP Sepolia',
};

/** Where a payer gets test funds, shown when their balance is short. */
export const FAUCETS: { name: string; url: string }[] = [
  { name: 'Circle USDC faucet (all testnets)', url: 'https://faucet.circle.com' },
  { name: 'Base Sepolia ETH', url: 'https://portal.cdp.coinbase.com/products/faucet' },
  { name: 'Ethereum Sepolia ETH', url: 'https://sepoliafaucet.com' },
];

/** The symbol a token contract must report before we will move funds through it. */
export const EXPECTED_SYMBOL: Record<Currency, string> = {
  USDC: 'USDC',
  EURC: 'EURC',
  JPYC: 'JPYC',
  HTGC: 'HTGC',
};

export const CHAIN_BY_ID: Record<number, Chain> = Object.fromEntries(
  Object.entries(CHAIN_IDS).map(([name, id]) => [id, name as Chain]),
) as Record<number, Chain>;

/**
 * Whether real transfers are attempted at all.
 *
 * Off by default. The configured token addresses are mainnet addresses, so a
 * demo left on by accident would move real money. Turning this on is a
 * deliberate act: set NEXT_PUBLIC_SETTLEMENT_ENABLED=true.
 */
export const SETTLEMENT_ENABLED =
  process.env.NEXT_PUBLIC_SETTLEMENT_ENABLED === 'true';

/**
 * The token contract for a currency on a chain, or null when none is
 * configured.
 *
 * Only USDC has addresses in this repository. EURC and JPYC are real tokens
 * but have no address configured here, and HTGC is this product's own unit
 * with no deployed contract at all. Each returns null, and the caller refuses
 * to settle, rather than falling back to something that merely looks right.
 */
export function tokenAddressFor(currency: Currency, chain: Chain): Address | null {
  if (currency !== 'USDC') return null;

  const chainId = CHAIN_IDS[chain];
  const configured = CONTRACT_ADDRESSES[chainId]?.usdc;
  if (!configured || /^0x0{40}$/i.test(configured)) return null;

  return configured;
}

/** An address that is present, well-formed, and not the zero address. */
export function isRealAddress(value: string | null | undefined): value is Address {
  return typeof value === 'string'
    && /^0x[a-fA-F0-9]{40}$/.test(value)
    && !/^0x0{40}$/i.test(value);
}

export type SettlementBlocker =
  | 'disabled'
  | 'token_unconfigured'
  | 'merchant_address_missing'
  | 'token_mismatch';

export const BLOCKER_COPY: Record<SettlementBlocker, string> = {
  disabled:
    'Live settlement is switched off for this deployment, so this runs as a simulation.',
  token_unconfigured:
    'No token contract is configured for this currency on this network, so funds cannot be moved.',
  merchant_address_missing:
    'This merchant has no settlement address configured, so there is nowhere to send funds.',
  token_mismatch:
    'The configured contract does not report the expected token, so it will not be used.',
};

/**
 * Why a payment cannot settle for real, or null when it can.
 *
 * Checked in order of how fundamental the problem is, so the message names the
 * thing worth fixing first.
 */
export function settlementBlocker(args: {
  currency: Currency;
  chain: Chain;
  merchantAddress: string | null | undefined;
}): SettlementBlocker | null {
  if (!SETTLEMENT_ENABLED) return 'disabled';
  if (!tokenAddressFor(args.currency, args.chain)) return 'token_unconfigured';
  if (!isRealAddress(args.merchantAddress)) return 'merchant_address_missing';
  return null;
}

/**
 * Converts an app amount into the token's base units.
 *
 * The app stores money in each currency's minor unit — hundredths for USDC,
 * whole yen for JPYC — while a token uses its own `decimals`. Getting this
 * wrong by one power of ten moves ten times too much, so the exponent is
 * derived from the decimals the contract itself reports, the arithmetic is
 * BigInt throughout, and an implausible result is rejected rather than sent.
 *
 * @param minor      Amount in the currency's minor units, as stored in the app.
 * @param currency   Which currency `minor` is denominated in.
 * @param decimals   The token contract's own `decimals()`, read on-chain.
 */
export function toTokenUnits(minor: number, currency: Currency, decimals: number): bigint {
  if (!Number.isInteger(minor) || minor <= 0) {
    throw new Error(`Amount must be a positive whole number of minor units, got ${minor}`);
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Implausible token decimals: ${decimals}`);
  }

  // How many decimal places the app already encodes: 2 for cent-based
  // currencies, 0 for yen.
  const appDecimals = getCoin(currency).precision;
  const exponent = decimals - appDecimals;
  if (exponent < 0) {
    throw new Error(
      `Token has ${decimals} decimals but ${currency} amounts carry ${appDecimals}; refusing to round away value`,
    );
  }

  return BigInt(minor) * BigInt(10) ** BigInt(exponent);
}

/** The inverse, for showing an on-chain balance in the app's own units. */
export function fromTokenUnits(base: bigint, currency: Currency, decimals: number): number {
  const appDecimals = getCoin(currency).precision;
  const exponent = decimals - appDecimals;
  if (exponent < 0) return 0;
  return Number(base / BigInt(10) ** BigInt(exponent));
}
