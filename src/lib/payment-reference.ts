import { hexToBytes, keccak256, stringToHex, type Hex } from 'viem';

/**
 * Ties an on-chain transfer to the link or invoice it pays.
 *
 * Without it, anyone could watch the chain and claim a stranger's payment to
 * the same merchant as settlement of their own invoice. On EVM networks it is
 * appended to the calldata, which token contracts ignore. On Solana it is an
 * extra read-only account, the convention Solana Pay uses.
 */
export function paymentReference(entityId: string): Hex {
  return keccak256(stringToHex(`chain-payments:${entityId}`));
}

export const paymentReferenceBytes = (entityId: string) => hexToBytes(paymentReference(entityId));
