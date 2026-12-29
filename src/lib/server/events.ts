import 'server-only';
import { createHmac, randomBytes } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { RETRY_MINUTES, WEBHOOK_EVENTS, type EventType } from '@/lib/webhook-events';
import { newServerId } from './auth';
import { paged, query, transaction, type Page } from './db';

/** Events, and telling the merchant's own servers about them. */

const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const TIMEOUT_MS = 10_000;
export const MAX_ENDPOINTS = 10;

interface EventRow { id: string; type: string; data: unknown; created_at: Date }
const toEvent = (r: EventRow) => ({ object: 'event', id: r.id, type: r.type, created_at: r.created_at.toISOString(), data: r.data });

/** Saves an event and sends it to every endpoint that asked for its kind. */
export async function emit(userId: string, type: EventType, data: unknown) {
  await save(userId, type, data, `active and events ? $4`, type);
}

/** Sends a made-up event to one endpoint, to show that it works. */
export async function pingEndpoint(userId: string, endpointId: string) {
  await save(userId, 'test.ping', { message: 'Your webhook endpoint is working.' }, 'active and id = $4', endpointId);
}

async function save(userId: string, type: string, data: unknown, which: string, value: string) {
  const id = newServerId('evt');
  await transaction(async c => {
    await c.query('insert into events (id, user_id, type, data) values ($1,$2,$3,$4)', [id, userId, type, JSON.stringify(data)]);
    await c.query(
      `insert into deliveries (id, user_id, endpoint_id, event_id, status)
       select 'del_' || md5($1 || id), user_id, id, $1, $3 from webhook_endpoints where user_id = $2 and ${which}`,
      [id, userId, 'pending', value]);
  });
  await runDeliveries(userId);
}

export async function listEvents(userId: string, page: Page = {}) {
  const p = paged('events', 'e', page, 100);
  return (await query<EventRow>(`select e.* from events e where e.user_id = $1 and ${p.where} ${p.order}`, [userId, ...p.values])).map(toEvent);
}

/** Makes every attempt that is due, for one merchant or for all of them. */
export async function runDeliveries(userId: string | null = null) {
  // Pushed into the future before trying, so two runs never send the same one.
  const due = await query<{ id: string; attempts: number; url: string; secret: string } & Record<'event_id' | 'type', string> & { data: unknown; event_at: Date }>(
    `with due as (
       update deliveries set attempts = attempts + 1, next_at = now() + interval '3 minutes' where id in (
         select d.id from deliveries d join webhook_endpoints w on w.id = d.endpoint_id and w.active
         where d.status = 'pending' and d.next_at <= now() and ($1::text is null or d.user_id = $1)
         order by d.next_at limit 25 for update of d skip locked)
       returning *)
     select due.id, due.attempts, due.event_id, w.url, w.secret, e.type, e.data, e.created_at as event_at
     from due join webhook_endpoints w on w.id = due.endpoint_id join events e on e.id = due.event_id`, [userId]);
  await Promise.all(due.map(async d => {
    const body = JSON.stringify(toEvent({ id: d.event_id, type: d.type, data: d.data, created_at: d.event_at }));
    const started = Date.now();
    const { status, error } = await send(d.url, d.secret, body).catch((e: Error) => ({ status: null, error: e.message }));
    const ok = status !== null && status >= 200 && status < 300;
    const over = d.attempts >= MAX_ATTEMPTS;
    await query(
      `update deliveries set status = $2, response_status = $3, ms = $4, error = $5,
         next_at = now() + make_interval(mins => $6) where id = $1`,
      [d.id, ok ? 'succeeded' : over ? 'failed' : 'pending', status, Date.now() - started,
        ok ? null : (error ?? `Answered ${status}`).slice(0, 300), RETRY_MINUTES[d.attempts - 1] ?? 0]);
  }));
}

export function sign(secret: string, timestamp: number, body: string) {
  return createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

const allowPrivate = () => process.env.WEBHOOKS_ALLOW_PRIVATE === 'true';

/** Addresses inside a network. A merchant's URL must never reach these from our servers. */
const PRIVATE = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
] as const) PRIVATE.addSubnet(net, bits, 'ipv4');

/** Only ordinary public IPv6 (2000::/3), less the ranges that wrap an IPv4 address. */
const PUBLIC6 = new BlockList();
PUBLIC6.addSubnet('2000::', 3, 'ipv6');
const WRAPPED6 = new BlockList();
WRAPPED6.addSubnet('2002::', 16, 'ipv6');
WRAPPED6.addSubnet('2001::', 23, 'ipv6');
WRAPPED6.addSubnet('2001:db8::', 32, 'ipv6');

export const isPublicAddress = (ip: string) =>
  isIP(ip) === 4 ? !PRIVATE.check(ip, 'ipv4') : isIP(ip) === 6 && PUBLIC6.check(ip, 'ipv6') && !WRAPPED6.check(ip, 'ipv6');

/** Checks the address actually being connected to, so a name cannot change its answer in between. */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, '', 4);
    if (!addresses.length || (!allowPrivate() && !addresses.every(a => isPublicAddress(a.address)))) {
      return callback(new Error('That address is not on the public internet'), '', 4);
    }
    if (options.all) return (callback as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
};

/** Why this URL cannot be an endpoint, or null. */
export function urlProblem(value: unknown): string | null {
  let url: URL;
  try { url = new URL(String(value)); } catch { return 'Enter a full URL, starting with https://'; }
  if (String(value).length > 500) return 'That URL is too long';
  if (url.username || url.password) return 'The URL cannot contain a username or password';
  if (allowPrivate()) return null;
  if (url.protocol !== 'https:') return 'The URL must start with https://';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) ? !isPublicAddress(host) : !host.includes('.') || /\.(local|localhost|internal)$/i.test(host)) {
    return 'That address is not on the public internet';
  }
  return null;
}

function send(url: string, secret: string, body: string): Promise<{ status: number | null; error?: string }> {
  const problem = urlProblem(url);
  if (problem) return Promise.resolve({ status: null, error: problem });
  const timestamp = Math.floor(Date.now() / 1000);
  return new Promise(resolve => {
    const request = (url.startsWith('https:') ? https : http).request(url, {
      method: 'POST', lookup: guardedLookup, timeout: TIMEOUT_MS, signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        'content-type': 'application/json', 'content-length': Buffer.byteLength(body), 'user-agent': 'ChainPayments-Webhooks/1',
        'chain-signature': `t=${timestamp},v1=${sign(secret, timestamp, body)}`,
      },
    }, response => {
      // The status is the answer. Whatever follows is not read.
      resolve({ status: response.statusCode ?? null });
      response.destroy();
    });
    request.on('error', e => resolve({ status: null, error: e.name === 'AbortError' || e.name === 'TimeoutError' ? 'No answer within 10 seconds' : e.message }));
    request.end(body);
  });
}

interface EndpointRow {
  id: string; url: string; description: string | null; events: string[]; secret: string; active: boolean; created_at: Date;
  last_at: Date | null; ok: number; total: number;
}

export async function listEndpoints(userId: string) {
  const rows = await query<EndpointRow>(
    `select w.*, max(d.created_at) as last_at, count(d.id) filter (where d.status = 'succeeded')::int as ok,
       count(d.id) filter (where d.attempts > 0)::int as total
     from webhook_endpoints w left join deliveries d on d.endpoint_id = w.id
     where w.user_id = $1 group by w.id order by w.created_at desc`, [userId]);
  return rows.map(({ last_at, ok, total, created_at, ...w }) => ({
    ...w, created_at: created_at.toISOString(), last_delivery_at: last_at?.toISOString() ?? null,
    success_rate: total ? Math.round((ok / total) * 100) : null,
  }));
}

/** The kinds asked for, or null if any is unknown or there are none. */
export function readEvents(v: unknown): EventType[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const known = WEBHOOK_EVENTS.map(e => e.type).filter(t => v.includes(t));
  return known.length === new Set(v).size ? known : null;
}

export async function createEndpoint(userId: string, url: string, events: EventType[], description: string | null) {
  const id = newServerId('we');
  const secret = `whsec_${randomBytes(24).toString('hex')}`;
  const [row] = await query(
    `insert into webhook_endpoints (id, user_id, url, events, secret, description) select $1,$2,$3,$4,$5,$6
     where (select count(*) from webhook_endpoints where user_id = $2) < ${MAX_ENDPOINTS} returning id`,
    [id, userId, url, JSON.stringify(events), secret, description]);
  return row ? { id, secret } : null;
}

export async function updateEndpoint(userId: string, id: string, c: { url?: string; events?: EventType[]; active?: boolean }) {
  return (await query(
    `update webhook_endpoints set url = coalesce($3, url), events = coalesce($4, events), active = coalesce($5, active)
     where id = $1 and user_id = $2 returning id`,
    [id, userId, c.url ?? null, c.events ? JSON.stringify(c.events) : null, c.active ?? null])).length > 0;
}

export const deleteEndpoint = async (userId: string, id: string) =>
  (await query('delete from webhook_endpoints where id = $1 and user_id = $2 returning id', [id, userId])).length > 0;

export async function listDeliveries(userId: string) {
  const rows = await query<{ created_at: Date; next_at: Date; status: string }>(
    `select d.id, d.endpoint_id, d.event_id, d.status, d.attempts, d.next_at, d.response_status, d.ms, d.error, d.created_at,
       w.url, e.type, e.data
     from deliveries d join webhook_endpoints w on w.id = d.endpoint_id join events e on e.id = d.event_id
     where d.user_id = $1 order by d.created_at desc limit 200`, [userId]);
  return rows.map(r => ({ ...r, created_at: r.created_at.toISOString(), next_at: r.status === 'pending' ? r.next_at.toISOString() : null }));
}

export async function redeliver(userId: string, id: string): Promise<boolean> {
  const [row] = await query(
    `update deliveries set status = 'pending', attempts = 0, next_at = now() where id = $1 and user_id = $2 returning id`, [id, userId]);
  if (row) await runDeliveries(userId);
  return !!row;
}
