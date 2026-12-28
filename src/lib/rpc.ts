import { fallback, http, type Transport } from 'viem';
import { IS_TESTNET, type EvmChain } from '@/lib/settlement';

/**
 * Test networks lean on free public RPCs that go down without notice, so each
 * has a second provider behind it. Set NEXT_PUBLIC_RPC_* to put your own first.
 * Shared by checkout in the browser and payment verification on the server.
 */
const rpc = (own: string | undefined, ...urls: string[]): Transport =>
  own ? http(own) : fallback(urls.map(u => http(u, { timeout: 8_000 })));

export const TESTNET_TRANSPORTS: Record<EvmChain, Transport> = {
  base: rpc(process.env.NEXT_PUBLIC_RPC_BASE_SEPOLIA,
    'https://sepolia.base.org', 'https://base-sepolia-rpc.publicnode.com'),
  ethereum: rpc(process.env.NEXT_PUBLIC_RPC_SEPOLIA,
    'https://ethereum-sepolia-rpc.publicnode.com', 'https://rpc.sepolia.org'),
  polygon: rpc(process.env.NEXT_PUBLIC_RPC_AMOY,
    'https://polygon-amoy-bor-rpc.publicnode.com', 'https://rpc-amoy.polygon.technology'),
  arbitrum: rpc(process.env.NEXT_PUBLIC_RPC_ARBITRUM_SEPOLIA,
    'https://sepolia-rollup.arbitrum.io/rpc', 'https://arbitrum-sepolia-rpc.publicnode.com'),
  optimism: rpc(process.env.NEXT_PUBLIC_RPC_OP_SEPOLIA,
    'https://sepolia.optimism.io', 'https://optimism-sepolia-rpc.publicnode.com'),
};

export const SOLANA_ENDPOINT =
  process.env.NEXT_PUBLIC_RPC_SOLANA ||
  (IS_TESTNET ? 'https://api.devnet.solana.com' : 'https://api.mainnet-beta.solana.com');
