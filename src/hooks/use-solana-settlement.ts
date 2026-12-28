'use client';

import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useConnection, useWallet } from '@solana/wallet-adapter-react';
import { WalletReadyState, type WalletName } from '@solana/wallet-adapter-base';
import {
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction,
  getAssociatedTokenAddressSync, unpackAccount, unpackMint, ACCOUNT_SIZE, TOKEN_PROGRAM_ID,
} from '@solana/spl-token';
import {
  PublicKey, SendTransactionError, Transaction, VersionedTransaction, type Connection,
} from '@solana/web3.js';
import {
  fromTokenUnits, payoutFor, settlementBlocker, tokenAddressFor, toTokenUnits,
} from '@/lib/settlement';
import type { Settlement, SettlementPhase } from '@/lib/settlement-types';
import { paymentReferenceBytes } from '@/lib/payment-reference';
import type { PaymentAttempt } from '@/lib/payment-attempt';
import type { Currency, PayoutAddresses } from '@/types';

const READ_TIMEOUT_MS = 15_000;
const POLL_MS = 1_500;
/** Give up watching, without concluding anything, after this long with no RPC. */
const RPC_SILENCE_MS = 60_000;
/** One signature is 5,000 lamports; doubled to leave room for a priority fee. */
const FEE_LAMPORTS = 10_000;

const CHECK_EXPLORER =
  'Check the transaction on the explorer before paying again, so you do not pay twice.';

type TxState =
  | { step: 'idle' | 'signing'; hash: null; error: null }
  | { step: 'confirming' | 'settled'; hash: string; error: null }
  | { step: 'failed'; hash: string | null; error: string; uncertain: boolean };

const IDLE: TxState = { step: 'idle', hash: null, error: null };

/** A transaction that may be on-chain but whose outcome is not known yet. */
interface Unresolved {
  signature: string;
  lastValidBlockHeight: number;
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

function withTimeout<T>(work: Promise<T>): Promise<T> {
  return Promise.race([
    work,
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('The Solana network did not respond.')), READ_TIMEOUT_MS)),
  ]);
}

function toBase58(bytes: Uint8Array): string {
  const alphabet = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
  const zero = BigInt(0);
  const base = BigInt(58);
  let n = zero;
  for (const b of bytes) n = n * BigInt(256) + BigInt(b);
  let out = '';
  while (n > zero) {
    out = alphabet[Number(n % base)] + out;
    n /= base;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = '1' + out;
  }
  return out;
}

function isRejection(error: unknown): boolean {
  const e = error as { name?: string; message?: string; error?: { code?: number; message?: string } };
  return e?.error?.code === 4001
    || /reject|declin|denied|cancel/i.test(`${e?.message ?? ''} ${e?.error?.message ?? ''}`);
}

const messageOf = (error: unknown) =>
  (error instanceof Error && error.message.split('\n')[0]) || 'Unknown error';

type Outcome = 'settled' | 'reverted' | 'expired' | 'unknown';

/** What the network says about a signature right now; throws if it is unreachable. */
async function lookUp(connection: Connection, tx: Unresolved): Promise<Outcome | 'pending'> {
  const status = async () => {
    const { value } = await withTimeout(
      connection.getSignatureStatuses([tx.signature], { searchTransactionHistory: true }));
    const s = value[0];
    if (!s) return null;
    if (s.confirmationStatus !== 'confirmed' && s.confirmationStatus !== 'finalized') return 'pending';
    return s.err ? 'reverted' : 'settled';
  };
  const first = await status();
  if (first) return first;
  const height = await withTimeout(connection.getBlockHeight('confirmed'));
  if (height <= tx.lastValidBlockHeight) return 'pending';
  // It may have landed in the last valid block, between the two calls above.
  return (await status()) ?? 'expired';
}

/** Follows a transaction to a conclusion, rebroadcasting while it is still valid. */
async function follow(
  connection: Connection, tx: Unresolved, raw: Uint8Array | null, active: () => boolean,
): Promise<Outcome> {
  let lastAnswer = Date.now();
  while (active()) {
    try {
      const result = await lookUp(connection, tx);
      lastAnswer = Date.now();
      if (result !== 'pending') return result;
      if (raw) {
        // Same signature, so this can only ever land once.
        connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
      }
    } catch {
      if (Date.now() - lastAnswer > RPC_SILENCE_MS) return 'unknown';
    }
    await sleep(POLL_MS);
  }
  return 'unknown';
}

/**
 * Drives a real SPL token transfer from the payer to the merchant's wallet.
 *
 * The payer signs once. If the merchant has never held the token, the same
 * transaction creates their token account, and the payer covers its rent.
 */
export function useSolanaSettlement({
  enabled, amountMinor, currency, payout, entityId, resume, onAttempt,
}: {
  enabled: boolean;
  amountMinor: number;
  currency: Currency;
  payout: PayoutAddresses | null | undefined;
  /** The link or invoice being paid, marked on the transfer itself. */
  entityId: string;
  /** A payment already broadcast for this session, to pick up again. */
  resume: PaymentAttempt | null;
  onAttempt: (attempt: PaymentAttempt | null) => void;
}): Settlement {
  const { connection } = useConnection();
  const {
    wallets, wallet, publicKey, connecting, select, connect, disconnect,
    signTransaction, sendTransaction,
  } = useWallet();

  const blocker = settlementBlocker({ currency, chain: 'solana', payout });
  const mintAddress = tokenAddressFor(currency, 'solana');
  const recipient = payoutFor(payout, 'solana');
  const live = enabled && blocker === null && !!mintAddress && !!recipient;
  const owner = publicKey?.toBase58();

  const [tx, setTx] = useState<TxState>(() => !resume ? IDLE
    : { step: resume.settled ? 'settled' : 'confirming', hash: resume.hash, error: null });
  const inFlight = useRef(false);
  const unresolved = useRef<Unresolved | null>(resume && !resume.settled
    ? { signature: resume.hash, lastValidBlockHeight: resume.lastValidBlockHeight ?? 0 }
    : null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const query = useQuery({
    queryKey: ['solana-settlement', connection.rpcEndpoint, mintAddress, owner, recipient],
    enabled: live && !!owner,
    // An offline browser must surface as an error, not wait silently forever.
    networkMode: 'always',
    staleTime: 5_000,
    retry: 1,
    queryFn: async () => {
      const mint = new PublicKey(mintAddress!);
      const payer = new PublicKey(owner!);
      const merchant = new PublicKey(recipient!);
      const payerAta = getAssociatedTokenAddressSync(mint, payer);
      const merchantAta = getAssociatedTokenAddressSync(mint, merchant);

      const [[mintInfo, payerInfo, merchantInfo, walletInfo], ataRent, walletRent] =
        await withTimeout(Promise.all([
          connection.getMultipleAccountsInfo([mint, payerAta, merchantAta, payer]),
          connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE),
          connection.getMinimumBalanceForRentExemption(0),
        ]));

      // Mints carry no symbol, so owner and layout are what can be checked.
      if (!mintInfo?.owner.equals(TOKEN_PROGRAM_ID)) return null;
      const { decimals, isInitialized } = unpackMint(mint, mintInfo);
      if (!isInitialized) return null;

      return {
        decimals,
        balance: payerInfo ? unpackAccount(payerAta, payerInfo).amount : BigInt(0),
        lamports: walletInfo?.lamports ?? 0,
        // The wallet itself must stay above the rent minimum, or the network
        // rejects the transaction even though the fee is covered.
        lamportsNeeded: FEE_LAMPORTS + walletRent + (merchantInfo ? 0 : ataRent),
      };
    },
  });
  const { data, isError, refetch } = query;

  let amountBase: bigint | null = null;
  if (data) {
    try { amountBase = toTokenUnits(amountMinor, currency, data.decimals); } catch { /* below */ }
  }
  const mismatch = data === null || (!!data && amountBase === null);

  const phase: SettlementPhase =
    tx.step === 'settled' ? 'settled'
    : !live || (mismatch && tx.step === 'idle') ? 'blocked'
    : tx.step !== 'idle' ? tx.step
    : !owner ? (connecting ? 'connecting' : 'disconnected')
    : isError && !data ? 'unreachable'
    : !data || amountBase === null ? 'loading'
    : data.balance < amountBase ? 'insufficient'
    : data.lamports < data.lamportsNeeded ? 'no_gas'
    : 'ready';

  const fail = (error: string, hash: string | null = null, uncertain = false) =>
    setTx({ step: 'failed', hash, error, uncertain });

  /** Follows a broadcast transaction to its outcome and records it. */
  const watch = async (sent: Unresolved, raw: Uint8Array | null) => {
    let outcome = await follow(connection, sent, raw, () => mounted.current);
    if (outcome === 'expired') {
      // An RPC node can lag, so confirm expiry before letting them pay again.
      await sleep(5_000);
      outcome = await follow(connection, sent, null, () => mounted.current);
    }
    if (!mounted.current) return;
    const hash = sent.signature;
    if (outcome === 'unknown') {
      return fail(`The payment was sent but the network stopped answering, so its result is unknown. ${CHECK_EXPLORER}`, hash, true);
    }
    unresolved.current = null;
    onAttempt(outcome === 'settled' ? { chain: 'solana', hash, settled: true } : null);
    if (outcome === 'settled') setTx({ step: 'settled', hash, error: null });
    else if (outcome === 'reverted') {
      fail('The network rejected this transaction, so the payment was not made. Only the network fee was charged.', hash);
    } else fail('The transaction expired before the network accepted it, so nothing was sent. You can pay again.');
  };

  const checkAgain = () => {
    const sent = unresolved.current;
    if (!sent || inFlight.current) return;
    inFlight.current = true;
    setTx({ step: 'confirming', hash: sent.signature, error: null });
    void watch(sent, null).finally(() => { inFlight.current = false; });
  };

  // Pick a payment sent before a reload back up, once, on arrival.
  const resumeOnce = useEffectEvent(() => {
    if (unresolved.current) void watch(unresolved.current, null);
  });
  useEffect(() => { resumeOnce(); }, []);

  const send = async () => {
    const payer = publicKey!;

    setTx({ step: 'signing', hash: null, error: null });

    const mint = new PublicKey(mintAddress!);
    const merchant = new PublicKey(recipient!);
    const merchantAta = getAssociatedTokenAddressSync(mint, merchant);

    let pending: Unresolved;
    let raw: Uint8Array | null = null;
    try {
      const { blockhash, lastValidBlockHeight } =
        await withTimeout(connection.getLatestBlockhash('confirmed'));
      const transfer = createTransferCheckedInstruction(
        getAssociatedTokenAddressSync(mint, payer), mint, merchantAta, payer,
        amountBase!, data!.decimals);
      transfer.keys.push({
        pubkey: new PublicKey(paymentReferenceBytes(entityId)), isSigner: false, isWritable: false,
      });
      const transaction = new Transaction({ feePayer: payer, blockhash, lastValidBlockHeight }).add(
        createAssociatedTokenAccountIdempotentInstruction(payer, merchantAta, merchant, mint),
        transfer,
      );

      // Catch a doomed transfer before the wallet prompts for a signature.
      const simulation = await withTimeout(connection.simulateTransaction(
        new VersionedTransaction(transaction.compileMessage()), { sigVerify: false }));
      if (simulation.value.err) {
        return fail('The network would reject this payment, so it was not sent. Check your balance and try again.');
      }

      if (signTransaction) {
        // Sign, then broadcast ourselves: the signature is known before
        // anything is sent, and it goes to the cluster this app is set to
        // rather than whichever one the wallet has selected.
        const signed = await signTransaction(transaction);
        raw = signed.serialize();
        pending = { signature: toBase58(signed.signature!), lastValidBlockHeight };
      } else {
        const signature = await sendTransaction(transaction, connection);
        pending = { signature, lastValidBlockHeight };
      }
    } catch (error) {
      return fail(isRejection(error)
        ? 'You declined the request in your wallet. Nothing was sent.'
        : `The payment could not be prepared: ${messageOf(error)}`);
    }

    unresolved.current = pending;
    onAttempt({
      chain: 'solana', hash: pending.signature, settled: false,
      lastValidBlockHeight: pending.lastValidBlockHeight,
    });
    if (raw) {
      try {
        await withTimeout(connection.sendRawTransaction(raw, { preflightCommitment: 'confirmed' }));
      } catch (error) {
        if (error instanceof SendTransactionError) {
          // Refused at preflight, so it was never broadcast.
          unresolved.current = null;
          onAttempt(null);
          return fail(/blockhash not found/i.test(error.message)
            ? 'The approval took too long and expired. Nothing was sent, so you can try again.'
            : 'The network refused this payment and it was not sent. Try again.');
        }
        // Any other failure is ambiguous: the RPC may have accepted it before
        // the connection dropped. Following the signature resolves it.
      }
    }

    setTx({ step: 'confirming', hash: pending.signature, error: null });
    await watch(pending, raw);
  };

  const pay = () => {
    if (inFlight.current || tx.step === 'settled' || unresolved.current) return;
    if (!live || !publicKey || !data || amountBase === null) return;
    // A retry skips the `ready` phase, so re-check funds here.
    if (data.balance < amountBase || data.lamports < data.lamportsNeeded) {
      setTx(IDLE);
      return;
    }
    inFlight.current = true;
    send()
      .catch(error => {
        const hash = unresolved.current?.signature ?? null;
        setTx({
          step: 'failed', hash, uncertain: hash !== null,
          error: hash ? `Something went wrong after sending. ${CHECK_EXPLORER}` : messageOf(error),
        });
      })
      .finally(() => {
        inFlight.current = false;
        void refetch();
      });
  };

  const connectTo = useCallback((id: string) => {
    if (wallet?.adapter.name === id) {
      // Already selected (a silent reconnect found nothing), so selecting
      // again would do nothing. Ask it to connect directly.
      connect().catch(() => { /* reported through onError */ });
    } else {
      select(id as WalletName);
    }
  }, [wallet, connect, select]);

  return {
    phase,
    blocker: mismatch ? 'token_mismatch' : blocker,
    balanceMinor: data ? fromTokenUnits(data.balance, currency, data.decimals) : null,
    txHash: tx.hash,
    error: tx.error,
    uncertain: tx.step === 'failed' && tx.uncertain,
    connectors: wallets
      .filter(w => w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable)
      .map(w => ({ id: w.adapter.name, name: w.adapter.name, icon: w.adapter.icon })),
    connect: connectTo,
    disconnect: useCallback(() => { disconnect().catch(() => {}); }, [disconnect]),
    // The cluster is fixed by the RPC we send through, not by the wallet.
    switchNetwork: useCallback(() => {}, []),
    pay,
    retry: useCallback(() => { void refetch(); }, [refetch]),
    checkAgain,
    address: owner,
  };
}
