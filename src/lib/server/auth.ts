import 'server-only';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { hasDatabase, query } from './db';
import type { PayoutAddresses } from '@/types';

const COOKIE = 'cp_session';
const DAYS = 30;

export interface Account {
  id: string;
  email: string;
  businessName: string;
  /** Wallets the merchant chose to be paid into, once they have. */
  payout: PayoutAddresses | null;
}

export const newServerId = (prefix: string) => `${prefix}_${randomBytes(12).toString('hex')}`;

const derive = (password: string, salt: Buffer) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
    (error, key) => (error ? reject(error) : resolve(key))));

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await derive(password, salt)).toString('hex')}`;
}

/** Always does the work, so a missing account takes as long as a wrong password. */
export async function checkPassword(password: string, stored: string | undefined): Promise<boolean> {
  const [salt, hash] = (stored ?? `${'00'.repeat(16)}:${'00'.repeat(64)}`).split(':');
  const actual = await derive(password, Buffer.from(salt, 'hex'));
  return timingSafeEqual(actual, Buffer.from(hash, 'hex')) && stored !== undefined;
}

// Only the hash is stored, so a leaked table cannot be used to sign in.
export const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export async function startSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  await query('delete from sessions where expires_at < now()');
  await query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))`,
    [digest(token), userId, DAYS]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', path: '/', maxAge: DAYS * 86_400,
    secure: process.env.NODE_ENV === 'production',
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await query('delete from sessions where token_hash = $1', [digest(token)]);
  jar.delete(COOKIE);
}

export async function currentAccount(): Promise<Account | null> {
  // Read first, so pages asking this are never prerendered as signed out.
  const token = (await cookies()).get(COOKIE)?.value;
  if (!hasDatabase() || !token) return null;
  const [row] = await query<{ id: string; email: string; business_name: string; payout: PayoutAddresses | null }>(
    `select u.id, u.email, u.business_name, u.payout from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`, [digest(token)]);
  return row ? { id: row.id, email: row.email, businessName: row.business_name, payout: row.payout } : null;
}

/** Counts this attempt and says whether the caller is over the limit. */
export async function throttled(key: string, max: number, minutes: number): Promise<boolean> {
  await query(`delete from attempts where at < now() - interval '1 day'`);
  await query('insert into attempts (key) values ($1)', [key]);
  const [{ count }] = await query<{ count: number }>(
    `select count(*)::int as count from attempts where key = $1 and at > now() - make_interval(mins => $2)`,
    [key, minutes]);
  return count > max;
}
