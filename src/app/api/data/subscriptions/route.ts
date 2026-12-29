import { NextResponse } from 'next/server';
import { isEmail, problem, readJson, withAccount } from '@/lib/server/http';
import { createSubscription, listSubscriptions } from '@/lib/server/subscriptions';
import { readPayout, text } from '@/lib/server/validate';

export const GET = () => withAccount(async a => NextResponse.json({ data: await listSubscriptions(a.id) }));

export const POST = (request: Request) => withAccount(async account => {
  const body = await readJson(request);
  if (!isEmail(body?.email)) return problem(400, 'Enter a valid customer email');
  const payout = readPayout(body.payout);
  if (!payout.evm && !payout.solana) return problem(400, 'Enter a wallet to be paid into');
  const result = await createSubscription(account.id, text(body.planId, 60) ?? '', body.email, payout);
  return typeof result === 'string' ? problem(400, result) : NextResponse.json(result, { status: 201 });
});
