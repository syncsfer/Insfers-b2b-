'use client';

import { useQueries } from '@tanstack/react-query';
import { createPublicClient, erc20Abi } from 'viem';
import { SOLANA_ENDPOINT, TESTNET_TRANSPORTS } from '@/lib/rpc';
import { fromTokenUnits, IS_TESTNET, payoutFor, tokenAddressFor } from '@/lib/settlement';
import { STABLECOIN_LIST } from '@/lib/currencies';
import type { Chain, Currency, PayoutAddresses } from '@/types';

export interface Balance {
  chain: Chain;
  currency: Currency;
  /** Null when the network did not answer. */
  minor: number | null;
}

const CHAINS: Chain[] = ['base', 'ethereum', 'polygon', 'arbitrum', 'optimism', 'solana'];

/** Every coin and network this product can move, which is what balances cover. */
export const SETTLING = CHAINS.flatMap(chain =>
  STABLECOIN_LIST.filter(c => tokenAddressFor(c.symbol, chain)).map(c => ({ chain, currency: c.symbol })));

export const chainsFor = (currency: Currency) => SETTLING.filter(s => s.currency === currency).map(s => s.chain);

async function read(chain: Chain, currency: Currency, address: string): Promise<number> {
  const token = tokenAddressFor(currency, chain)!;
  if (chain === 'solana') {
    const { Connection, PublicKey } = await import('@solana/web3.js');
    const { value } = await new Connection(SOLANA_ENDPOINT, 'confirmed')
      .getParsedTokenAccountsByOwner(new PublicKey(address), { mint: new PublicKey(token) });
    return value.reduce((sum, a) => {
      const { amount, decimals } = a.account.data.parsed.info.tokenAmount;
      return sum + fromTokenUnits(BigInt(amount), currency, decimals);
    }, 0);
  }
  const client = createPublicClient({ transport: TESTNET_TRANSPORTS[chain] });
  const contract = { address: token as `0x${string}`, abi: erc20Abi } as const;
  const [balance, decimals] = await Promise.all([
    client.readContract({ ...contract, functionName: 'balanceOf', args: [address as `0x${string}`] }),
    client.readContract({ ...contract, functionName: 'decimals' }),
  ]);
  return fromTokenUnits(balance, currency, decimals);
}

/** What each address holds right now, read from the networks it is valid on. */
export function useBalancesOf(addresses: string[]) {
  const queries = useQueries({
    queries: addresses.map(address => ({
      queryKey: ['balances', address],
      enabled: IS_TESTNET,
      refetchInterval: 30_000,
      staleTime: 10_000,
      queryFn: () => Promise.all(SETTLING.filter(s => payoutFor({ evm: address, solana: address }, s.chain)).map(
        ({ chain, currency }) => read(chain, currency, address).catch(() => null)
          .then((minor): Balance => ({ chain, currency, minor })))),
    })),
  });
  return addresses.map((address, i) => ({ address, balances: queries[i].data ?? [], loading: queries[i].isLoading }));
}

export function useBalances(wallet: PayoutAddresses) {
  const wallets = useBalancesOf([payoutFor(wallet, 'base'), payoutFor(wallet, 'solana')].filter(a => a !== null));
  return { balances: wallets.flatMap(w => w.balances), loading: wallets.some(w => w.loading) };
}
