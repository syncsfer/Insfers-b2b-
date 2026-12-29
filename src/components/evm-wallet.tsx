'use client';

import type { ReactNode } from 'react';
import { Wallet } from 'lucide-react';
import { OpenInWallet } from '@/components/pay-by-phone';
import { Button, useAction } from '@/components/ui/form';
import { useEvm } from '@/hooks/use-evm';
import { truncateAddress } from '@/lib/utils';

/** Shows `children` once the right wallet is connected, and offers to connect it until then. */
export function EvmWallet({ mustBe, children }: { mustBe?: string; children: ReactNode }) {
  const { address, connectors, connectAsync, disconnect } = useEvm();
  const { run } = useAction();
  if (!address) {
    return connectors.length === 0
      ? (
        <>
          <p className="text-center text-sm text-gray-500 pointer-coarse:hidden">No wallet found in this browser. Install one such as MetaMask, then reload.</p>
          <OpenInWallet chain="base" />
        </>
      )
      : (
        <div className="space-y-2">
          {connectors.map(connector => (
            <Button key={connector.uid} className="w-full" icon={Wallet} onClick={() => run(() => connectAsync({ connector }))}>
              Connect {connector.name === 'Injected' ? 'wallet' : connector.name}
            </Button>
          ))}
        </div>
      );
  }
  const wrong = mustBe && mustBe.toLowerCase() !== address.toLowerCase();
  return (
    <div className="space-y-3">
      {wrong
        ? <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Only the wallet {truncateAddress(mustBe)} can do this. Switch to it in your wallet.</p>
        : children}
      <p className="flex justify-between text-xs text-gray-400">
        <span className="font-mono">{truncateAddress(address)}</span>
        <button onClick={() => disconnect({})} className="hover:text-gray-600">Disconnect</button>
      </p>
    </div>
  );
}
