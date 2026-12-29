import { parseAbi, type Address } from 'viem';
import { IS_TESTNET, type EvmChain } from '@/lib/settlement';

/**
 * Moving USDC between networks with Circle's CCTP v2: it is burned on one and
 * minted on the other, so there are no wrapped tokens and no liquidity pools.
 *
 * The transfer asks for Circle's Forwarding Service, which submits the mint.
 * The merchant signs only on the network they are sending from.
 *
 * Addresses, domains and calls: developers.circle.com/cctp
 */
export const CCTP_DOMAINS: Record<EvmChain, number> = { ethereum: 0, optimism: 2, arbitrum: 3, base: 6, polygon: 7 };

/** The same on every EVM network offered here. */
export const TOKEN_MESSENGER: Address = IS_TESTNET
  ? '0x8FE6B999Dc680CcFDD5Bf7EB0974218be2542DAA' : '0x28b5a0e9C621a5BadaA536219b3a228C8168cf5d';
export const MESSAGE_TRANSMITTER: Address = IS_TESTNET
  ? '0xE737e5cEBEEBa77EFE34D4aa090756590b1CE275' : '0x81D40F21F12A8F0E3252Bccb954D722d4c464B64';

/** "cctp-forward", version 0, no extra data. */
export const FORWARD_HOOK = '0x636374702d666f72776172640000000000000000000000000000000000000000';

export const tokenMessengerAbi = parseAbi([
  'function depositForBurnWithHook(uint256 amount, uint32 destinationDomain, bytes32 mintRecipient, address burnToken, bytes32 destinationCaller, uint256 maxFee, uint32 minFinalityThreshold, bytes hookData)',
]);
export const messageTransmitterAbi = parseAbi([
  'function receiveMessage(bytes message, bytes attestation) returns (bool)',
]);

/** What Circle charges, in millionths of a USDC, and how final the burn must be first. */
export interface BridgeQuote { maxFee: number; finality: number }

export type BridgeProgress =
  | { state: 'waiting' }
  | { state: 'complete'; hash: string }
  /** Circle did not deliver it, so the recipient's wallet can finish it. */
  | { state: 'claimable'; message: string; attestation: string };
