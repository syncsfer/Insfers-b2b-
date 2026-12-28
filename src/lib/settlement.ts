import { getCoin } from '@/lib/currencies';
import { CONTRACT_ADDRESSES } from '@/lib/contracts';
import { PublicKey } from '@solana/web3.js';
import { isAddress, type Address } from 'viem';
import type { Chain, Currency, PayoutAddresses } from '@/types';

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

/** Chains reached through an EVM wallet. Solana has its own path. */
export type EvmChain = Exclude<Chain, 'solana'>;

const MAINNET_CHAIN_IDS: Record<EvmChain, number> = {
  base: 8453,
  ethereum: 1,
  polygon: 137,
  arbitrum: 42161,
  optimism: 10,
};

/** The matching test network for each chain the product offers. */
const TESTNET_CHAIN_IDS: Record<EvmChain, number> = {
  base: 84532,         // Base Sepolia
  ethereum: 11155111,  // Ethereum Sepolia
  polygon: 80002,      // Polygon Amoy
  arbitrum: 421614,    // Arbitrum Sepolia
  optimism: 11155420,  // OP Sepolia
};

/** App chain name → EVM chain id, for whichever environment is selected. */
export const CHAIN_IDS: Record<EvmChain, number> =
  IS_TESTNET ? TESTNET_CHAIN_IDS : MAINNET_CHAIN_IDS;

/** Human label for the network a payer is actually on. */
export const TESTNET_LABELS: Record<Chain, string> = {
  base: 'Base Sepolia',
  ethereum: 'Ethereum Sepolia',
  polygon: 'Polygon Amoy',
  arbitrum: 'Arbitrum Sepolia',
  optimism: 'OP Sepolia',
  solana: 'Solana Devnet',
};

/** The network's name as the payer's wallet shows it. */
export function networkLabel(chain: Chain): string {
  return IS_TESTNET ? TESTNET_LABELS[chain] : chain.charAt(0).toUpperCase() + chain.slice(1);
}

/** Where a payer gets test funds for the network they are paying on. */
export function faucetsFor(chain: Chain): { name: string; url: string }[] {
  const gas: Record<Chain, { name: string; url: string }> = {
    base: { name: 'Base Sepolia ETH', url: 'https://portal.cdp.coinbase.com/products/faucet' },
    ethereum: { name: 'Sepolia ETH', url: 'https://cloud.google.com/application/web3/faucet/ethereum/sepolia' },
    polygon: { name: 'Amoy POL', url: 'https://faucet.polygon.technology' },
    arbitrum: { name: 'Arbitrum Sepolia ETH', url: 'https://www.alchemy.com/faucets/arbitrum-sepolia' },
    optimism: { name: 'OP Sepolia ETH', url: 'https://console.optimism.io/faucet' },
    solana: { name: 'Devnet SOL', url: 'https://faucet.solana.com' },
  };
  return [{ name: 'Test USDC and EURC (Circle)', url: 'https://faucet.circle.com' }, gas[chain]];
}

/** Explorer page for a transaction on the network it was actually sent to. */
export function explorerTxUrl(chain: Chain, hash: string): string {
  const test: Record<Chain, string> = {
    base: 'https://sepolia.basescan.org/tx/',
    ethereum: 'https://sepolia.etherscan.io/tx/',
    polygon: 'https://amoy.polygonscan.com/tx/',
    arbitrum: 'https://sepolia.arbiscan.io/tx/',
    optimism: 'https://sepolia-optimism.etherscan.io/tx/',
    solana: 'https://explorer.solana.com/tx/',
  };
  const live: Record<Chain, string> = {
    base: 'https://basescan.org/tx/',
    ethereum: 'https://etherscan.io/tx/',
    polygon: 'https://polygonscan.com/tx/',
    arbitrum: 'https://arbiscan.io/tx/',
    optimism: 'https://optimistic.etherscan.io/tx/',
    solana: 'https://explorer.solana.com/tx/',
  };
  const url = `${(IS_TESTNET ? test : live)[chain]}${hash}`;
  return chain === 'solana' && IS_TESTNET ? `${url}?cluster=devnet` : url;
}

/** The same explorer's page for a wallet. */
export const explorerAddressUrl = (chain: Chain, address: string) =>
  explorerTxUrl(chain, address).replace('/tx/', '/address/');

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
 * On by default on testnet, where the funds are worthless and a real transfer
 * is the point. On mainnet it stays off unless explicitly enabled.
 */
export const SETTLEMENT_ENABLED = IS_TESTNET
  ? process.env.NEXT_PUBLIC_SETTLEMENT_ENABLED !== 'false'
  : process.env.NEXT_PUBLIC_SETTLEMENT_ENABLED === 'true';

/**
 * EURC contracts, from developers.circle.com/stablecoins/eurc-contract-addresses.
 * Circle issues it only on these networks out of the ones this product offers.
 */
const EURC: Partial<Record<EvmChain, Address>> = IS_TESTNET
  ? {
      base: '0x808456652fdb597867f38412077A9182bf77359F',
      ethereum: '0x08210F9170F89Ab7658F0B5E3fF39b0E03C594D4',
    }
  : {
      base: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42',
      ethereum: '0x1aBaEA1f7C830bD89Acc67eC4af516284b1bC33c',
    };

/** SPL mints, from the same Circle pages. EURC shares one mint across clusters. */
const SOLANA_MINTS: Partial<Record<Currency, string>> = {
  USDC: IS_TESTNET
    ? '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'
    : 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v',
  EURC: 'HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr',
};

/**
 * The token contract (or SPL mint) for a currency on a chain, or null when none
 * exists. JPYC has no address configured and HTGC has no deployed contract, so
 * both refuse to settle rather than guess.
 */
export function tokenAddressFor(currency: Currency, chain: Chain): string | null {
  if (chain === 'solana') return SOLANA_MINTS[currency] ?? null;
  if (currency === 'EURC') return EURC[chain] ?? null;
  if (currency !== 'USDC') return null;

  const configured = CONTRACT_ADDRESSES[CHAIN_IDS[chain]]?.usdc;
  return isEvmAddress(configured) ? configured : null;
}

/**
 * Well-formed, checksum-valid if mixed case, and not one digit repeated. The
 * last rule covers the zero address and the 0x7777… demo wallet, which earlier
 * versions of onboarding could save as a merchant's own.
 */
export function isEvmAddress(value: string | null | undefined): value is Address {
  return !!value && isAddress(value) && !/^0x([0-9a-f])\1{39}$/i.test(value);
}

/**
 * A Solana *wallet* address. Off-curve keys are rejected: a merchant who pastes
 * a token account instead of their wallet would otherwise be paid into an
 * account nested under it, which they could not spend from.
 */
export function isSolanaAddress(value: string | null | undefined): value is string {
  if (!value || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  try {
    const key = new PublicKey(value);
    return PublicKey.isOnCurve(key.toBytes()) && !key.equals(PublicKey.default);
  } catch {
    return false;
  }
}

/** The merchant's address for a chain, or null when missing or malformed. */
export function payoutFor(payout: PayoutAddresses | null | undefined, chain: Chain): string | null {
  if (chain === 'solana') return isSolanaAddress(payout?.solana) ? payout.solana : null;
  return isEvmAddress(payout?.evm) ? payout.evm : null;
}

/** Networks a currency can really be paid on, given the merchant's wallets. */
export function payableChains(currency: Currency, payout: PayoutAddresses): Chain[] {
  return getCoin(currency).networks.filter(c => tokenAddressFor(currency, c) && payoutFor(payout, c));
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
    'The merchant has not set a payout wallet for this network, so there is nowhere to send funds.',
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
  payout: PayoutAddresses | null | undefined;
}): SettlementBlocker | null {
  if (!SETTLEMENT_ENABLED) return 'disabled';
  if (!tokenAddressFor(args.currency, args.chain)) return 'token_unconfigured';
  if (!payoutFor(args.payout, args.chain)) return 'merchant_address_missing';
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
