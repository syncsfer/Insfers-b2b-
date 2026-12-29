import { NextResponse } from 'next/server';
import { throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { clientIp, noDatabase, problem, readJson } from '@/lib/server/http';
import { readPayout } from '@/lib/server/validate';

type Context = { params: Promise<{ id: string }> };
const EMPTY = `coalesce(r.data->>'evm', '') = '' and coalesce(r.data->>'solana', '') = ''`;

/** The link a marketplace seller uses to say where they are paid. */
export async function GET(_: Request, { params }: Context) {
  if (!hasDatabase()) return noDatabase();
  const [row] = await query(
    `select r.data->>'business_name' as "businessName", u.business_name as "platformName", not (${EMPTY}) as done
     from records r join users u on u.id = r.user_id where r.id = $1 and r.kind = 'accounts'`, [(await params).id]);
  return row ? NextResponse.json(row) : problem(404, 'Not found');
}

/** Works once. After that only the marketplace can change it, so an old link cannot redirect payouts. */
export async function POST(request: Request, { params }: Context) {
  if (!hasDatabase()) return noDatabase();
  if (await throttled(`onboard:${clientIp(request)}`, 30, 10)) return problem(429, 'Too many requests');
  const payout = readPayout(await readJson(request));
  if (!payout.evm && !payout.solana) return problem(400, 'Enter a valid wallet address');
  const done = await query(
    `update records r set data = data || $2 where r.id = $1 and r.kind = 'accounts' and ${EMPTY} returning id`,
    [(await params).id, JSON.stringify(payout)]);
  return done.length ? NextResponse.json({ done: true }) : problem(409, 'This link has already been used');
}
