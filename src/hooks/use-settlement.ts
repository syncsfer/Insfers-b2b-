'use client';

import { useCallback, useMemo } from 'react';
import {
  useAccount, useChainId, useConnect, useDisconnect, useReadContract,
  useSwitchChain, useWaitForTransactionReceipt, useWriteContract,
} from 'wagmi';
import { usdcAbi } from '@/lib/contracts';
import {
  CHAIN_IDS, EXPECTED_SYMBOL, fromTokenUnits, settlementBlocker, toTokenUnits,
  type SettlementBlocker,
} from '@/lib/settlement';
import type { Address } from 'viem';
import type { Chain, Currency } from '@/types';

/**
 * Drives a real ERC-20 transfer from the payer to the merchant.
 *
 * This is a direct token transfer, not a contract call: ChainPayments.sol is
 * written but deployed nowhere, so routing through it would fail. A direct
 * transfer needs no allowance, which is why there is no approval step — the
 * payer signs once.
 */

export type SettlementPhase =
  | 'blocked'          // cannot settle for real; caller falls back
  | 'disconnected'
  | 'connecting'
  | 'wrong_network'
  | 'loading'          // reading decimals / balance
  | 'insufficient'
  | 'ready'
  | 'signing'          // waiting on the wallet
  | 'confirming'       // broadcast, waiting for the receipt
  | 'settled'
  | 'failed';

export interface Settlement {
  phase: SettlementPhase;
  blocker: SettlementBlocker | null;
  /** Payer's balance in the app's minor units, once known. */
  balanceMinor: number | null;
  txHash: `0x${string}` | null;
  error: string | null;
  connectors: { id: string; name: string }[];
  connect: (connectorId: string) => void;
  disconnect: () => void;
  switchNetwork: () => void;
  pay: () => void;
  address: Address | undefined;
}

export function useSettlement(args: {
  amountMinor: number;
  currency: Currency;
  chain: Chain;
  merchantAddress: string | null | undefined;
  tokenAddress: Address | null;
}): Settlement {
  const { amountMinor, currency, chain, merchantAddress, tokenAddress } = args;

  const blocker = settlementBlocker({ currency, chain, merchantAddress });
  const targetChainId = CHAIN_IDS[chain];

  const { address, isConnected } = useAccount();
  const activeChainId = useChainId();
  const { connect, connectors, isPending: connecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain } = useSwitchChain();

  const live = blocker === null && !!tokenAddress;
  const onRightNetwork = activeChainId === targetChainId;
  // Only read once connected and on the right chain — a balance from the wrong
  // network would be a different token entirely.
  const canRead = live && isConnected && onRightNetwork;

  const { data: decimals } = useReadContract({
    abi: usdcAbi,
    address: tokenAddress ?? undefined,
    functionName: 'decimals',
    chainId: targetChainId,
    query: { enabled: canRead },
  });

  // Verify the contract is the token we think it is before moving anything.
  // A mistyped or stale address usually fails this rather than silently
  // transferring some other asset.
  const { data: symbol } = useReadContract({
    abi: usdcAbi,
    address: tokenAddress ?? undefined,
    functionName: 'symbol',
    chainId: targetChainId,
    query: { enabled: canRead },
  });

  const { data: balance } = useReadContract({
    abi: usdcAbi,
    address: tokenAddress ?? undefined,
    functionName: 'balanceOf',
    args: address ? [address] : undefined,
    chainId: targetChainId,
    query: { enabled: canRead && !!address },
  });

  const { writeContract, data: txHash, isPending: signing, error: writeError, reset } =
    useWriteContract();

  const { isLoading: confirming, isSuccess: confirmed, error: receiptError } =
    useWaitForTransactionReceipt({ hash: txHash, chainId: targetChainId });

  const tokenDecimals = typeof decimals === 'number' ? decimals : null;

  /**
   * null while unknown, true/false once the contract has answered. Only a
   * definite mismatch blocks — an unread symbol just keeps us in `loading`.
   */
  const symbolMatches: boolean | null =
    typeof symbol === 'string' ? symbol.toUpperCase() === EXPECTED_SYMBOL[currency] : null;

  /** The amount to send, in the token's own base units. */
  const amountBase = useMemo(() => {
    if (tokenDecimals === null) return null;
    try {
      return toTokenUnits(amountMinor, currency, tokenDecimals);
    } catch {
      return null;
    }
  }, [amountMinor, currency, tokenDecimals]);

  const balanceMinor = useMemo(() => {
    if (typeof balance !== 'bigint' || tokenDecimals === null) return null;
    return fromTokenUnits(balance, currency, tokenDecimals);
  }, [balance, currency, tokenDecimals]);

  const sufficient =
    typeof balance === 'bigint' && amountBase !== null && balance >= amountBase;

  const phase: SettlementPhase =
    !live ? 'blocked'
    : symbolMatches === false ? 'blocked'
    : confirmed ? 'settled'
    : writeError || receiptError ? 'failed'
    : confirming ? 'confirming'
    : signing ? 'signing'
    : !isConnected ? (connecting ? 'connecting' : 'disconnected')
    : !onRightNetwork ? 'wrong_network'
    : tokenDecimals === null || balance === undefined ? 'loading'
    : !sufficient ? 'insufficient'
    : 'ready';

  const pay = useCallback(() => {
    // Re-check rather than trusting the rendered phase: this is the last
    // moment before funds move, and the symbol check is the one guard against
    // a well-formed address that is simply the wrong contract.
    if (!tokenAddress || amountBase === null || !merchantAddress) return;
    if (symbolMatches !== true) return;
    reset();
    writeContract({
      abi: usdcAbi,
      address: tokenAddress,
      functionName: 'transfer',
      args: [merchantAddress as Address, amountBase],
      chainId: targetChainId,
    });
  }, [tokenAddress, amountBase, merchantAddress, targetChainId, writeContract, reset, symbolMatches]);

  return {
    phase,
    blocker: symbolMatches === false ? 'token_mismatch' : blocker,
    balanceMinor,
    txHash: txHash ?? null,
    error: (writeError ?? receiptError)?.message?.split('\n')[0] ?? null,
    connectors: connectors.map(c => ({ id: c.id, name: c.name })),
    connect: useCallback((id: string) => {
      const connector = connectors.find(c => c.id === id);
      if (connector) connect({ connector });
    }, [connectors, connect]),
    disconnect: useCallback(() => disconnect(), [disconnect]),
    switchNetwork: useCallback(() => switchChain({ chainId: targetChainId }), [switchChain, targetChainId]),
    pay,
    address,
  };
}
