import { NextResponse } from 'next/server';
import { hasDatabase } from '@/lib/server/db';
import { noDatabase, problem } from '@/lib/server/http';
import { publicSubscription } from '@/lib/server/subscriptions';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasDatabase()) return noDatabase();
  const subscription = await publicSubscription((await params).id);
  return subscription ? NextResponse.json(subscription) : problem(404, 'Not found');
}
