import { after, NextResponse } from 'next/server';
import { isEmail, problem, readJson, withAccount } from '@/lib/server/http';
import { createTransfer, listTransfers, recheckTransfers } from '@/lib/server/transfers';
import { isAmount, isChain, isCurrency, text } from '@/lib/server/validate';

export const GET = () => withAccount('read', async account => {
  after(() => recheckTransfers(account.id).catch(e => console.error('[transfers]', e)));
  return NextResponse.json({ data: await listTransfers(account.id) });
});

/** Saves a transfer for the merchant to sign. Nothing moves until they do. */
export const POST = (request: Request) => withAccount('money', async account => {
  const b = await readJson(request);
  const kind = b?.kind;
  if (!b || (kind !== 'send' && kind !== 'refund' && kind !== 'payout')) return problem(400, 'Invalid transfer');
  if (!isAmount(b.amount)) return problem(400, 'Enter an amount above zero');
  const result = await createTransfer(account.id, {
    kind, amount: b.amount, to: b.to, label: text(b.label, 120), memo: text(b.memo, 300),
    chain: isChain(b.chain) ? b.chain : undefined, currency: isCurrency(b.currency) ? b.currency : undefined,
    paymentId: text(b.paymentId, 60), accountId: text(b.accountId, 60),
    method: b.method === 'claimable' ? 'claimable' : 'direct', email: isEmail(b.email) ? b.email : null,
  });
  return typeof result === 'string' ? problem(400, result) : NextResponse.json({ transfer: result }, { status: 201 });
});
