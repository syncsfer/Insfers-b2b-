import { NextResponse } from 'next/server';
import { formatAmount } from '@/lib/currencies';
import { canHold } from '@/lib/holds-contract';
import { currenciesOf } from '@/lib/settings';
import { IS_TESTNET, payableChains, type EvmChain } from '@/lib/settlement';
import { logActivity, overLimit } from '@/lib/server/agents';
import { callerFor, logRequest, type Caller } from '@/lib/server/api-keys';
import { digest, throttled, type Merchant } from '@/lib/server/auth';
import { createRecord, listRecords } from '@/lib/server/collections';
import { hasDatabase, query, type Page } from '@/lib/server/db';
import { listEvents, runDeliveries } from '@/lib/server/events';
import { cancelHold, createHold, listHolds } from '@/lib/server/holds';
import { isEmail, later, readJson, siteUrl } from '@/lib/server/http';
import {
  holdObject, invoiceObject, linkObject, paymentObject, planObject, refundObject, subscriptionObject, transferObject,
} from '@/lib/server/objects';
import {
  createInvoice, createLink, listInvoices, listLinks, listPayments, setInvoiceStatus, setLinkActive,
} from '@/lib/server/records';
import { createSubscription, listSubscriptions, setSubscriptionStatus } from '@/lib/server/subscriptions';
import { cancelTransfer, createTransfer, listTransfers, type NewTransfer } from '@/lib/server/transfers';
import { isAmount, isChain, isCurrency, readItems, text } from '@/lib/server/validate';
import type { Chain, Currency } from '@/types';

/**
 * The public API. Called with a merchant's secret key, or with an AI agent's
 * key, which can only do what the agent was allowed. Neither can move money:
 * anything that sends some waits for the merchant's signature.
 */
type Body = Record<string, unknown>;
type Item = { id?: unknown } & Record<string, unknown>;

/** Thrown to answer with an error. */
class Refusal extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
const refuse = (status: number, message: string): never => { throw new Refusal(status, message); };
/** Unwraps a result that is a sentence when something is wrong. */
const ok = <T,>(result: T | string): T => (typeof result === 'string' ? refuse(400, result) : result);

const CODES: Record<number, string> = {
  400: 'invalid_request', 401: 'unauthorized', 403: 'forbidden', 404: 'not_found', 409: 'conflict', 429: 'rate_limited', 500: 'server_error',
};
const errorBody = (status: number, error: string) => ({ error, code: CODES[status] ?? 'invalid_request' });

const LIMIT = { calls: 1000, minutes: 10 };
const NO_WALLET = 'No settlement wallet can receive that currency, or you have stopped accepting it (Dashboard, Wallets and Settings)';

/** The networks a new link or invoice may be paid on, following the merchant's own settings. */
function acceptedChains(m: Merchant, currency: Currency): Chain[] {
  const accepted = currenciesOf(m.settings);
  if (!m.payout || !accepted.enabled.includes(currency)) return [];
  return payableChains(currency, m.payout).filter(c => accepted.networks.includes(c));
}

const readCurrency = (v: unknown): Currency => (isCurrency(v) ? v : refuse(400, 'currency must be one of USDC, EURC, JPYC, HTGC'));
const readAmount = (v: unknown): number =>
  (isAmount(v) ? v : refuse(400, 'amount must be a whole number of minor units above zero: 250 is $2.50'));

/** Pages through something small enough to be read whole. */
function slice<T extends { id: string }>(all: T[], page: Page): T[] {
  if (page.id) return all.filter(x => x.id === page.id);
  const from = page.after ? all.findIndex(x => x.id === page.after) + 1 : 0;
  return page.after && !from ? [] : all.slice(from, from + (page.limit ?? all.length));
}

const READS: Record<string, (m: Merchant, page: Page, site: string) => Promise<Item[]>> = {
  payments: async (m, p, site) => (await listPayments(m.id, p)).map(x => paymentObject(x, site)),
  payment_links: async (m, p, site) => (await listLinks(m.id, p)).map(x => linkObject(x, site)),
  invoices: async (m, p, site) => (await listInvoices(m.id, p)).map(x => invoiceObject(x, site)),
  refunds: async (m, p, site) => (await listTransfers(m.id, p, ['refund'])).map(x => refundObject(x, site)),
  transfers: async (m, p) => (await listTransfers(m.id, p, ['send'])).map(transferObject),
  payouts: async (m, p) => (await listTransfers(m.id, p, ['payout'])).map(transferObject),
  subscriptions: async (m, p, site) => slice(await listSubscriptions(m.id), p).map(x => subscriptionObject(x, site)),
  holds: async (m, p, site) => slice(await listHolds(m.id), p).map(x => holdObject(x, site)),
  plans: async (m, p) => slice(await listRecords(m.id, 'plans'), p).map(planObject),
  events: (m, p) => listEvents(m.id, p),
};

interface Write {
  /** What an agent needs. Without one, only the merchant's own key will do. */
  permission?: string;
  /** Creates it, and returns its id. */
  create: (m: Merchant, b: Body, caller: Caller) => Promise<string>;
  /** One line for the agent's activity log. */
  describe?: (made: Item, b: Body) => string;
}

const money = (made: Item) => formatAmount(made.amount as number, made.currency as Currency, { withCode: true });

/** Prepares money to leave, within the agent's limits when an agent asks. */
async function prepare(m: Merchant, caller: Caller, currency: Currency, t: NewTransfer): Promise<string> {
  if (caller.agent) {
    const over = await overLimit(m.id, caller.agent, t.amount, currency);
    if (over) refuse(400, over);
  }
  return ok(await createTransfer(m.id, { ...t, agentId: caller.agent?.id })).id;
}

async function paymentCurrency(m: Merchant, id: unknown): Promise<Currency> {
  const [payment] = await query<{ currency: Currency }>(
    `select currency from payments where id = $1 and user_id = $2 and status = 'succeeded'`, [text(id, 60), m.id]);
  return payment?.currency ?? refuse(400, 'payment_id was not found');
}

const WRITES: Record<string, Write> = {
  invoices: {
    permission: 'create_invoice',
    create: async (m, b, caller) => {
      if (!isEmail(b.customer_email)) return refuse(400, 'customer_email must be an email address');
      const currency = readCurrency(b.currency);
      const items = readItems(b.items);
      const amount = items?.reduce((sum, i) => sum + i.amount, 0);
      if (!items || !isAmount(amount)) return refuse(400, 'items needs a description, unit_price and quantity for each line');
      if (!acceptedChains(m, currency).length) return refuse(400, NO_WALLET);
      const days = Number(b.due_in_days ?? 14);
      if (!Number.isInteger(days) || days < 0 || days > 365) return refuse(400, 'due_in_days must be 0 to 365');
      return createInvoice(m.id, {
        customerEmail: b.customer_email, amount, currency, status: b.draft === true ? 'draft' : 'sent', items, payout: m.payout!,
        dueDate: new Date(Date.now() + days * 86_400_000), memo: text(b.memo, 1000), source: caller.agent?.id,
      });
    },
    describe: (made, b) => `Invoiced ${b.customer_email} for ${money(made)}`,
  },
  payment_links: {
    permission: 'collect_payment',
    create: async (m, b) => {
      const name = text(b.name, 120) ?? refuse(400, 'name is required');
      const currency = readCurrency(b.currency);
      // Left out or null, the payer chooses.
      const amount = b.amount == null ? null : readAmount(b.amount);
      let chains = acceptedChains(m, currency);
      if (!chains.length) return refuse(400, NO_WALLET);
      if (b.networks !== undefined) {
        const wanted = Array.isArray(b.networks) ? b.networks : [];
        if (!wanted.length || !wanted.every(c => chains.includes(c))) return refuse(400, `networks must be some of: ${chains.join(', ')}`);
        chains = chains.filter(c => wanted.includes(c));
      }
      return createLink(m.id, { name, amount, currency, chains, payout: m.payout! });
    },
    describe: made => `Created the payment link “${made.name}”`,
  },
  transfers: {
    permission: 'send_payment',
    create: async (m, b, caller) => {
      const amount = readAmount(b.amount);
      const currency = readCurrency(b.currency);
      const chain = isChain(b.network) ? b.network : refuse(400, 'network is required');
      return prepare(m, caller, currency, { kind: 'send', amount, currency, chain, to: b.to, label: text(b.label, 120), memo: text(b.memo, 300) });
    },
    describe: made => `Asked to send ${money(made)} to ${made.label ?? made.to}`,
  },
  refunds: {
    permission: 'issue_refund',
    create: async (m, b, caller) => prepare(m, caller, await paymentCurrency(m, b.payment_id), {
      kind: 'refund', amount: readAmount(b.amount), paymentId: text(b.payment_id, 60), memo: text(b.reason, 300),
      method: b.method === 'claimable' ? 'claimable' : 'direct', email: isEmail(b.customer_email) ? b.customer_email : null,
    }),
    describe: made => `Asked to refund ${money(made)}`,
  },
  payouts: {
    create: async (m, b, caller) => prepare(m, caller, await paymentCurrency(m, b.payment_id), {
      kind: 'payout', amount: readAmount(b.amount), paymentId: text(b.payment_id, 60), accountId: text(b.account_id, 60), memo: text(b.memo, 300),
    }),
  },
  plans: {
    create: async (m, b) => ok(await createRecord(m.id, 'plans', b)).id,
  },
  subscriptions: {
    create: async (m, b) => {
      if (!isEmail(b.customer_email)) return refuse(400, 'customer_email must be an email address');
      if (!m.payout) return refuse(400, NO_WALLET);
      return ok(await createSubscription(m.id, text(b.plan_id, 60) ?? '', b.customer_email, m.payout)).id;
    },
  },
  holds: {
    create: async (m, b) => {
      if (!IS_TESTNET) return refuse(400, 'Holds are only available on test networks');
      const amount = readAmount(b.amount);
      const currency = readCurrency(b.currency);
      if (!isChain(b.network) || b.network === 'solana' || !canHold(currency, b.network)) return refuse(400, 'That currency cannot be held on that network');
      if (!m.payout?.evm) return refuse(400, NO_WALLET);
      const duration = Number(b.duration);
      if (!Number.isInteger(duration) || duration < 3_600 || duration > 30 * 86_400) return refuse(400, 'duration must be 3600 to 2592000 seconds');
      return createHold(m.id, {
        chain: b.network as EvmChain, currency, amount, merchantAddress: m.payout.evm, duration,
        email: isEmail(b.customer_email) ? b.customer_email : null, memo: text(b.memo, 300),
      });
    },
  },
};

/** POST /{resource}/{id}/{action}. Each says whether it applied. */
const cancel = (m: Merchant, id: string) => cancelTransfer(m.id, id);
const ACTIONS: Record<string, (m: Merchant, id: string) => Promise<boolean>> = {
  'invoices/send': (m, id) => setInvoiceStatus(m.id, id, 'sent'),
  'invoices/void': (m, id) => setInvoiceStatus(m.id, id, 'void'),
  'payment_links/activate': (m, id) => setLinkActive(m.id, id, true),
  'payment_links/deactivate': (m, id) => setLinkActive(m.id, id, false),
  'transfers/cancel': cancel, 'refunds/cancel': cancel, 'payouts/cancel': cancel,
  'holds/cancel': (m, id) => cancelHold(m.id, id),
  'subscriptions/pause': (m, id) => setSubscriptionStatus(m.id, id, 'paused'),
  'subscriptions/resume': (m, id) => setSubscriptionStatus(m.id, id, 'active'),
  'subscriptions/cancel': (m, id) => setSubscriptionStatus(m.id, id, 'canceled'),
};

const own = <T,>(table: Record<string, T>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

interface Reply { status: number; body: unknown }

async function get(caller: Caller, [resource, id, extra]: string[], url: URL): Promise<Reply> {
  const { merchant, agent } = caller;
  if (resource === 'me' && !id) {
    return { status: 200, body: {
      id: agent?.id ?? merchant.id, name: agent?.name ?? caller.name, business: merchant.businessName,
      type: agent ? 'agent' : 'api_key', access: caller.access, permissions: agent?.permissions ?? null,
      environment: IS_TESTNET ? 'testnet' : 'mainnet',
    } };
  }
  const read = own(READS, resource);
  if (!read || extra) return refuse(404, 'Not found');
  if (agent && !agent.permissions.includes('monitor_activity')) return refuse(403, 'This agent may not read activity');
  const site = await siteUrl();
  if (id) return { status: 200, body: (await read(merchant, { id, limit: 1 }, site))[0] ?? refuse(404, 'Not found') };

  const limit = Number(url.searchParams.get('limit') ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) return refuse(400, 'limit must be 1 to 100');
  const items = await read(merchant, { limit: limit + 1, after: url.searchParams.get('starting_after') ?? undefined }, site);
  return { status: 200, body: { data: items.slice(0, limit), has_more: items.length > limit } };
}

async function post(caller: Caller, [resource, id, action, extra]: string[], body: Body): Promise<Reply> {
  const { merchant, agent } = caller;
  if (caller.access === 'read') return refuse(403, 'This key can only read');
  const site = await siteUrl();
  if (id) {
    const run = action && !extra ? own(ACTIONS, `${resource}/${action}`) : undefined;
    if (!run) return refuse(404, 'Not found');
    if (agent) return refuse(403, 'Agents cannot do that');
    const [found] = await READS[resource](merchant, { id, limit: 1 }, site);
    if (!found) return refuse(404, 'Not found');
    if (!await run(merchant, id)) return refuse(409, `This ${found.object} is ${found.status}, so that no longer applies`);
    return { status: 200, body: (await READS[resource](merchant, { id, limit: 1 }, site))[0] };
  }
  const write = own(WRITES, resource);
  if (!write) return refuse(404, 'Not found');
  if (agent && (!write.permission || !agent.permissions.includes(write.permission))) {
    return refuse(403, write.permission ? `This agent does not have the ${write.permission} permission` : 'Agents cannot do that');
  }
  const made = (await READS[resource](merchant, { id: await write.create(merchant, body, caller), limit: 1 }, site))[0];
  if (agent) {
    await logActivity(merchant.id, agent.id, {
      action: resource, ok: true, summary: write.describe!(made, body), amount: (made.amount as number | null) ?? undefined,
      currency: made.currency as Currency, ref: String(made.id),
    });
  }
  return { status: 201, body: made };
}

/** Runs a POST once per Idempotency-Key, giving the first answer again to repeats. */
async function once(caller: Caller, key: string | null, request: string, run: () => Promise<Reply>): Promise<Reply> {
  if (key === null) return run();
  if (!key || key.length > 200) return refuse(400, 'Idempotency-Key must be 1 to 200 characters');
  const user = caller.merchant.id;
  const [mine] = await query(
    `insert into idempotency (user_id, key, request) values ($1,$2,$3)
     on conflict (user_id, key) do update set request = excluded.request, status = null, response = null, created_at = now()
       where idempotency.created_at < now() - interval '1 day' returning key`, [user, key, request]);
  if (!mine) {
    const [before] = await query<{ request: string; status: number | null; response: unknown }>(
      'select request, status, response from idempotency where user_id = $1 and key = $2', [user, key]);
    if (before?.request !== request) return refuse(409, 'That Idempotency-Key was already used for a different request');
    return before.status ? { status: before.status, body: before.response } : refuse(409, 'The first request with that Idempotency-Key is still running');
  }
  try {
    const reply = await run();
    await query('update idempotency set status = $3, response = $4 where user_id = $1 and key = $2', [user, key, reply.status, JSON.stringify(reply.body)]);
    return reply;
  } catch (error) {
    // Nothing was made, so the key can be used for another try.
    await query('delete from idempotency where user_id = $1 and key = $2', [user, key]);
    throw error;
  }
}

type Context = { params: Promise<{ path: string[] }> };

async function handle(request: Request, { params }: Context): Promise<Response> {
  const started = Date.now();
  if (!hasDatabase()) return NextResponse.json({ ...errorBody(404, 'No database is connected'), database: false }, { status: 404 });
  const caller = await callerFor(request);
  if (!caller) return NextResponse.json(errorBody(401, 'Missing or unknown API key. Send it as: Authorization: Bearer YOUR_KEY'), { status: 401 });

  const url = new URL(request.url);
  const { path } = await params;
  let reply: Reply;
  try {
    if (caller.agent?.paused) refuse(403, 'This agent is paused');
    if (await throttled(`api:${caller.id}`, LIMIT.calls, LIMIT.minutes)) refuse(429, `Over ${LIMIT.calls} requests in ${LIMIT.minutes} minutes. Wait and try again`);
    if (request.method === 'GET') {
      reply = await get(caller, path, url);
    } else {
      // Actions need no body, so an empty one is fine.
      const raw = await request.clone().text();
      const body = raw ? await readJson(request) : {};
      if (!body) return NextResponse.json(errorBody(400, 'Send a JSON object, with Content-Type: application/json'), { status: 400 });
      reply = await once(caller, request.headers.get('idempotency-key'), digest(`${path.join('/')}\n${raw}`), () => post(caller, path, body));
    }
  } catch (error) {
    if (!(error instanceof Refusal)) console.error('[api]', error);
    const status = error instanceof Refusal ? error.status : 500;
    const message = error instanceof Refusal ? error.message : 'Something went wrong on our side. Try again';
    reply = { status, body: errorBody(status, message) };
    if (caller.agent && request.method === 'POST') {
      await logActivity(caller.merchant.id, caller.agent.id, { action: path[0], ok: false, summary: `Refused: ${message}` });
    }
  }
  later('api log', async () => {
    const error = reply.status >= 400 ? (reply.body as { error: string }).error : null;
    await logRequest(caller, { method: request.method, path: url.pathname + url.search, status: reply.status, error, ms: Date.now() - started });
    // A busy account gets its webhook retries on time without waiting for the daily run.
    await runDeliveries(caller.merchant.id);
  });
  return NextResponse.json(reply.body, { status: reply.status });
}

export const GET = handle;
export const POST = handle;
