'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { encodeFunctionData, pad, zeroHash, type Address, type Hex } from 'viem';
import { ArrowRight, Check, ExternalLink, Loader2 } from 'lucide-react';
import { EvmWallet } from '@/components/evm-wallet';
import { Button, ChainPicker, Empty, Field, inputClass, PageHeader, parseMinor, useAction } from '@/components/ui/form';
import { Unconfirmed, useEvm } from '@/hooks/use-evm';
import { api } from '@/lib/api';
import {
  FORWARD_HOOK, MESSAGE_TRANSMITTER, messageTransmitterAbi, TOKEN_MESSENGER, tokenMessengerAbi,
  type BridgeProgress, type BridgeQuote,
} from '@/lib/bridge';
import { formatAmount } from '@/lib/currencies';
import { usePayoutAddresses } from '@/lib/payout-addresses';
import { useRecords } from '@/lib/records';
import { CHAIN_IDS, explorerTxUrl, isEvmAddress, networkLabel, tokenAddressFor, type EvmChain } from '@/lib/settlement';
import { CCTP_DOMAINS } from '@/lib/bridge';
import { formatRelativeTime, truncateAddress } from '@/lib/utils';

interface Bridge {
  id: string; from: EvmChain; to: EvmChain; amount: number; recipient: string;
  burn_hash: string; mint_hash: string | null; created_at: string;
}
const CHAINS = Object.keys(CHAIN_IDS) as EvmChain[];
/** Cents to millionths of a USDC, which is what the contracts count in. */
const UNITS = 10_000;
const fee = (units: number) => `${(units / 1_000_000).toFixed(4)} USDC`;

export default function BridgePage() {
  const bridges = useRecords<Bridge>('bridges', []);
  return (
    <div>
      <PageHeader title="Bridge USDC" description="Move your own USDC between networks. It is burned on one and issued on the other by Circle, never wrapped." />
      {!bridges.real && !bridges.loading ? (
        <Empty title="Sign in to an account to bridge">A transfer takes a few minutes to arrive, so its progress has to be saved.</Empty>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <BridgeForm onBurned={b => bridges.add(b)} />
          <div className="rounded-xl border border-gray-200 bg-white">
            <h2 className="border-b border-gray-100 px-5 py-3 text-sm font-semibold text-gray-900">Your transfers</h2>
            {bridges.items.length === 0 && <p className="px-5 py-8 text-sm text-gray-500">{bridges.error ?? (bridges.loading ? 'Loading…' : 'Nothing bridged yet')}</p>}
            {bridges.items.map(b => <BridgeRow key={b.id} bridge={b} onMinted={hash => bridges.update(b.id, { mint_hash: hash })} />)}
          </div>
        </div>
      )}
    </div>
  );
}

function BridgeForm({ onBurned }: { onBurned: (b: Omit<Bridge, 'id' | 'created_at'>) => Promise<unknown> }) {
  const { address, send, approve } = useEvm();
  const { payout } = usePayoutAddresses();
  const [from, setFrom] = useState<EvmChain>('ethereum');
  const [to, setTo] = useState<EvmChain>('base');
  const [amount, setAmount] = useState('');
  const [typed, setTyped] = useState<string | null>(null);
  const [step, setStep] = useState('');
  const { run, busy } = useAction();
  const recipient = typed ?? (payout.evm || address || '');
  const minor = parseMinor(amount, 100);
  const units = minor > 0 ? minor * UNITS : 0;

  const quote = useQuery({
    queryKey: ['bridge-quote', from, to, units],
    enabled: units > 0 && from !== to,
    staleTime: 30_000,
    retry: 1,
    queryFn: () => api<BridgeQuote>(`/api/data/bridge-status?from=${from}&to=${to}&units=${units}`),
  });
  const total = units + (quote.data?.maxFee ?? 0);

  const submit = () => run(async () => {
    const { maxFee, finality } = quote.data!;
    const token = tokenAddressFor('USDC', from) as Address;
    setStep('Confirm in your wallet: allow Circle’s contract to take this amount.');
    await approve(from, token, TOKEN_MESSENGER, BigInt(total));
    setStep('Confirm in your wallet: send.');
    try {
      await send(from, TOKEN_MESSENGER, encodeFunctionData({
        abi: tokenMessengerAbi, functionName: 'depositForBurnWithHook',
        args: [BigInt(total), CCTP_DOMAINS[to], pad(recipient as Address), token, zeroHash, BigInt(maxFee), finality, FORWARD_HOOK],
      }), async hash => {
        setStep('Sent. Saving it and waiting for the network…');
        // Saved before it confirms, so closing the page now loses nothing.
        await onBurned({ from, to, amount: minor, recipient, burn_hash: hash, mint_hash: null });
      });
      setAmount('');
    } catch (error) {
      if (error instanceof Unconfirmed) setAmount('');
      throw error;
    }
  }, 'Sent. It arrives on its own, usually within a few minutes.').finally(() => setStep(''));

  return (
    <div className="space-y-5 rounded-xl border border-gray-200 bg-white p-6">
      <div><p className="mb-1.5 text-sm font-medium text-gray-700">From</p>
        <ChainPicker chains={CHAINS} value={from} onChange={c => { if (c === to) setTo(from); setFrom(c as EvmChain); }} /></div>
      <div><p className="mb-1.5 text-sm font-medium text-gray-700">To</p>
        <ChainPicker chains={CHAINS.filter(c => c !== from)} value={to} onChange={c => setTo(c as EvmChain)} /></div>
      <Field label="Amount to arrive (USDC)">
        <input className={inputClass} type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} placeholder="0.00" disabled={busy} />
      </Field>
      <Field label="Wallet it arrives in" error={recipient && !isEvmAddress(recipient) && 'Enter a valid 0x wallet address'}>
        <input className={`${inputClass} font-mono`} value={recipient} onChange={e => setTyped(e.target.value.trim())} spellCheck={false} disabled={busy} />
      </Field>
      {units > 0 && (
        <div className="space-y-1.5 rounded-lg bg-gray-50 p-4 text-sm">
          {quote.data ? <>
            <p className="flex justify-between"><span className="text-gray-500">Circle’s fee, at most</span><span>{fee(quote.data.maxFee)}</span></p>
            <p className="flex justify-between font-semibold"><span>Leaves your wallet</span><span>{fee(total)}</span></p>
            <p className="text-xs text-gray-500">You also pay the network fee on {networkLabel(from)}. Nothing to pay on {networkLabel(to)}.</p>
          </> : quote.isError
            ? <p className="text-red-600">{quote.error.message} <button className="font-medium underline" onClick={() => quote.refetch()}>Retry</button></p>
            : <p className="text-gray-500">Getting Circle’s fee…</p>}
        </div>
      )}
      <EvmWallet>
        <Button className="w-full" busy={busy} disabled={!quote.data || !isEvmAddress(recipient)} onClick={submit}>
          Bridge {minor > 0 && `${formatAmount(minor, 'USDC')} USDC`} <ArrowRight size={15} />
        </Button>
      </EvmWallet>
      {step && <p className="text-center text-sm text-gray-600">{step}</p>}
    </div>
  );
}

function BridgeRow({ bridge: b, onMinted }: { bridge: Bridge; onMinted: (hash: string) => Promise<void> }) {
  const { send } = useEvm();
  const { run, busy } = useAction();
  const [finishing, setFinishing] = useState(false);
  const progress = useQuery({
    queryKey: ['bridge-progress', b.id],
    enabled: !b.mint_hash,
    refetchInterval: 8_000,
    queryFn: () => api<BridgeProgress>(`/api/data/bridge-status?id=${b.id}`),
  }).data;
  const minted = b.mint_hash ?? (progress?.state === 'complete' ? progress.hash : null);

  return (
    <div className="space-y-2 border-b border-gray-50 px-5 py-4 last:border-0">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold text-gray-900">{formatAmount(b.amount, 'USDC')} USDC</span>
        <span className="text-xs text-gray-400">{formatRelativeTime(b.created_at)}</span>
      </div>
      <p className="text-xs text-gray-500">{networkLabel(b.from)} to {networkLabel(b.to)}, {truncateAddress(b.recipient)}</p>
      <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
        {minted ? <span className="flex items-center gap-1 text-green-600"><Check size={13} /> Arrived</span>
          : progress?.state === 'claimable' ? <button className="text-blue-600" onClick={() => setFinishing(true)}>Finish it from your wallet</button>
          : <span className="flex items-center gap-1 text-amber-600"><Loader2 size={13} className="animate-spin" /> On its way</span>}
        <a className="flex items-center gap-1 text-blue-600" href={explorerTxUrl(b.from, b.burn_hash)} target="_blank" rel="noopener noreferrer">Sent <ExternalLink size={11} /></a>
        {minted && <a className="flex items-center gap-1 text-blue-600" href={explorerTxUrl(b.to, minted)} target="_blank" rel="noopener noreferrer">Received <ExternalLink size={11} /></a>}
      </div>
      {finishing && !minted && progress?.state === 'claimable' && (
        <div className="rounded-lg bg-gray-50 p-3">
          <p className="mb-2 text-xs text-gray-600">Circle did not deliver this one. You can, for a network fee on {networkLabel(b.to)}. The USDC still goes to {truncateAddress(b.recipient)}.</p>
          <EvmWallet>
            <Button small busy={busy} onClick={() => run(async () => {
              await onMinted(await send(b.to, MESSAGE_TRANSMITTER, encodeFunctionData({
                abi: messageTransmitterAbi, functionName: 'receiveMessage', args: [progress.message as Hex, progress.attestation as Hex],
              })));
            }, 'Arrived')}>Finish transfer</Button>
          </EvmWallet>
        </div>
      )}
    </div>
  );
}
