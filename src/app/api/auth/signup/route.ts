import { NextResponse } from 'next/server';
import { hashPassword, newServerId, startSession, throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { sendLink } from '@/lib/server/email-links';
import { clientIp, isEmail, later, noDatabase, problem, readJson } from '@/lib/server/http';
import { emailReady } from '@/lib/server/mail';
import { isPassword, PASSWORD_RULE, text } from '@/lib/server/validate';

export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const body = await readJson(request);
  const businessName = text(body?.businessName, 80);
  if (!body || !isEmail(body.email) || !businessName) return problem(400, 'Enter your business name and email');
  if (!isPassword(body.password)) return problem(400, PASSWORD_RULE);
  if (await throttled(`signup:${clientIp(request)}`, 10, 60)) return problem(429, 'Too many attempts. Try again later');

  const id = newServerId('usr');
  const created = await query(
    `insert into users (id, email, password_hash, business_name) values ($1,$2,$3,$4)
     on conflict (email) do nothing returning id`,
    [id, body.email.toLowerCase(), await hashPassword(body.password), businessName]);
  if (!created.length) return problem(409, 'An account with this email already exists. Sign in instead');
  await startSession(id);
  const email = body.email.toLowerCase();
  if (emailReady()) later('confirm email', () => sendLink(id, email, 'verify'));
  return NextResponse.json({ id }, { status: 201 });
}
