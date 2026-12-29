import { NextResponse } from 'next/server';
import { throttled } from '@/lib/server/auth';
import { sendLink } from '@/lib/server/email-links';
import { problem, withAccount } from '@/lib/server/http';

/** Sends the signed-in person a link that proves their address is theirs. */
export const POST = () => withAccount('read', async ({ person }) => {
  if (person.emailVerified) return problem(409, 'Your email is already confirmed');
  if (await throttled(`verify:${person.id}`, 5, 60)) return problem(429, 'Too many requests. Try again in an hour');
  const sent = await sendLink(person.id, person.email, 'verify');
  return sent.status === 'sent' ? NextResponse.json({ ok: true }) : problem(502, sent.error ?? 'The email was not sent');
});
