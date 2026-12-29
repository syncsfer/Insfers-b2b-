import { NextResponse } from 'next/server';
import { throttled } from '@/lib/server/auth';
import { hasDatabase } from '@/lib/server/db';
import { clientIp, noDatabase, problem, readJson } from '@/lib/server/http';
import { claimRefund, publicRefund } from '@/lib/server/transfers';

type Context = { params: Promise<{ id: string }> };

/** A customer's claim link. Whoever holds the link may claim, so ids are unguessable. */
export async function GET(_: Request, { params }: Context) {
  if (!hasDatabase()) return noDatabase();
  const refund = await publicRefund((await params).id);
  return refund ? NextResponse.json(refund) : problem(404, 'Not found');
}

export async function POST(request: Request, { params }: Context) {
  if (!hasDatabase()) return noDatabase();
  if (await throttled(`claim:${clientIp(request)}`, 30, 10)) return problem(429, 'Too many requests');
  const { id } = await params;
  const result = await claimRefund(id, (await readJson(request))?.address);
  if (result === 'bad_address') return problem(400, 'Enter a wallet address for this refund’s network');
  if (result === 'closed') return problem(409, 'This refund can no longer be claimed');
  return NextResponse.json(await publicRefund(id));
}
