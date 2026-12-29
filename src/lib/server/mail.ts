import 'server-only';
import { randomUUID } from 'node:crypto';
import type { RenderedEmail } from '@/lib/email';
import { newServerId, throttled, type Merchant } from './auth';
import { query } from './db';

/**
 * Sends email through Resend, once RESEND_API_KEY is set.
 *
 * EMAIL_FROM is an address on a domain verified there. Until it is set, mail
 * comes from Resend's test sender, which only reaches the owner of the key.
 */
const TEST_SENDER = 'onboarding@resend.dev';
/** Per business. Keeps one account from spending the site's sending reputation. */
const DAILY_LIMIT = 200;

export const emailReady = () => !!process.env.RESEND_API_KEY;
export const usingTestSender = () => !process.env.EMAIL_FROM;

export interface Sent { status: 'sent' | 'failed' | 'duplicate'; error?: string }

export interface Mail {
  kind: string;
  ref?: string;
  email: RenderedEmail;
  /** Set on automatic mail: a second one with the same key is not sent. */
  dedupe?: string;
  fromName: string;
  replyTo?: string | null;
  bcc?: string | null;
}

/** Whether this business may email other people yet, or why not. */
export function sendingProblem(m: Merchant): string | null {
  if (!emailReady()) return 'Email is not set up on this site yet';
  if (!m.emailVerified) return 'Confirm your own email address first (Settings, Emails)';
  return null;
}

/** Characters that would let a name change the header it sits in. */
const cleanName = (name: string) => name.replace(/[\u0000-\u001f"<>\\,;:@]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 78);

const cleanLine = (line: string) => line.replace(/[\r\n]+/g, ' ').slice(0, 250);

export async function deliver(userId: string, mail: Mail): Promise<Sent> {
  if (!emailReady()) return { status: 'failed', error: 'Email is not set up on this site yet' };
  if (await throttled(`mail:${userId}`, DAILY_LIMIT, 1440)) {
    return { status: 'failed', error: `This account has reached its limit of ${DAILY_LIMIT} emails a day` };
  }
  const id = newServerId('em');
  const subject = cleanLine(mail.email.subject);
  const [row] = await query(
    `insert into emails (id, user_id, kind, ref, to_address, subject, status, dedupe)
     values ($1,$2,$3,$4,$5,$6,'sending',$7) on conflict (dedupe) do nothing returning id`,
    [id, userId, mail.kind, mail.ref ?? null, mail.email.to, subject, mail.dedupe ?? null]);
  if (!row) return { status: 'duplicate' };

  const result = await post(id, {
    from: `${cleanName(mail.fromName) || 'Chain Payments'} <${fromAddress()}>`,
    to: [mail.email.to], subject, html: mail.email.html, text: mail.email.text,
    ...(mail.replyTo && { reply_to: mail.replyTo }),
    ...(mail.bcc && { bcc: [mail.bcc] }),
  });
  await query('update emails set status = $2, error = $3, provider_id = $4 where id = $1',
    [id, result.error ? 'failed' : 'sent', result.error ?? null, result.id ?? null]);
  return result.error ? { status: 'failed', error: result.error } : { status: 'sent' };
}

function fromAddress(): string {
  const from = process.env.EMAIL_FROM?.trim() || TEST_SENDER;
  return from.match(/<([^<>]+)>/)?.[1] ?? from;
}

/** Tries twice. The key makes the second try safe if the first got through. */
async function post(key: string, body: unknown): Promise<{ id?: string; error?: string }> {
  let error = 'The email service did not answer';
  for (const last of [false, true]) {
    try {
      const response = await fetch(`${process.env.RESEND_API_URL || 'https://api.resend.com'}/emails`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'content-type': 'application/json', 'idempotency-key': key,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10_000),
      });
      const data = await response.json().catch(() => ({})) as { id?: string; message?: string };
      if (response.ok) return { id: data.id ?? randomUUID() };
      error = String(data.message ?? `The email service answered ${response.status}`).slice(0, 300);
      if (response.status < 500 && response.status !== 429) return { error };
    } catch { /* worth the second try */ }
    if (!last) await new Promise(r => setTimeout(r, 800));
  }
  return { error };
}

export interface EmailLog {
  id: string; kind: string; ref: string | null; to: string; subject: string;
  status: 'sending' | 'sent' | 'failed'; error: string | null; created_at: string;
}

export async function listEmails(userId: string): Promise<EmailLog[]> {
  const rows = await query<Omit<EmailLog, 'created_at'> & { created_at: Date }>(
    `select id, kind, ref, to_address as "to", subject, status, error, created_at from emails
     where user_id = $1 order by created_at desc limit 300`, [userId]);
  return rows.map(r => ({ ...r, created_at: r.created_at.toISOString() }));
}
