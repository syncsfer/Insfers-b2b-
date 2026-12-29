import { NextResponse } from 'next/server';
import { throttled } from '@/lib/server/auth';
import { hasDatabase } from '@/lib/server/db';
import { clientIp, noDatabase, problem, readJson } from '@/lib/server/http';
import { recordPayment } from '@/lib/server/records';
import { isChain, readHash } from '@/lib/server/validate';

/** A payer's browser reporting the transaction it sent. Checked, not trusted. */
export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const body = await readJson(request);
  const { entityId, chain } = body ?? {};
  if (typeof entityId !== 'string' || !/^(pl|inv)_[A-Za-z0-9]{1,40}$/.test(entityId)) {
    return problem(400, 'Invalid payment');
  }
  const hash = isChain(chain) ? readHash(body?.hash, chain) : null;
  if (!isChain(chain) || !hash) return problem(400, 'Invalid transaction');
  if (await throttled(`pay:${clientIp(request)}`, 120, 10)) return problem(429, 'Too many requests');

  const result = await recordPayment(entityId, chain, hash);
  if (result === 'not_found') return problem(404, 'Not found');
  if (result === 'invalid') return problem(422, 'That transaction did not pay this');
  return NextResponse.json({ status: result }, { status: result === 'pending' ? 202 : 200 });
}
