import { NextResponse } from 'next/server';
import { isEmail, problem, readJson, withAccount } from '@/lib/server/http';
import { createSubscription, listSubscriptions } from '@/lib/server/subscriptions';
import { payoutFrom, text } from '@/lib/server/validate';

export const GET = () => withAccount('read', async a => NextResponse.json({ data: await listSubscriptions(a.id) }));

export const POST = (request: Request) => withAccount('sell', async account => {
  const body = await readJson(request);
  if (!isEmail(body?.email)) return problem(400, 'Enter a valid customer email');
  const payout = payoutFrom(account, body.payout);
  if (typeof payout === 'string') return problem(403, payout);
  if (!payout.evm && !payout.solana) return problem(400, 'Enter a wallet to be paid into');
  const result = await createSubscription(account.id, text(body.planId, 60) ?? '', body.email, payout);
  return typeof result === 'string' ? problem(400, result) : NextResponse.json(result, { status: 201 });
});
