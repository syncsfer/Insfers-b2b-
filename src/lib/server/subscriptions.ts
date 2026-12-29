import 'server-only';
import { addMonths, addWeeks, addYears, format } from 'date-fns';
import type { SubscriptionInterval } from '@/lib/catalog-options';
import { payableChains } from '@/lib/settlement';
import type { Currency, Invoice, PayoutAddresses } from '@/types';
import { newServerId } from './auth';
import { getRecord } from './collections';
import { query, transaction } from './db';
import { invoiceIssued, subscriptionChanged } from './notify';
import { createInvoice, listInvoices } from './records';

/**
 * Subscriptions bill by invoice.
 *
 * A wallet cannot be charged without its owner signing, so each period creates
 * an invoice the subscriber pays. Periods are billed when anyone next looks,
 * which needs no scheduler: a late look catches up on every period missed.
 */
const DAYS_TO_PAY = 7;
/** Most periods billed in one transaction. The next look carries on from there. */
const MAX_CATCH_UP = 12;

interface Sub {
  plan_id: string; plan_name: string; amount: number; currency: Currency; interval: SubscriptionInterval;
  customer_email: string; payout: PayoutAddresses; status: 'active' | 'paused' | 'canceled';
  /** When billing began. Every period is counted from here so dates never drift. */
  anchor: string; billed: number; next_billing_at: string; trial_days: number;
}

const step = { week: addWeeks, month: addMonths, year: addYears };

export async function createSubscription(
  userId: string, planId: string, email: string, payout: PayoutAddresses,
): Promise<{ id: string } | string> {
  const plan = await getRecord(userId, 'plans', planId) as (Omit<Sub, 'plan_name'> & { id: string; name: string; active: boolean }) | null;
  if (!plan?.active) return 'Choose a plan';
  if (!payableChains(plan.currency, payout).length) return `Enter a wallet that can receive ${plan.currency}`;
  const anchor = new Date(Date.now() + plan.trial_days * 86_400_000).toISOString();
  const data: Sub = {
    plan_id: plan.id, plan_name: plan.name, amount: plan.amount, currency: plan.currency, interval: plan.interval,
    customer_email: email, payout, status: 'active', anchor, billed: 0, next_billing_at: anchor, trial_days: plan.trial_days,
  };
  const id = newServerId('sub');
  await query(`insert into records (id, user_id, kind, data) values ($1, $2, 'subscriptions', $3)`, [id, userId, JSON.stringify(data)]);
  await billDue(userId);
  subscriptionChanged(userId, id, 'created');
  return { id };
}

/** Creates the invoices that have come due. */
export async function billDue(userId: string) {
  const issued: string[] = [];
  await transaction(async c => {
    const { rows } = await c.query<{ id: string; data: Sub }>(
      `select id, data from records where user_id = $1 and kind = 'subscriptions' and data->>'status' = 'active'
         and (data->>'next_billing_at')::timestamptz <= now()
       order by created_at limit 20 for update skip locked`, [userId]);
    for (const { id, data } of rows) {
      const add = step[data.interval];
      const anchor = new Date(data.anchor);
      let { billed } = data;
      for (let n = 0; n < MAX_CATCH_UP && add(anchor, billed) <= new Date(); n++) {
        const start = add(anchor, billed);
        const end = add(anchor, ++billed);
        issued.push(await createInvoice(userId, {
          customerEmail: data.customer_email, amount: data.amount, currency: data.currency, status: 'sent',
          dueDate: new Date(start.getTime() + DAYS_TO_PAY * 86_400_000), payout: data.payout, source: id, memo: null,
          items: [{
            description: `${data.plan_name}, ${format(start, 'MMM d')} to ${format(end, 'MMM d, yyyy')}`,
            quantity: 1, unit_price: data.amount, amount: data.amount,
          }],
        }, c));
      }
      await c.query('update records set data = data || $2 where id = $1',
        [id, JSON.stringify({ billed, next_billing_at: add(anchor, billed).toISOString() })]);
    }
  });
  for (const id of issued) invoiceIssued(userId, id);
}

export async function listSubscriptions(userId: string) {
  await billDue(userId);
  const [rows, invoices] = await Promise.all([
    query<{ id: string; data: Sub; created_at: Date }>(
      `select id, data, created_at from records where user_id = $1 and kind = 'subscriptions'
       order by created_at desc limit 1000`, [userId]),
    listInvoices(userId),
  ]);
  return rows.map(r => describe(r, invoices));
}

function describe(r: { id: string; data: Sub; created_at: Date }, invoices: Invoice[]) {
  const own = invoices.filter(i => i.source === r.id);
  const { anchor, plan_id, plan_name, amount, currency, interval, customer_email, next_billing_at } = r.data;
  const status = r.data.status !== 'active' ? r.data.status
    : own.some(i => i.status === 'overdue') ? 'past_due'
    : new Date(anchor) > new Date() ? 'trialing' : 'active';
  return {
    id: r.id, plan_id, plan_name, amount, currency, interval, customer_email, next_billing_at, status, created_at: r.created_at.toISOString(),
    open_invoices: own.filter(i => i.status === 'sent' || i.status === 'overdue').map(i => i.id),
    paid_count: own.filter(i => i.status === 'paid').length,
  };
}

export async function setSubscriptionStatus(userId: string, id: string, status: 'active' | 'paused' | 'canceled') {
  const changed = await transaction(async c => {
    const { rows: [row] } = await c.query<{ data: Sub }>(
      `select data from records where id = $1 and user_id = $2 and kind = 'subscriptions' for update`, [id, userId]);
    if (!row || row.data.status === 'canceled') return false;
    const changes: Partial<Sub> = { status };
    // Paused time is not billed: carry on from the next period that is still ahead.
    if (status === 'active' && row.data.status === 'paused') {
      const add = step[row.data.interval];
      let { billed } = row.data;
      while (add(new Date(row.data.anchor), billed) < new Date()) billed++;
      Object.assign(changes, { billed, next_billing_at: add(new Date(row.data.anchor), billed).toISOString() });
    }
    await c.query('update records set data = data || $2 where id = $1', [id, JSON.stringify(changes)]);
    return true;
  });
  if (changed) subscriptionChanged(userId, id, 'updated');
  return changed;
}

/** The page a subscriber keeps: their plan, and anything they owe. */
export async function publicSubscription(id: string) {
  const [owner] = await query<{ user_id: string; business_name: string }>(
    `select r.user_id, u.business_name from records r join users u on u.id = r.user_id
     where r.id = $1 and r.kind = 'subscriptions'`, [id]);
  if (!owner) return null;
  await billDue(owner.user_id);
  const [row] = await query<{ id: string; data: Sub; created_at: Date }>(
    'select id, data, created_at from records where id = $1', [id]);
  const invoices = (await listInvoices(owner.user_id)).filter(i => i.source === id);
  const { plan_name, amount, currency, interval, status, next_billing_at } = describe(row, invoices);
  return {
    merchantName: owner.business_name, plan_name, amount, currency, interval, status, next_billing_at,
    invoices: invoices.map(i => ({ id: i.id, amount: i.amount, currency: i.currency, status: i.status, due_date: i.due_date })),
  };
}
