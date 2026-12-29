'use client';

import { use, useState } from 'react';
import { Check, Loader2, XCircle } from 'lucide-react';
import { Notice, PublicShell } from '@/components/public-shell';
import { Button, Field, inputClass, useAction } from '@/components/ui/form';
import { api } from '@/lib/api';
import { usePublic } from '@/lib/records';
import { isEvmAddress, isSolanaAddress } from '@/lib/settlement';

/** Where a marketplace seller says which wallets they are paid into. Works once. */
export default function AccountSetupPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { item, loading, failed, refetch } = usePublic<{ businessName: string; platformName: string; done: boolean }>(`accounts/${id}`);
  const [evm, setEvm] = useState('');
  const [solana, setSolana] = useState('');
  const { run, busy } = useAction();
  const evmOk = !evm || isEvmAddress(evm);
  const solanaOk = !solana || isSolanaAddress(solana);

  if (!item) {
    return (
      <PublicShell>
        {loading ? <Loader2 className="mx-auto animate-spin text-gray-300" />
          : <Notice icon={XCircle} title={failed ? 'Could not load this page' : 'Link not found'}>{failed ? 'Check your connection and reload.' : 'Check the link you were sent.'}</Notice>}
      </PublicShell>
    );
  }
  if (item.done) {
    return <PublicShell><Notice icon={Check} tone="green" title="You’re set up">{item.platformName} has your wallet and can pay {item.businessName}. To change it, contact them.</Notice></PublicShell>;
  }
  return (
    <PublicShell>
      <h1 className="text-lg font-semibold text-gray-900">Get paid by {item.platformName}</h1>
      <p className="mb-5 mt-1 text-sm text-gray-500">Enter the wallets that belong to {item.businessName}. One is enough. This link works once, so check them carefully.</p>
      <div className="space-y-4">
        <Field label="Ethereum-style wallet (0x…)" hint="Used on Base, Ethereum, Polygon, Arbitrum and Optimism" error={!evmOk && 'Enter a valid 0x wallet address'}>
          <input className={`${inputClass} font-mono`} value={evm} onChange={e => setEvm(e.target.value.trim())} spellCheck={false} />
        </Field>
        <Field label="Solana wallet" error={!solanaOk && 'Enter a Solana wallet address, not a token account'}>
          <input className={`${inputClass} font-mono`} value={solana} onChange={e => setSolana(e.target.value.trim())} spellCheck={false} />
        </Field>
        <Button className="w-full" busy={busy} disabled={!(evm || solana) || !evmOk || !solanaOk}
          onClick={() => run(async () => { await api(`/api/public/accounts/${id}`, 'POST', { evm, solana }); await refetch(); })}>
          Save my wallets
        </Button>
      </div>
    </PublicShell>
  );
}
