import { NextResponse } from 'next/server';
import { checkPassword, hashPassword, newServerId, startSession, throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { clientIp, noDatabase, problem, readJson } from '@/lib/server/http';
import { readInvite } from '@/lib/server/team';
import { spendCode } from '@/lib/server/totp';
import { isPassword, PASSWORD_RULE, text } from '@/lib/server/validate';

/** Shows an invitation, and with `accept`, joins and signs in. */
export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const body = await readJson(request);
  if (await throttled(`invite:${clientIp(request)}`, 40, 15)) return problem(429, 'Too many attempts. Wait 15 minutes and try again');
  const found = await readInvite(body?.token);
  if (!found) return problem(404, 'This invitation has expired or was already used. Ask for a new one');
  const { business, email, name, role } = found;
  if (!body?.accept) return NextResponse.json({ business, email, name, role, hasAccount: !!found.userId });

  let userId = found.userId;
  if (userId) {
    // They have an account, so the link alone is not enough.
    if (await throttled(`login:${email}`, 10, 15)) return problem(429, 'Too many attempts. Wait 15 minutes and try again');
    const [user] = await query<{ password_hash: string; two_factor: boolean }>(
      'select password_hash, totp_secret is not null as two_factor from users where id = $1', [userId]);
    if (!await checkPassword(String(body.password ?? '').slice(0, 200), user.password_hash)) return problem(401, 'Wrong password for your existing account');
    if (user.two_factor && !body.code) return NextResponse.json({ twoFactor: true });
    if (user.two_factor && !await spendCode(userId, String(body.code))) return problem(401, 'That code is not right, or was already used');
  } else {
    if (!isPassword(body.password)) return problem(400, PASSWORD_RULE);
    const person = text(body.name, 80) ?? name;
    userId = newServerId('usr');
    const created = await query(
      `insert into users (id, email, password_hash, business_name, name, member_only) values ($1,$2,$3,$4,$4,true)
       on conflict (email) do nothing returning id`, [userId, email, await hashPassword(body.password), person]);
    if (!created.length) return problem(409, 'An account with this email was just created. Reload this page');
  }
  const [joined] = await query(
    `update members set status = 'active', user_id = $2, invite_hash = null, invite_expires_at = null
     where id = $1 and status = 'invited' returning id`, [found.id, userId]);
  if (!joined) return problem(409, 'This invitation was already used');
  await startSession(userId, found.merchantId);
  return NextResponse.json({ ok: true });
}
