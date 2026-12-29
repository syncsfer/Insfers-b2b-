import { NextResponse } from 'next/server';
import { isEmail, problem, readJson, withAccount } from '@/lib/server/http';
import { createInvoice, listInvoices } from '@/lib/server/records';
import { billDue } from '@/lib/server/subscriptions';
import { payableChains } from '@/lib/settlement';
import { isAmount, isCurrency, readItems, payoutFrom, text } from '@/lib/server/validate';

export const GET = () => withAccount('read', async account => {
  await billDue(account.id);
  return NextResponse.json({ data: await listInvoices(account.id) });
});

export const POST = (request: Request) => withAccount('sell', async account => {
  const body = await readJson(request);
  if (!body || !isEmail(body.customerEmail)) return problem(400, 'Enter a valid customer email');
  if (!isCurrency(body.currency)) return problem(400, 'Unknown currency');
  const items = readItems(body.items);
  const amount = items?.reduce((sum, i) => sum + i.amount, 0);
  if (!items || !isAmount(amount)) return problem(400, 'Add at least one line item');
  const payout = payoutFrom(account, body.payout);
  if (typeof payout === 'string') return problem(403, payout);
  if (!payableChains(body.currency, payout).length) return problem(400, 'Enter a wallet to be paid into');
  const dueDate = new Date(String(body.dueDate));
  if (Number.isNaN(dueDate.getTime())) return problem(400, 'Enter a valid due date');
  const id = await createInvoice(account.id, {
    customerEmail: body.customerEmail, amount, currency: body.currency, items, payout, dueDate,
    status: body.status === 'draft' ? 'draft' : 'sent', memo: text(body.memo, 1000),
  });
  return NextResponse.json({ id }, { status: 201 });
});
