import 'server-only';
import { CCTP_DOMAINS, type BridgeProgress, type BridgeQuote } from '@/lib/bridge';
import { IS_TESTNET, type EvmChain } from '@/lib/settlement';

/** Circle's public attestation service. No key is needed. */
const API = process.env.CCTP_API_URL
  || (IS_TESTNET ? 'https://iris-api-sandbox.circle.com' : 'https://iris-api.circle.com');

const get = (path: string) => fetch(`${API}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(10_000) });

/** The fee to move `units` (millionths of a USDC) including delivery. */
export async function quote(from: EvmChain, to: EvmChain, units: number): Promise<BridgeQuote> {
  const response = await get(`/v2/burn/USDC/fees/${CCTP_DOMAINS[from]}/${CCTP_DOMAINS[to]}?forward=true`);
  if (!response.ok) throw new Error(`Circle fees: ${response.status}`);
  const fees = await response.json() as { finalityThreshold: number; minimumFee: number; forwardFee?: { med: number } }[];
  // The lower threshold is the fast route. Networks that are fast anyway only list the other.
  const fee = fees.filter(f => f.forwardFee).sort((a, b) => a.finalityThreshold - b.finalityThreshold)[0];
  if (!fee) throw new Error('Circle does not deliver on this route');
  return {
    finality: fee.finalityThreshold,
    maxFee: Math.ceil(units * fee.minimumFee / 10_000) + Math.ceil(fee.forwardFee!.med),
  };
}

export async function progress(from: EvmChain, burnHash: string): Promise<BridgeProgress> {
  const response = await get(`/v2/messages/${CCTP_DOMAINS[from]}?transactionHash=${burnHash}`);
  if (!response.ok) return { state: 'waiting' };
  const { messages } = await response.json() as {
    messages?: { status: string; message: string; attestation: string; forwardState?: string; forwardTxHash?: string; destinationMintTxHash?: string }[];
  };
  const m = messages?.[0];
  if (!m) return { state: 'waiting' };
  if (m.destinationMintTxHash) return { state: 'complete', hash: m.destinationMintTxHash };
  if (m.forwardState === 'COMPLETE' && m.forwardTxHash) return { state: 'complete', hash: m.forwardTxHash };
  if (m.status === 'complete' && m.forwardState === 'FAILED') {
    return { state: 'claimable', message: m.message, attestation: m.attestation };
  }
  return { state: 'waiting' };
}
