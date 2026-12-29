import { NextResponse } from 'next/server';
import { checkPassword, endOtherSessions, throttled } from '@/lib/server/auth';
import { query } from '@/lib/server/db';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { enableTwoFactor, newSecret, spendCode } from '@/lib/server/totp';

/** Sets up, turns on or turns off sign-in codes for the person asking. */
export const POST = (request: Request) => withAccount('read', async ({ person }) => {
  const body = await readJson(request);
  if (await throttled(`2fa:${person.id}`, 15, 15)) return problem(429, 'Too many attempts. Wait 15 minutes and try again');

  if (body?.action === 'start') {
    if (person.twoFactor) return problem(409, 'Two-factor is already on');
    const secret = newSecret();
    await query('update users set totp_pending = $2 where id = $1', [person.id, secret]);
    const label = encodeURIComponent(`Chain Payments:${person.email}`);
    return NextResponse.json({ secret, uri: `otpauth://totp/${label}?secret=${secret}&issuer=Chain%20Payments` });
  }
  if (body?.action === 'confirm') {
    if (person.twoFactor) return problem(409, 'Two-factor is already on');
    const codes = await enableTwoFactor(person.id, String(body.code ?? ''));
    if (!codes) return problem(400, 'That code is not right. Check the time on your phone and try the newest one');
    await endOtherSessions(person.id);
    return NextResponse.json({ codes });
  }
  if (body?.action === 'disable') {
    const [user] = await query<{ password_hash: string }>('select password_hash from users where id = $1', [person.id]);
    if (!await checkPassword(String(body.password ?? '').slice(0, 200), user.password_hash)) return problem(400, 'Your password is not right');
    if (!await spendCode(person.id, String(body.code ?? ''))) return problem(400, 'That code is not right, or was already used');
    await query('update users set totp_secret = null, totp_step = null, recovery_codes = null where id = $1', [person.id]);
    return NextResponse.json({ ok: true });
  }
  return problem(400, 'Invalid request');
});
