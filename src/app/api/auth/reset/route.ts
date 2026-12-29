import { NextResponse } from 'next/server';
import { hashPassword, throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { spendLink } from '@/lib/server/email-links';
import { clientIp, noDatabase, problem, readJson } from '@/lib/server/http';
import { isPassword, PASSWORD_RULE } from '@/lib/server/validate';

/** Sets a new password from an emailed link, and signs out everywhere. */
export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const body = await readJson(request);
  if (!isPassword(body?.password)) return problem(400, PASSWORD_RULE);
  if (await throttled(`reset:${clientIp(request)}`, 20, 60)) return problem(429, 'Too many attempts. Try again later');
  const userId = await spendLink(body!.token, 'reset');
  if (!userId) return problem(400, 'This link has expired or was already used. Ask for a new one');
  // Opening the link also showed the address is theirs.
  await query('update users set password_hash = $2, email_verified_at = coalesce(email_verified_at, now()) where id = $1',
    [userId, await hashPassword(body!.password as string)]);
  await query('delete from sessions where user_id = $1', [userId]);
  return NextResponse.json({ ok: true });
}
