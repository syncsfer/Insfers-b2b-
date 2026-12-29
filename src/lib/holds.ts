import { encodeAbiParameters, keccak256, type Address, type Hex } from 'viem';
import { paymentReference } from '@/lib/payment-reference';
import { HOLD_TOKEN_DECIMALS } from '@/lib/holds-contract';
import { tokenAddressFor, toTokenUnits } from '@/lib/settlement';
import type { HoldRecord } from '@/types';

/** A hold's terms exactly as the escrow contract takes them, and the id it gives them. */
export function holdTerms(h: Pick<HoldRecord, 'id' | 'chain' | 'currency' | 'amount' | 'merchant_address' | 'duration'>) {
  const args: readonly [Hex, Address, Address, bigint, bigint] = [
    paymentReference(h.id), h.merchant_address as Address, tokenAddressFor(h.currency, h.chain) as Address,
    toTokenUnits(h.amount, h.currency, HOLD_TOKEN_DECIMALS), BigInt(h.duration),
  ];
  const id = keccak256(encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'uint64' }], args));
  return { args, id, token: args[2], units: args[3] };
}
