import 'server-only';
import { randomBytes } from 'node:crypto';
import { toUsdCents } from '@/lib/currencies';
import type { Currency } from '@/types';
import { digest, newServerId, type Account } from './auth';
import { getRecord } from './collections';
import { query } from './db';

/**
 * Agents work through the API with a key of their own.
 *
 * They can prepare things, never move money: a transfer or refund an agent
 * asks for waits in the dashboard until the merchant signs it.
 */
export interface Agent {
  id: string; name: string; permissions: string[]; tx_limit: number; daily_limit: number; paused: boolean;
}

/** Replaces the agent's key. The key itself is shown once and never stored. */
export async function issueKey(userId: string, agentId: string): Promise<string | null> {
  if (!await getRecord(userId, 'agents', agentId)) return null;
  const key = `cp_agent_${randomBytes(24).toString('hex')}`;
  await query('delete from agent_keys where agent_id = $1', [agentId]);
  await query('insert into agent_keys (token_hash, agent_id, user_id) values ($1, $2, $3)', [digest(key), agentId, userId]);
  return key;
}

export async function agentFor(request: Request): Promise<{ agent: Agent; account: Account } | null> {
  const key = request.headers.get('authorization')?.match(/^Bearer (cp_agent_[0-9a-f]{48})$/)?.[1];
  if (!key) return null;
  const [row] = await query<{ id: string; data: Omit<Agent, 'id'>; user_id: string; email: string; business_name: string; payout: Account['payout'] }>(
    `select r.id, r.data, u.id as user_id, u.email, u.business_name, u.payout
     from agent_keys k join records r on r.id = k.agent_id join users u on u.id = k.user_id
     where k.token_hash = $1`, [digest(key)]);
  return row ? {
    agent: { ...row.data, id: row.id },
    account: { id: row.user_id, email: row.email, businessName: row.business_name, payout: row.payout },
  } : null;
}

/** Why this amount is over the agent's limits, or null. Limits are in US cents. */
export async function overLimit(userId: string, agent: Agent, amount: number, currency: Currency): Promise<string | null> {
  const usd = toUsdCents(amount, currency);
  if (usd > agent.tx_limit) return 'That is over this agent’s limit for one transfer';
  const today = await query<{ amount: string; currency: Currency }>(
    `select amount, currency from transfers where user_id = $1 and details->>'agentId' = $2
       and status <> 'canceled' and created_at > date_trunc('day', now())`, [userId, agent.id]);
  const used = today.reduce((sum, t) => sum + toUsdCents(Number(t.amount), t.currency), 0);
  return used + usd > agent.daily_limit ? 'That is over this agent’s limit for today' : null;
}

export async function logActivity(userId: string, agentId: string, a: {
  action: string; summary: string; ok: boolean; amount?: number; currency?: Currency; ref?: string;
}) {
  await query(
    `insert into agent_activity (id, user_id, agent_id, action, summary, ok, amount, currency, ref)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [newServerId('act'), userId, agentId, a.action, a.summary, a.ok, a.amount ?? null, a.currency ?? null, a.ref ?? null]);
}

export async function listActivity(userId: string) {
  const rows = await query<{ amount: string | null; created_at: Date }>(
    `select id, agent_id, action, summary, ok, amount, currency, ref, created_at from agent_activity
     where user_id = $1 order by created_at desc limit 500`, [userId]);
  return rows.map(r => ({ ...r, amount: r.amount === null ? null : Number(r.amount), created_at: r.created_at.toISOString() }));
}
