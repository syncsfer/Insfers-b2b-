import { http, createConfig } from 'wagmi';
import { injected } from 'wagmi/connectors';
import {
  base, mainnet, polygon, arbitrum, optimism,
  baseSepolia, sepolia, polygonAmoy, arbitrumSepolia, optimismSepolia,
} from 'wagmi/chains';
import { defineChain } from 'viem';
import { TESTNET_TRANSPORTS } from '@/lib/rpc';

// ---------------------------------------------------------------------------
// Arc Testnet -- Custom Chain Definition
// ---------------------------------------------------------------------------
// Arc Testnet is the primary development chain for Chain Payments.
// USDC is the native gas token (6 decimals).
// ---------------------------------------------------------------------------

export const arcTestnet = defineChain({
  id: 1637,
  name: 'Arc Testnet',
  nativeCurrency: {
    name: 'USDC',
    symbol: 'USDC',
    decimals: 6,
  },
  rpcUrls: {
    default: {
      http: ['https://rpc.testnet.arc.network'],
    },
  },
  blockExplorers: {
    default: {
      name: 'ArcScan',
      url: 'https://testnet.arcscan.app',
    },
  },
  testnet: true,
});

// ---------------------------------------------------------------------------
// Wagmi Configuration
// ---------------------------------------------------------------------------
// Defines the supported chains and their HTTP transports.
// In production, replace public RPC URLs with dedicated provider endpoints
// (Alchemy, Infura, QuickNode, etc.) for reliability and rate-limit headroom.
// ---------------------------------------------------------------------------

export const config = createConfig({
  // State is read after hydration, so server and client markup agree.
  ssr: true,
  // Each read goes to the contract it names, not through a shared multicall.
  batch: { multicall: false },
  // Wallets that announce themselves are found automatically; this covers
  // in-app wallet browsers that only expose window.ethereum.
  connectors: [injected()],
  // Both mainnets and testnets are registered so a wallet can be switched to
  // whichever NEXT_PUBLIC_CHAIN_ENV selects without rebuilding the config.
  chains: [
    arcTestnet,
    base, mainnet, polygon, arbitrum, optimism,
    baseSepolia, sepolia, polygonAmoy, arbitrumSepolia, optimismSepolia,
  ],
  transports: {
    [arcTestnet.id]: http('https://rpc.testnet.arc.network'),
    [base.id]: http(),
    [mainnet.id]: http(),
    [polygon.id]: http(),
    [arbitrum.id]: http(),
    [optimism.id]: http(),
    [baseSepolia.id]: TESTNET_TRANSPORTS.base,
    [sepolia.id]: TESTNET_TRANSPORTS.ethereum,
    [polygonAmoy.id]: TESTNET_TRANSPORTS.polygon,
    [arbitrumSepolia.id]: TESTNET_TRANSPORTS.arbitrum,
    [optimismSepolia.id]: TESTNET_TRANSPORTS.optimism,
  },
});

// ---------------------------------------------------------------------------
// Supported chain metadata (for UI display)
// ---------------------------------------------------------------------------

export const SUPPORTED_CHAINS = [
  {
    id: arcTestnet.id,
    name: 'Arc Testnet',
    shortName: 'arc',
    isTestnet: true,
  },
  {
    id: base.id,
    name: 'Base',
    shortName: 'base',
    isTestnet: false,
  },
  {
    id: mainnet.id,
    name: 'Ethereum',
    shortName: 'ethereum',
    isTestnet: false,
  },
  {
    id: polygon.id,
    name: 'Polygon',
    shortName: 'polygon',
    isTestnet: false,
  },
  {
    id: arbitrum.id,
    name: 'Arbitrum',
    shortName: 'arbitrum',
    isTestnet: false,
  },
  {
    id: optimism.id,
    name: 'Optimism',
    shortName: 'optimism',
    isTestnet: false,
  },
] as const;

// Re-export chain objects for convenient access
export { base, mainnet, polygon, arbitrum, optimism };
export { baseSepolia, sepolia, polygonAmoy, arbitrumSepolia, optimismSepolia };
