import { NextResponse } from 'next/server';
import { can, type Permission } from '@/lib/roles';
import { isEmail, problem, readJson, withAccount } from '@/lib/server/http';
import { listEmails, type Sent } from '@/lib/server/mail';
import { emailInvoice, emailLink, emailReceipt, emailRefund, emailTestReceipt } from '@/lib/server/notify';
import { text } from '@/lib/server/validate';
import type { Account } from '@/lib/server/auth';

export const GET = () => withAccount('read', async a => NextResponse.json({ data: await listEmails(a.id) }));

interface Ask { id: string; to: string | null; note: string | null }
const KINDS: Record<string, { need: Permission; send: (a: Account, ask: Ask) => Promise<Sent> }> = {
  receipt: { need: 'sell', send: (a, { id, to }) => emailReceipt(a, id, to) },
  invoice: { need: 'sell', send: (a, { id }) => emailInvoice(a, id) },
  invoice_reminder: { need: 'sell', send: (a, { id }) => emailInvoice(a, id, 'reminder') },
  refund: { need: 'money', send: (a, { id }) => emailRefund(a, id) },
  link: { need: 'sell', send: async (a, { id, to, note }) => (to ? emailLink(a, id, to, note) : { status: 'failed', error: 'Enter an email address' }) },
  // Only ever to the person pressing the button.
  test: { need: 'settings', send: a => emailTestReceipt(a, a.person.email) },
};

/** Sends one email now, because someone pressed a button. */
export const POST = (request: Request) => withAccount('read', async account => {
  const body = await readJson(request);
  const kind = typeof body?.kind === 'string' && Object.hasOwn(KINDS, body.kind) ? KINDS[body.kind] : null;
  if (!body || !kind) return problem(400, 'Invalid request');
  if (!can(account.role, kind.need)) return problem(403, 'Your role cannot send that');
  if (body.to && !isEmail(body.to)) return problem(400, 'Enter a valid email address');
  const sent = await kind.send(account, { id: text(body.id, 60) ?? '', to: isEmail(body.to) ? body.to : null, note: text(body.note, 500) });
  return sent.status === 'failed' ? problem(422, sent.error ?? 'The email was not sent') : NextResponse.json({ ok: true });
});
