'use client';

import { useCallback, useMemo, useRef, useState } from 'react';
import {
  useAccount, useBalance, useConfig, useConnect, useDisconnect,
  useSwitchChain, useWriteContract,
} from 'wagmi';
import { getPublicClient, readContract } from 'wagmi/actions';
import { useQuery } from '@tanstack/react-query';
import {
  BaseError, UserRejectedRequestError, isAddressEqual, parseEventLogs, type Address, type Hash,
} from 'viem';
import { usdcAbi } from '@/lib/contracts';
import {
  CHAIN_IDS, EXPECTED_SYMBOL, fromTokenUnits, networkLabel, payoutFor,
  settlementBlocker, tokenAddressFor, toTokenUnits, type EvmChain,
} from '@/lib/settlement';
import type { Settlement, SettlementPhase } from '@/lib/settlement-types';
import { paymentReference } from '@/lib/payment-reference';
import type { PaymentAttempt } from '@/lib/payment-attempt';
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
  /** The link or invoice being paid, marked on the transfer itself. */
  entityId: string;
  /** A payment already broadcast for this session, to pick up again. */
  resume: PaymentAttempt | null;
  onAttempt: (attempt: PaymentAttempt | null) => void;
}): Settlement {
  const { amountMinor, currency, chain, payout, entityId, resume, onAttempt } = args;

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

  const { mutate: writeContract, isPending: signing, error: writeError, reset } = useWriteContract();

  const [attempt, setAttempt] = useState<PaymentAttempt | null>(resume);

  // Decides from the receipt whether the merchant was paid. A mined transaction
  // is not proof: the payer can replace or cancel it from their wallet, and
  // viem then returns the receipt of whatever took its place.
  const outcome = useQuery({
    queryKey: ['settlement-receipt', chainId, attempt?.hash],
    enabled: !!attempt && !attempt.settled,
    retry: false,
    staleTime: Infinity,
    queryFn: async (): Promise<{ paid: boolean; hash: string; reverted: boolean }> => {
      const found = await getPublicClient(config, { chainId })!.waitForTransactionReceipt({
        hash: attempt!.hash as Hash, timeout: 180_000,
      });
      const hash = found.transactionHash;
      const paid = found.status === 'success'
        && parseEventLogs({ abi: usdcAbi, eventName: 'Transfer', logs: found.logs }).some(log =>
          isAddressEqual(log.address, token!)
          && isAddressEqual(log.args.to, recipient!)
          && log.args.value === BigInt(attempt!.units ?? '-1'));
      onAttempt(paid ? { ...attempt!, hash, settled: true } : null);
      return { paid, hash, reverted: found.status === 'reverted' };
    },
  });

  const [decimals, symbol, balance] = reads.data ?? [];
  const mismatch = symbol !== undefined && symbol.toUpperCase() !== EXPECTED_SYMBOL[currency];

  const amountBase = useMemo(() => {
    if (decimals === undefined) return null;
    try { return toTokenUnits(amountMinor, currency, decimals); } catch { return null; }
  }, [amountMinor, currency, decimals]);

  const settled = attempt?.settled || outcome.data?.paid;

  const phase: SettlementPhase =
    settled ? 'settled'
    : blocker || mismatch ? 'blocked'
    : outcome.isFetching ? 'confirming'
    : outcome.data || outcome.error || writeError ? 'failed'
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
    // Never send a second transfer while the first is unaccounted for.
    if (outcome.error) return;
    if (!token || !recipient || amountBase === null || mismatch) return;
    inFlight.current = true;
    reset();
    setAttempt(null);
    writeContract(
      { abi: usdcAbi, address: token, functionName: 'transfer', args: [recipient, amountBase], chainId,
        dataSuffix: paymentReference(entityId) },
      {
        onSuccess: hash => {
          const sent = { chain, hash, settled: false, units: amountBase.toString() };
          onAttempt(sent);
          setAttempt(sent);
        },
        onSettled: () => { inFlight.current = false; },
      },
    );
  }, [phase, token, recipient, amountBase, mismatch, chainId, chain, entityId, writeContract, reset, outcome.error, onAttempt]);

  const uncertain = !!outcome.error;
  const error =
    uncertain
      ? 'Your transaction was sent, but we could not confirm it. Check it before paying again.'
      : outcome.data && !outcome.data.paid
        ? outcome.data.reverted
          ? 'The network rejected the transfer. No tokens were moved.'
          : 'This transaction was cancelled or replaced in your wallet, so the payment was not made.'
        : describe(writeError ?? switchError ?? connectError);

  const announced = connectors.filter(c => c.id !== 'injected');
  const hasInjected = typeof window !== 'undefined' && 'ethereum' in window;
  const available = announced.length ? announced : hasInjected ? connectors : [];

  return {
    phase,
    blocker: mismatch ? 'token_mismatch' : blocker,
    balanceMinor: balance !== undefined && decimals !== undefined
      ? fromTokenUnits(balance, currency, decimals) : null,
    txHash: outcome.data?.hash ?? attempt?.hash ?? null,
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
    checkAgain: () => { void outcome.refetch(); },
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
