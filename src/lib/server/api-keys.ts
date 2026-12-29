import 'server-only';
import { randomBytes } from 'node:crypto';
import { IS_TESTNET } from '@/lib/settlement';
import { agentFor, type Agent } from './agents';
import { digest, merchantColumns, newServerId, toMerchant, type Merchant, type MerchantRow } from './auth';
import { query } from './db';

/** Secret keys for a merchant's own server. Shown once, and only the hash is kept. */
export type KeyAccess = 'full' | 'read';
const MAX_KEYS = 20;

export async function createKey(userId: string, name: string, access: KeyAccess, by: string) {
  const key = `cp_${IS_TESTNET ? 'test' : 'live'}_${randomBytes(24).toString('hex')}`;
  const id = newServerId('key');
  const [row] = await query(
    `insert into api_keys (id, user_id, name, token_hash, hint, access, created_by) select $1,$2,$3,$4,$5,$6,$7
     where (select count(*) from api_keys where user_id = $2) < ${MAX_KEYS} returning id`,
    [id, userId, name, digest(key), `${key.slice(0, 11)}…${key.slice(-4)}`, access, by]);
  return row ? { id, key } : null;
}

export const listKeys = async (userId: string) =>
  (await query<{ created_at: Date; last_used_at: Date | null }>(
    `select id, name, hint, access, created_by, created_at, last_used_at from api_keys
     where user_id = $1 order by created_at desc`, [userId])).map(k => ({
    ...k, created_at: k.created_at.toISOString(), last_used_at: k.last_used_at?.toISOString() ?? null,
  }));

export const deleteKey = async (userId: string, id: string) =>
  (await query('delete from api_keys where id = $1 and user_id = $2 returning id', [id, userId])).length > 0;

/** Whoever is calling the API: a merchant's own server, or one of their agents. */
export interface Caller {
  /** For limits. */
  id: string;
  name: string;
  merchant: Merchant;
  access: KeyAccess;
  agent: Agent | null;
}

export async function callerFor(request: Request): Promise<Caller | null> {
  const key = request.headers.get('authorization')?.match(/^Bearer (cp_(agent|test|live)_[0-9a-f]{48})$/);
  if (!key) return null;
  if (key[2] === 'agent') {
    const found = await agentFor(key[1]);
    return found && { id: found.agent.id, name: found.agent.name, merchant: found.merchant, access: 'full', agent: found.agent };
  }
  const [row] = await query<MerchantRow & { key_id: string; key_name: string; access: KeyAccess; stale: boolean }>(
    `select k.id as key_id, k.name as key_name, k.access, ${merchantColumns('u')},
       coalesce(k.last_used_at < now() - interval '1 minute', true) as stale
     from api_keys k join users u on u.id = k.user_id where k.token_hash = $1`, [digest(key[1])]);
  if (!row) return null;
  if (row.stale) await query('update api_keys set last_used_at = now() where id = $1', [row.key_id]);
  return { id: row.key_id, name: row.key_name, merchant: toMerchant(row), access: row.access, agent: null };
}

export async function logRequest(caller: Caller, r: { method: string; path: string; status: number; error: string | null; ms: number }) {
  await query(
    'insert into api_requests (id, user_id, key_name, method, path, status, error, ms) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [newServerId('req'), caller.merchant.id, caller.name, r.method, r.path.slice(0, 300), r.status, r.error, r.ms]);
}

export const listRequests = async (userId: string) =>
  (await query<{ created_at: Date }>(
    `select id, key_name, method, path, status, error, ms, created_at from api_requests
     where user_id = $1 order by created_at desc limit 200`, [userId])).map(r => ({ ...r, created_at: r.created_at.toISOString() }));
