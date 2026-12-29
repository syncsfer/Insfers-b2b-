import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { digest } from './auth';
import { query, transaction } from './db';

/** Six-digit codes from an authenticator app (RFC 6238), and one-time recovery codes. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PERIOD = 30;

export function newSecret(): string {
  return Array.from(randomBytes(32), b => ALPHABET[b & 31]).join('');
}

function decode(secret: string): Buffer {
  let bits = '';
  for (const c of secret) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g)!.map(b => parseInt(b, 2)));
}

function codeAt(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac('sha1', decode(secret)).update(counter).digest();
  const at = mac[19] & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

/** The time step this code belongs to, allowing for a clock half a minute out. */
export function matchingStep(secret: string, code: string): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const now = Math.floor(Date.now() / 1000 / PERIOD);
  return [now, now - 1, now + 1].find(s => timingSafeEqual(Buffer.from(codeAt(secret, s)), Buffer.from(code))) ?? null;
}

export function newRecoveryCodes(): string[] {
  return Array.from({ length: 8 }, () => randomBytes(5).toString('hex').replace(/^(.{5})/, '$1-'));
}

export const hashCodes = (codes: string[]) => JSON.stringify(codes.map(digest));

/** Checks a code for someone with two-factor on, and uses it up. */
export async function spendCode(userId: string, input: string): Promise<boolean> {
  const code = input.trim().toLowerCase();
  return transaction(async c => {
    const { rows: [u] } = await c.query<{ totp_secret: string | null; totp_step: string | null; recovery_codes: string[] | null }>(
      'select totp_secret, totp_step, recovery_codes from users where id = $1 for update', [userId]);
    if (!u?.totp_secret) return false;
    const step = matchingStep(u.totp_secret, code);
    if (step !== null) {
      if (step <= Number(u.totp_step ?? 0)) return false;
      await c.query('update users set totp_step = $2 where id = $1', [userId, step]);
      return true;
    }
    const left = (u.recovery_codes ?? []).filter(h => h !== digest(code));
    if (left.length === (u.recovery_codes ?? []).length) return false;
    await c.query('update users set recovery_codes = $2 where id = $1', [userId, JSON.stringify(left)]);
    return true;
  });
}

/** Turns it on, once a code has shown the app is set up. */
export async function enableTwoFactor(userId: string, code: string): Promise<string[] | null> {
  const [u] = await query<{ totp_pending: string | null }>('select totp_pending from users where id = $1', [userId]);
  const step = u?.totp_pending ? matchingStep(u.totp_pending, code.trim()) : null;
  if (step === null) return null;
  const codes = newRecoveryCodes();
  await query(
    `update users set totp_secret = totp_pending, totp_pending = null, totp_step = $2, recovery_codes = $3
     where id = $1`, [userId, step, hashCodes(codes)]);
  return codes;
}
