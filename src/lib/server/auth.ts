import 'server-only';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { hasDatabase, query } from './db';
import { withDefaults, type MerchantSettings } from '@/lib/settings';
import type { PayoutAddresses, TeamRole } from '@/types';

const COOKIE = 'cp_session';
const DAYS = 30;

/** The business that money, links and settings belong to. */
export interface Merchant {
  id: string;
  email: string;
  businessName: string;
  /** Wallets the merchant chose to be paid into, once they have. */
  payout: PayoutAddresses | null;
  settings: MerchantSettings;
  /** The owner has shown the email address is theirs. */
  emailVerified: boolean;
}

/** A signed-in person, and the business they are working on. */
export interface Account extends Merchant {
  role: TeamRole;
  person: { id: string; email: string; name: string | null; twoFactor: boolean; emailVerified: boolean };
}

export interface MerchantRow {
  id: string; email: string; business_name: string; payout: PayoutAddresses | null;
  settings: Partial<MerchantSettings>; email_verified_at: Date | null;
}

/** The columns `toMerchant` needs, from `users` under this alias. */
export const merchantColumns = (u: string) =>
  ['id', 'email', 'business_name', 'payout', 'settings', 'email_verified_at'].map(c => `${u}.${c}`).join(', ');

export const toMerchant = (r: MerchantRow): Merchant => ({
  id: r.id, email: r.email, businessName: r.business_name, payout: r.payout,
  settings: withDefaults(r.settings), emailVerified: !!r.email_verified_at,
});

export async function getMerchant(id: string): Promise<Merchant | null> {
  const [row] = await query<MerchantRow>(`select ${merchantColumns('u')} from users u where u.id = $1`, [id]);
  return row ? toMerchant(row) : null;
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

/** Signs in, optionally to a business this person is only a member of. */
export async function startSession(userId: string, merchantId: string | null = null) {
  const token = randomBytes(32).toString('base64url');
  await query('delete from sessions where expires_at < now()');
  await query(
    `insert into sessions (token_hash, user_id, merchant_id, expires_at)
     values ($1, $2, $4, now() + make_interval(days => $3))`,
    [digest(token), userId, DAYS, merchantId]);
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

const sessionHash = async () => {
  const token = (await cookies()).get(COOKIE)?.value;
  return token ? digest(token) : null;
};

/** Signs this person out everywhere but here. */
export async function endOtherSessions(userId: string) {
  await query('delete from sessions where user_id = $1 and token_hash <> $2', [userId, await sessionHash() ?? '']);
}

/** Works on another business this person belongs to. */
export async function switchBusiness(merchantId: string) {
  await query('update sessions set merchant_id = $2 where token_hash = $1', [await sessionHash(), merchantId]);
}

/** The businesses a person can work on: their own first, then those that invited them. */
export const businessesOf = (userId: string) => query<{ id: string; name: string }>(
  `select id, business_name as name from (
     select id, business_name, 0 as rank, created_at from users where id = $1 and not member_only
     union all
     select u.id, u.business_name, 1, m.created_at from members m join users u on u.id = m.merchant_id
       where m.user_id = $1 and m.status = 'active') b
   order by rank, created_at`, [userId]);

export async function currentAccount(): Promise<Account | null> {
  // Read first, so pages asking this are never prerendered as signed out.
  const hash = await sessionHash();
  if (!hasDatabase() || !hash) return null;
  const [row] = await query<MerchantRow & {
    role: TeamRole; person_id: string; person_email: string; person_name: string | null;
    two_factor: boolean; person_verified: boolean; stale: boolean;
  }>(
    `select ${merchantColumns('u')}, case when u.id = p.id then 'owner' else m.role end as role,
       p.id as person_id, p.email as person_email, p.name as person_name, p.totp_secret is not null as two_factor,
       p.email_verified_at is not null as person_verified,
       coalesce(p.last_active_at < now() - interval '5 minutes', true) as stale
     from sessions s join users p on p.id = s.user_id
     join users u on u.id = coalesce(s.merchant_id, s.user_id)
     left join members m on m.merchant_id = u.id and m.user_id = p.id and m.status = 'active'
     where s.token_hash = $1 and s.expires_at > now()
       and (m.id is not null or u.id = p.id and not p.member_only)`, [hash]);
  if (!row) return null;
  if (row.stale) await query('update users set last_active_at = now() where id = $1', [row.person_id]);
  return {
    ...toMerchant(row), role: row.role,
    person: {
      id: row.person_id, email: row.person_email, name: row.person_name,
      twoFactor: row.two_factor, emailVerified: row.person_verified,
    },
  };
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
