import { NextResponse } from 'next/server';
import { checkPassword, startSession, throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { clientIp, isEmail, noDatabase, problem, readJson } from '@/lib/server/http';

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
  const [user] = await query<{ id: string; password_hash: string }>(
    'select id, password_hash from users where email = $1', [email]);
  if (!await checkPassword(body.password, user?.password_hash)) return problem(401, 'Wrong email or password');
  await startSession(user.id);
  return NextResponse.json({ id: user.id });
}
