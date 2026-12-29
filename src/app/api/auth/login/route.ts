import { NextResponse } from 'next/server';
import { businessesOf, checkPassword, startSession, throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { clientIp, isEmail, noDatabase, problem, readJson } from '@/lib/server/http';
import { spendCode } from '@/lib/server/totp';

export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const body = await readJson(request);
  if (!body || !isEmail(body.email) || typeof body.password !== 'string' || body.password.length > 200) {
    return problem(400, 'Please enter your email and password');
  }
  const email = body.email.toLowerCase();
  if (await throttled(`login:${clientIp(request)}:${email}`, 10, 15)) {
    return problem(429, 'Too many attempts. Wait 15 minutes and try again');
  }
  const [user] = await query<{ id: string; password_hash: string; member_only: boolean; two_factor: boolean }>(
    'select id, password_hash, member_only, totp_secret is not null as two_factor from users where email = $1', [email]);
  if (!await checkPassword(body.password, user?.password_hash)) return problem(401, 'Wrong email or password');
  if (user.two_factor) {
    if (!body.code) return NextResponse.json({ twoFactor: true });
    if (await throttled(`2fa:${user.id}`, 15, 15)) return problem(429, 'Too many attempts. Wait 15 minutes and try again');
    if (!await spendCode(user.id, String(body.code))) return problem(401, 'That code is not right, or was already used');
  }
  const [business] = await businessesOf(user.id);
  if (!business) return problem(403, 'You no longer have access to a business here. Ask its owner to invite you again');
  await startSession(user.id, business.id === user.id ? null : business.id);
  return NextResponse.json({ id: user.id });
}
