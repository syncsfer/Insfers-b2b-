import { NextResponse } from 'next/server';
import { getMerchant, throttled } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { runDeliveries } from '@/lib/server/events';
import { noDatabase, problem } from '@/lib/server/http';
import { emailReady } from '@/lib/server/mail';
import { emailInvoice, emailRefund } from '@/lib/server/notify';
import { recheckSubmitted } from '@/lib/server/records';
import { billDue } from '@/lib/server/subscriptions';
import { recheckTransfers } from '@/lib/server/transfers';

export const maxDuration = 60;

/**
 * The daily run: bills subscriptions, follows up payments, reminds customers
 * and retries webhooks, for accounts nobody has opened today.
 *
 * Everything here is safe to repeat. With CRON_SECRET set, only Vercel can call it.
 */
export async function GET(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const secret = process.env.CRON_SECRET;
  if (secret && request.headers.get('authorization') !== `Bearer ${secret}`) return problem(401, 'Not allowed');
  if (await throttled('cron', 2, 5)) return problem(429, 'It has just run');

  const attempt = (what: string, work: Promise<unknown>) => work.catch(e => console.error(`[cron ${what}]`, e));
  const due = await query<{ user_id: string }>(
    `select distinct user_id from records where kind = 'subscriptions' and data->>'status' = 'active'
       and (data->>'next_billing_at')::timestamptz <= now()`);
  for (const { user_id } of due) await attempt('billing', billDue(user_id));

  const waiting = await query<{ user_id: string }>(
    `select user_id from payments where status = 'submitted' and created_at > now() - interval '1 day'
     union select user_id from transfers where status = 'submitted' limit 200`);
  for (const { user_id } of waiting) {
    await attempt('payments', recheckSubmitted(user_id));
    await attempt('transfers', recheckTransfers(user_id));
  }

  const reminders = emailReady() ? await query<{ id: string; user_id: string; overdue: boolean }>(
    `select i.id, i.user_id, i.due_date < now() as overdue from invoices i join users u on u.id = i.user_id
     where i.status = 'sent' and u.email_verified_at is not null
       and coalesce((u.settings->'emails'->>'reminders')::boolean, true)
       and (i.due_date between now() and now() + interval '3 days' and i.created_at < now() - interval '2 days'
         or i.due_date between now() - interval '7 days' and now() - interval '1 day')
       and not exists (select 1 from emails e where e.dedupe =
         case when i.due_date < now() then 'overdue:' else 'reminder:' end || i.id)
     order by i.due_date limit 300`) : [];
  for (const r of reminders) {
    const merchant = await getMerchant(r.user_id);
    const kind = r.overdue ? 'overdue' : 'reminder';
    if (merchant) await attempt('reminder', emailInvoice(merchant, r.id, kind, `${kind}:${r.id}`));
  }

  const lapsing = emailReady() ? await query<{ id: string; user_id: string }>(
    `select t.id, t.user_id from transfers t join users u on u.id = t.user_id
     where t.kind = 'refund' and t.status = 'ready' and t.to_address is null and t.details->>'method' = 'claimable'
       and u.email_verified_at is not null and coalesce((u.settings->'emails'->>'refunds')::boolean, true)
       and (t.details->>'claimExpiresAt')::timestamptz between now() and now() + interval '30 hours'
       and not exists (select 1 from emails e where e.dedupe = 'refund:' || t.id || ':expiring') limit 200`) : [];
  for (const r of lapsing) {
    const merchant = await getMerchant(r.user_id);
    if (merchant) await attempt('refund', emailRefund(merchant, r.id, `refund:${r.id}:expiring`, true));
  }

  await attempt('webhooks', runDeliveries());
  await query(`delete from api_requests where created_at < now() - interval '30 days'`);
  await query(`delete from events where created_at < now() - interval '30 days'`);
  await query(`delete from idempotency where created_at < now() - interval '1 day'`);
  return NextResponse.json({ billed: due.length, reminded: reminders.length + lapsing.length });
}
