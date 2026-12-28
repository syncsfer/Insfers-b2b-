import 'server-only';
import {
  createPublicClient, http, isAddressEqual, parseEventLogs, TransactionReceiptNotFoundError,
  type Address, type Chain as ViemChain, type Hash,
} from 'viem';
import {
  arbitrum, arbitrumSepolia, base, baseSepolia, mainnet, optimism, optimismSepolia,
  polygon, polygonAmoy, sepolia,
} from 'viem/chains';
import { Connection, PublicKey } from '@solana/web3.js';
import { usdcAbi } from '@/lib/contracts';
import { paymentReference, paymentReferenceBytes } from '@/lib/payment-reference';
import { SOLANA_ENDPOINT, TESTNET_TRANSPORTS } from '@/lib/rpc';
import { fromTokenUnits, IS_TESTNET, payoutFor, tokenAddressFor, type EvmChain } from '@/lib/settlement';
import type { Chain, Currency, PayoutAddresses } from '@/types';

export type Verdict =
  | { status: 'paid'; amount: number; from: string; to: string; at: Date }
  /** Not on-chain yet, or the network could not be asked. Worth another look. */
  | { status: 'pending' }
  /** Final, and not a payment for this. */
  | { status: 'invalid' };

const INVALID: Verdict = { status: 'invalid' };

const VIEM_CHAINS: Record<EvmChain, ViemChain> = IS_TESTNET
  ? { base: baseSepolia, ethereum: sepolia, polygon: polygonAmoy, arbitrum: arbitrumSepolia, optimism: optimismSepolia }
  : { base, ethereum: mainnet, polygon, arbitrum, optimism };

interface Claim {
  entityId: string;
  chain: Chain;
  hash: string;
  currency: Currency;
  payout: PayoutAddresses;
}

/**
 * Asks the network itself whether a transaction paid this merchant for this
 * link or invoice. Nothing the payer's browser says is taken on trust: the
 * amount, sender and time recorded all come from the chain.
 */
export async function verifyPayment(claim: Claim): Promise<Verdict> {
  const token = tokenAddressFor(claim.currency, claim.chain);
  const recipient = payoutFor(claim.payout, claim.chain);
  if (!token || !recipient) return INVALID;
  try {
    const { chain } = claim;
    return chain === 'solana'
      ? await verifySolana(claim, token, recipient)
      : await verifyEvm({ ...claim, chain }, token as Address, recipient as Address);
  } catch (error) {
    console.warn('[verify-payment]', claim.chain, error instanceof Error ? error.message.split('\n')[0] : error);
    return { status: 'pending' };
  }
}

async function verifyEvm(
  claim: Claim & { chain: EvmChain }, token: Address, recipient: Address,
): Promise<Verdict> {
  const client = createPublicClient({
    chain: VIEM_CHAINS[claim.chain],
    transport: IS_TESTNET ? TESTNET_TRANSPORTS[claim.chain] : http(),
  });
  const hash = claim.hash as Hash;
  let receipt;
  try {
    receipt = await client.getTransactionReceipt({ hash });
  } catch (error) {
    if (error instanceof TransactionReceiptNotFoundError) return { status: 'pending' };
    throw error;
  }
  if (receipt.status !== 'success') return INVALID;

  const transfer = parseEventLogs({ abi: usdcAbi, eventName: 'Transfer', logs: receipt.logs })
    .find(l => isAddressEqual(l.address, token) && isAddressEqual(l.args.to, recipient));
  if (!transfer) return INVALID;

  const [tx, decimals, block] = await Promise.all([
    client.getTransaction({ hash }),
    client.readContract({ abi: usdcAbi, address: token, functionName: 'decimals' }),
    client.getBlock({ blockNumber: receipt.blockNumber }),
  ]);
  // Contained rather than trailing: smart wallets wrap the call in their own.
  if (!tx.input.toLowerCase().includes(paymentReference(claim.entityId).slice(2))) return INVALID;

  const amount = fromTokenUnits(transfer.args.value, claim.currency, Number(decimals));
  if (amount <= 0) return INVALID;
  return {
    status: 'paid', amount, from: transfer.args.from, to: recipient,
    at: new Date(Number(block.timestamp) * 1000),
  };
}

async function verifySolana(claim: Claim, mint: string, recipient: string): Promise<Verdict> {
  const connection = new Connection(SOLANA_ENDPOINT, 'confirmed');
  const tx = await connection.getTransaction(claim.hash, {
    commitment: 'confirmed', maxSupportedTransactionVersion: 0,
  });
  if (!tx?.meta) return { status: 'pending' };
  if (tx.meta.err) return INVALID;

  const keys = tx.transaction.message.staticAccountKeys;
  const reference = new PublicKey(paymentReferenceBytes(claim.entityId));
  if (!keys.some(k => k.equals(reference))) return INVALID;

  const held = (side: typeof tx.meta.postTokenBalances) => {
    const row = side?.find(b => b.mint === mint && b.owner === recipient);
    return { units: BigInt(row?.uiTokenAmount.amount ?? '0'), decimals: row?.uiTokenAmount.decimals };
  };
  const after = held(tx.meta.postTokenBalances);
  if (after.decimals === undefined) return INVALID;
  const amount = fromTokenUnits(
    after.units - held(tx.meta.preTokenBalances).units, claim.currency, after.decimals);
  if (amount <= 0) return INVALID;
  return {
    status: 'paid', amount, from: keys[0].toBase58(), to: recipient,
    at: tx.blockTime ? new Date(tx.blockTime * 1000) : new Date(),
  };
}
