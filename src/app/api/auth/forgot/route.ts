import { NextResponse } from 'next/server';
import { throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { sendLink } from '@/lib/server/email-links';
import { clientIp, isEmail, later, noDatabase, problem, readJson } from '@/lib/server/http';
import { emailReady } from '@/lib/server/mail';

/** Sends a reset link. Answers the same whether or not the address has an account. */
export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const email = (await readJson(request))?.email;
  if (!isEmail(email)) return problem(400, 'Enter a valid email address');
  if (!emailReady()) return problem(503, 'This site cannot send email yet. Contact support to regain access');
  const address = email.toLowerCase();
  if (await throttled(`forgot:${clientIp(request)}`, 20, 60) || await throttled(`forgot:${address}`, 5, 60)) {
    return problem(429, 'Too many requests. Try again in an hour');
  }
  // After the reply, so how long it takes says nothing about who has an account.
  later('forgot', async () => {
    const [user] = await query<{ id: string }>('select id from users where email = $1', [address]);
    if (user) await sendLink(user.id, address, 'reset');
  });
  return NextResponse.json({ ok: true });
}
