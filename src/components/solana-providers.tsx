'use client';

import type { ReactNode } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import type { WalletAdapter, WalletError } from '@solana/wallet-adapter-base';
import { SOLANA_ENDPOINT } from '@/lib/rpc';

const CONNECTION = { commitment: 'confirmed' } as const;
/** Phantom, Solflare, Backpack and others announce themselves via Wallet Standard. */
const WALLETS: WalletAdapter[] = [];

/** A declined prompt is routine; the default handler logs it as an error. */
const onError = (error: WalletError) => console.debug('[solana wallet]', error.name, error.message);

export function SolanaProviders({ children }: { children: ReactNode }) {
  return (
    <ConnectionProvider endpoint={SOLANA_ENDPOINT} config={CONNECTION}>
      {/* autoConnect is also what makes select() connect in a single click. */}
      <WalletProvider wallets={WALLETS} autoConnect onError={onError}>
        {children}
      </WalletProvider>
    </ConnectionProvider>
  );
}
