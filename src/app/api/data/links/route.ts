import { NextResponse } from 'next/server';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { createLink, listLinks } from '@/lib/server/records';
import { isAmount, isCurrency, readChains, payoutFrom, text } from '@/lib/server/validate';

export const GET = () => withAccount('read', async a => NextResponse.json({ data: await listLinks(a.id) }));

export const POST = (request: Request) => withAccount('sell', async account => {
  const body = await readJson(request);
  const name = text(body?.name, 120);
  if (!body || !name) return problem(400, 'Enter a name');
  if (body.amount !== null && !isAmount(body.amount)) return problem(400, 'Enter an amount above zero');
  if (!isCurrency(body.currency)) return problem(400, 'Unknown currency');
  const payout = payoutFrom(account, body.payout);
  if (typeof payout === 'string') return problem(403, payout);
  const chains = readChains(body.chains, body.currency, payout);
  if (!chains) return problem(400, 'Choose networks and enter a valid payout wallet for each');
  const id = await createLink(account.id, { name, amount: body.amount, currency: body.currency, chains, payout });
  return NextResponse.json({ id }, { status: 201 });
});
