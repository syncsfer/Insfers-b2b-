'use client';

import { use, useState } from 'react';
import { encodeFunctionData } from 'viem';
import { Ban, Check, Clock, Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { Faucets } from '@/app/checkout/[sessionId]/live-settlement';
import { PhoneQr } from '@/components/pay-by-phone';
import { EvmWallet } from '@/components/evm-wallet';
import { Notice, PublicShell } from '@/components/public-shell';
import { ChainBadge } from '@/components/ui/chain-badge';
import { CoinBadge } from '@/components/ui/coin-badge';
import { Button, useAction } from '@/components/ui/form';
import { useEvm } from '@/hooks/use-evm';
import { formatAmount } from '@/lib/currencies';
import { holdTerms } from '@/lib/holds';
import { CREATE2_DEPLOYER, HOLDS_ADDRESS, HOLDS_DEPLOY_DATA, holdsAbi } from '@/lib/holds-contract';
import { usePublic } from '@/lib/records';
import { networkLabel } from '@/lib/settlement';
import { formatDate, truncateAddress } from '@/lib/utils';
import type { HoldRecord } from '@/types';

const days = (seconds: number) => (seconds < 86_400 ? `${seconds / 3_600} hour${seconds === 3_600 ? '' : 's'}`
  : `${seconds / 86_400} day${seconds === 86_400 ? '' : 's'}`);

export default function HoldPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { item: hold, loading, failed, refetch } = usePublic<HoldRecord>(`holds/${id}`, 8_000);
  if (!hold) {
    return (
      <PublicShell>
        {loading ? <Loader2 className="mx-auto animate-spin text-gray-300" />
          : <Notice icon={XCircle} title={failed ? 'Could not load this page' : 'Hold not found'}>{failed ? 'Check your connection and reload.' : 'Check the link you were sent, or contact the merchant.'}</Notice>}
      </PublicShell>
    );
  }
  const { currency, merchant_name: merchant } = hold;
  const amount = (minor: number) => `${formatAmount(minor, currency)} ${currency}`;
  const left = hold.amount - hold.captured_amount - hold.released_amount;
  return (
    <PublicShell>
      {hold.status === 'canceled' && <Notice icon={Ban} title="This hold was canceled">Contact {merchant} if you think this is a mistake.</Notice>}
      {hold.status === 'awaiting_deposit' && <Deposit hold={hold} onDone={refetch} />}
      {hold.status === 'active' && (
        <Notice icon={ShieldCheck} tone="green" title={`${amount(left)} is on hold`}>
          {merchant} can take all or part of it until {formatDate(hold.expires_at!)}. After that you can take back whatever is left, from this page.
        </Notice>
      )}
      {hold.status === 'expired' && <Reclaim hold={hold} amount={amount(left)} onDone={refetch} />}
      {(hold.status === 'captured' || hold.status === 'released') && (
        <Notice icon={Check} tone="green" title="This hold is finished">
          {merchant} took {amount(hold.captured_amount)}, and {amount(hold.released_amount)} went back to {truncateAddress(hold.from_address ?? '')}.
        </Notice>
      )}
    </PublicShell>
  );
}

function Deposit({ hold, onDone }: { hold: HoldRecord; onDone: () => void }) {
  const { send, approve, hasCode } = useEvm();
  const { run, busy } = useAction();
  const [step, setStep] = useState('');
  const { chain, currency, merchant_name: merchant } = hold;
  const amount = `${formatAmount(hold.amount, currency)} ${currency}`;

  const submit = async () => {
    await run(async () => {
      const { args, token, units } = holdTerms(hold);
      if (!await hasCode(chain, HOLDS_ADDRESS)) {
        setStep('Confirm in your wallet: setting up escrow on this network. This happens once, and you pay only the network fee.');
        await send(chain, CREATE2_DEPLOYER, HOLDS_DEPLOY_DATA);
      }
      setStep(`Confirm in your wallet: allow the escrow to take exactly ${amount}.`);
      await approve(chain, token, HOLDS_ADDRESS, units);
      setStep('Confirm in your wallet: pay into escrow.');
      await send(chain, HOLDS_ADDRESS, encodeFunctionData({ abi: holdsAbi, functionName: 'open', args }));
      setStep('');
    }, 'Paid into escrow');
    setStep('');
    onDone();
  };

  return (
    <div>
      <div className="mb-6 text-center">
        <h1 className="text-lg font-semibold text-gray-900">{merchant} asks for a hold</h1>
        {hold.memo && <p className="mt-1 text-sm text-gray-500">{hold.memo}</p>}
        <p className="mt-3 text-3xl font-bold text-gray-900">{formatAmount(hold.amount, currency)}</p>
        <div className="mt-2 flex justify-center gap-2"><CoinBadge currency={currency} showName /><ChainBadge chain={chain} /></div>
      </div>
      <div className="mb-5 flex gap-2.5 rounded-xl border border-blue-200 bg-blue-50 p-4 text-[13px] text-blue-900">
        <Clock size={15} className="mt-0.5 shrink-0" />
        <p>
          Your money goes into an escrow contract on {networkLabel(chain)}, not to {merchant}. They have {days(hold.duration)} to
          take all or part of it. After that, you can take back the rest from this page. Neither side can move it anywhere else.
        </p>
      </div>
      <EvmWallet>
        <Button className="w-full" busy={busy} onClick={submit}>Put {amount} on hold</Button>
      </EvmWallet>
      {!busy && <PhoneQr className="mt-5" />}
      {step && <p className="mt-3 text-center text-sm text-gray-600">{step}</p>}
      <Faucets chain={chain} />
    </div>
  );
}

function Reclaim({ hold, amount, onDone }: { hold: HoldRecord; amount: string; onDone: () => void }) {
  const { send } = useEvm();
  const { run, busy } = useAction();
  return (
    <div className="space-y-5">
      <Notice icon={Clock} title={`${amount} can go back to you`}>
        {hold.merchant_name} did not take it in time. It returns to the wallet that paid, {truncateAddress(hold.from_address ?? '')}.
      </Notice>
      <EvmWallet>
        <Button className="w-full" busy={busy} onClick={async () => {
          const data = encodeFunctionData({ abi: holdsAbi, functionName: 'release', args: [holdTerms(hold).id] });
          await run(() => send(hold.chain, HOLDS_ADDRESS, data), 'Money returned');
          onDone();
        }}>Take back {amount}</Button>
      </EvmWallet>
    </div>
  );
}
