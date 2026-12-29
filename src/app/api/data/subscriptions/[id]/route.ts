import { NextResponse } from 'next/server';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { setSubscriptionStatus } from '@/lib/server/subscriptions';

export const PATCH = (request: Request, { params }: { params: Promise<{ id: string }> }) => withAccount('sell', async account => {
  const status = (await readJson(request))?.status;
  if (status !== 'active' && status !== 'paused' && status !== 'canceled') return problem(400, 'Unknown status');
  return await setSubscriptionStatus(account.id, (await params).id, status)
    ? NextResponse.json({ status }) : problem(404, 'Not found');
});
