import { NextResponse } from 'next/server';
import { throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { spendLink } from '@/lib/server/email-links';
import { clientIp, noDatabase, problem, readJson } from '@/lib/server/http';

/** Confirms an email address from the link sent to it. */
export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  if (await throttled(`verified:${clientIp(request)}`, 30, 60)) return problem(429, 'Too many attempts. Try again later');
  const userId = await spendLink((await readJson(request))?.token, 'verify');
  if (!userId) return problem(400, 'This link has expired or was already used');
  await query('update users set email_verified_at = now() where id = $1', [userId]);
  return NextResponse.json({ ok: true });
}
