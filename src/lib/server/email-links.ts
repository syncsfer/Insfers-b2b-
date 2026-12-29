import 'server-only';
import { randomBytes } from 'node:crypto';
import { renderNotice } from '@/lib/email';
import { digest } from './auth';
import { query } from './db';
import { siteUrl } from './http';
import { deliver, type Sent } from './mail';

/** One-time links sent to a person's own address: a new password, or proof the address is theirs. */
const PURPOSES = {
  reset: {
    minutes: 30, path: '/reset-password', subject: 'Reset your Chain Payments password', heading: 'Choose a new password',
    body: 'We got a request to reset the password for your account.', button: 'Reset password',
    note: 'The link works once, for 30 minutes. If you did not ask for this, ignore this email and your password stays the same.',
    why: 'You are receiving this because someone asked to reset the password for this address.',
  },
  verify: {
    minutes: 60 * 24 * 3, path: '/verify-email', subject: 'Confirm your email address', heading: 'Confirm your email address',
    body: 'Confirm this address so your account can send receipts and invoices to your customers.', button: 'Confirm email',
    note: 'The link works once, for 3 days.',
    why: 'You are receiving this because this address was used for a Chain Payments account.',
  },
} as const;
export type Purpose = keyof typeof PURPOSES;

export async function sendLink(userId: string, to: string, purpose: Purpose): Promise<Sent> {
  const { minutes, path, ...copy } = PURPOSES[purpose];
  const token = randomBytes(32).toString('base64url');
  await query(`delete from email_tokens where expires_at < now() or user_id = $1 and purpose = $2`, [userId, purpose]);
  await query(
    `insert into email_tokens (token_hash, user_id, purpose, expires_at) values ($1,$2,$3, now() + make_interval(mins => $4))`,
    [digest(token), userId, purpose, minutes]);
  return deliver(userId, {
    kind: purpose, fromName: 'Chain Payments',
    // After the #, so it stays out of server logs and Referer headers.
    email: renderNotice(to, { ...copy, url: `${await siteUrl()}${path}#${token}` }),
  });
}

/** Uses the link up, and says whose it was. */
export async function spendLink(token: unknown, purpose: Purpose): Promise<string | null> {
  if (typeof token !== 'string' || token.length > 100) return null;
  const [row] = await query<{ user_id: string }>(
    'delete from email_tokens where token_hash = $1 and purpose = $2 and expires_at > now() returning user_id', [digest(token), purpose]);
  return row?.user_id ?? null;
}
