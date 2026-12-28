'use client';

import { useCallback, useMemo, useRef } from 'react';
import {
  useAccount, useBalance, useConfig, useConnect, useDisconnect,
  useSwitchChain, useWaitForTransactionReceipt, useWriteContract,
} from 'wagmi';
import { readContract } from 'wagmi/actions';
import { useQuery } from '@tanstack/react-query';
import { BaseError, UserRejectedRequestError, type Address } from 'viem';
import { usdcAbi } from '@/lib/contracts';
import {
  CHAIN_IDS, EXPECTED_SYMBOL, fromTokenUnits, networkLabel, payoutFor,
  settlementBlocker, tokenAddressFor, toTokenUnits, type EvmChain,
} from '@/lib/settlement';
import type { Settlement, SettlementPhase } from '@/lib/settlement-types';
import type { Currency, PayoutAddresses } from '@/types';

/**
 * Drives a real ERC-20 transfer from the payer to the merchant.
 *
 * This is a direct token transfer, not a contract call: ChainPayments.sol is
 * written but deployed nowhere, so routing through it would fail. A direct
 * transfer needs no allowance, so the payer signs once.
 */
export function useSettlement(args: {
  amountMinor: number;
  currency: Currency;
  chain: EvmChain;
  payout: PayoutAddresses;
}): Settlement {
  const { amountMinor, currency, chain, payout } = args;

  const blocker = settlementBlocker({ currency, chain, payout });
  const chainId = CHAIN_IDS[chain];
  const token = tokenAddressFor(currency, chain) as Address | null;
  const recipient = payoutFor(payout, chain) as Address | null;

  const config = useConfig();
  // The wallet's own network. wagmi's useChainId would report the app's last
  // known network instead when the wallet sits on one the app does not list.
  const { address, isConnected, chainId: walletChainId } = useAccount();
  const { mutate: connect, connectors, isPending: connecting, error: connectError } = useConnect();
  const { mutate: disconnect } = useDisconnect();
  const { mutate: switchChain, error: switchError } = useSwitchChain();

  const enabled = !blocker && !!token && !!address;

  // Token identity and balance, straight from this chain's RPC whatever network
  // the wallet is on, so a short balance shows before asking them to switch.
  // Read directly rather than through a multicall contract, so the only
  // contract a payment depends on is the token itself.
  const reads = useQuery({
    queryKey: ['settlement-token', chainId, token, address],
    enabled,
    staleTime: 0,
    queryFn: () => {
      const contract = { abi: usdcAbi, address: token!, chainId } as const;
      return Promise.all([
        readContract(config, { ...contract, functionName: 'decimals' }),
        readContract(config, { ...contract, functionName: 'symbol' }),
        readContract(config, { ...contract, functionName: 'balanceOf', args: [address!] }),
      ]);
    },
  });
  const native = useBalance({ address, chainId, query: { enabled, staleTime: 0 } });

  const {
    mutate: writeContract, data: txHash, isPending: signing, error: writeError, reset,
  } = useWriteContract();
  const receipt = useWaitForTransactionReceipt({
    hash: txHash, chainId, timeout: 180_000,
  });

  const [decimals, symbol, balance] = reads.data ?? [];
  const mismatch = symbol !== undefined && symbol.toUpperCase() !== EXPECTED_SYMBOL[currency];

  const amountBase = useMemo(() => {
    if (decimals === undefined) return null;
    try { return toTokenUnits(amountMinor, currency, decimals); } catch { return null; }
  }, [amountMinor, currency, decimals]);

  const phase: SettlementPhase =
    blocker || mismatch ? 'blocked'
    : receipt.isSuccess ? 'settled'
    : writeError || receipt.error ? 'failed'
    : txHash ? 'confirming'
    : signing ? 'signing'
    : !isConnected ? (connecting ? 'connecting' : 'disconnected')
    : reads.error || native.error ? 'unreachable'
    : balance === undefined || amountBase === null || !native.data ? 'loading'
    : balance < amountBase ? 'insufficient'
    : native.data.value === BigInt(0) ? 'no_gas'
    : walletChainId !== chainId ? 'wrong_network'
    : 'ready';

  // A second click can land before React re-renders the disabled button.
  const inFlight = useRef(false);

  const pay = useCallback(() => {
    if (inFlight.current || phase !== 'ready' && phase !== 'failed') return;
    if (!token || !recipient || amountBase === null || mismatch) return;
    inFlight.current = true;
    reset();
    writeContract(
      { abi: usdcAbi, address: token, functionName: 'transfer', args: [recipient, amountBase], chainId },
      { onSettled: () => { inFlight.current = false; } },
    );
  }, [phase, token, recipient, amountBase, mismatch, chainId, writeContract, reset]);

  // viem reports a mined-but-reverted transaction as an execution error; any
  // other receipt error means we lost sight of one that may still land.
  const reverted = !!receipt.error && /revert/i.test(receipt.error.message);
  const uncertain = !!receipt.error && !reverted;

  const error =
    uncertain
      ? 'Your transaction was sent, but we could not confirm it. Check it on the explorer before paying again.'
      : reverted
        ? 'The network rejected the transfer. No tokens were moved.'
        : describe(writeError ?? switchError ?? connectError);

  const announced = connectors.filter(c => c.id !== 'injected');
  const hasInjected = typeof window !== 'undefined' && 'ethereum' in window;
  const available = announced.length ? announced : hasInjected ? connectors : [];

  return {
    phase,
    blocker: mismatch ? 'token_mismatch' : blocker,
    balanceMinor: balance !== undefined && decimals !== undefined
      ? fromTokenUnits(balance, currency, decimals) : null,
    txHash: txHash ?? null,
    error,
    uncertain,
    connectors: available.map(c => ({
      id: c.uid, name: c.id === 'injected' ? 'Browser wallet' : c.name, icon: c.icon,
    })),
    connect: (uid: string) => {
      const connector = connectors.find(c => c.uid === uid);
      if (connector) connect({ connector });
    },
    disconnect: () => { reset(); disconnect(); },
    switchNetwork: () => switchChain({ chainId }),
    pay,
    retry: () => { void reads.refetch(); void native.refetch(); },
    address,
  };

  function describe(e: Error | null): string | null {
    if (!e) return null;
    if (e instanceof BaseError && e.walk(x => x instanceof UserRejectedRequestError)
      || /reject|denied/i.test(e.message)) {
      return 'You declined the request in your wallet. Nothing was sent.';
    }
    const short = e instanceof BaseError ? e.shortMessage : e.message.split('\n')[0];
    return `${short} (${networkLabel(chain)})`;
  }
}
