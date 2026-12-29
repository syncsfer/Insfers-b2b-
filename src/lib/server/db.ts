import 'server-only';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';

/**
 * Postgres, when one is connected.
 *
 * Vercel's Neon integration sets DATABASE_URL. Without it the app keeps
 * running on sample data held in the browser, so a deployment is never broken
 * by the database not being there yet.
 */
const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;

export const hasDatabase = () => !!url;

const SCHEMA = `
  create table if not exists users (
    id text primary key,
    email text not null unique,
    password_hash text not null,
    business_name text not null,
    created_at timestamptz not null default now()
  );
  create table if not exists sessions (
    token_hash text primary key,
    user_id text not null references users(id) on delete cascade,
    expires_at timestamptz not null
  );
  create table if not exists attempts (
    key text not null,
    at timestamptz not null default now()
  );
  create index if not exists attempts_key on attempts (key, at);
  create table if not exists payment_links (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    name text not null,
    amount bigint,
    currency text not null,
    chains jsonb not null,
    payout jsonb not null,
    active boolean not null default true,
    created_at timestamptz not null default now()
  );
  create index if not exists payment_links_user on payment_links (user_id, created_at desc);
  create table if not exists invoices (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    customer_email text not null,
    amount bigint not null,
    currency text not null,
    status text not null,
    due_date timestamptz not null,
    paid_at timestamptz,
    payment_id text,
    items jsonb not null,
    memo text,
    payout jsonb not null,
    created_at timestamptz not null default now()
  );
  create index if not exists invoices_user on invoices (user_id, created_at desc);
  -- 'submitted' rows are a payer's unverified claim and are never shown.
  create table if not exists payments (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    entity_id text not null,
    chain text not null,
    hash text not null,
    status text not null check (status in ('submitted', 'succeeded')),
    amount bigint,
    currency text not null,
    from_address text,
    to_address text,
    customer_email text,
    created_at timestamptz not null default now(),
    confirmed_at timestamptz,
    checked_at timestamptz not null default now(),
    unique (chain, hash)
  );
  create index if not exists payments_user on payments (user_id, status, created_at desc);
  create index if not exists payments_entity on payments (entity_id, status);
  -- Simple things a merchant owns, one shape per kind. See collections.ts.
  create table if not exists records (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    kind text not null,
    data jsonb not null,
    created_at timestamptz not null default now()
  );
  create index if not exists records_user on records (user_id, kind, created_at desc);
  -- Money going out: sends, refunds and marketplace payouts. The merchant signs
  -- each one, and it is only 'completed' once the chain shows it.
  create table if not exists transfers (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    kind text not null check (kind in ('send', 'refund', 'payout')),
    ref text,
    chain text not null,
    currency text not null,
    amount bigint not null,
    to_address text,
    label text,
    memo text,
    status text not null check (status in ('ready', 'submitted', 'completed', 'canceled')),
    hash text,
    from_address text,
    details jsonb not null default '{}',
    created_at timestamptz not null default now(),
    confirmed_at timestamptz,
    checked_at timestamptz not null default now()
  );
  create index if not exists transfers_user on transfers (user_id, created_at desc);
  create index if not exists transfers_ref on transfers (ref);
  create table if not exists holds (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    chain text not null,
    currency text not null,
    amount bigint not null,
    merchant_address text not null,
    duration integer not null,
    customer_email text,
    memo text,
    payer text,
    expires_at timestamptz,
    captured bigint not null default 0,
    released bigint not null default 0,
    canceled boolean not null default false,
    checked_at timestamptz not null default 'epoch',
    created_at timestamptz not null default now()
  );
  create index if not exists holds_user on holds (user_id, created_at desc);
  -- Only the hash of an agent's key is kept.
  create table if not exists agent_keys (
    token_hash text primary key,
    agent_id text not null references records(id) on delete cascade,
    user_id text not null references users(id) on delete cascade
  );
  create table if not exists agent_activity (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    agent_id text not null,
    action text not null,
    summary text not null,
    ok boolean not null,
    amount bigint,
    currency text,
    ref text,
    created_at timestamptz not null default now()
  );
  create index if not exists agent_activity_user on agent_activity (user_id, created_at desc);
  alter table users add column if not exists payout jsonb;
  -- The subscription or agent that created it, when a person did not.
  alter table invoices add column if not exists source text;
  alter table users add column if not exists settings jsonb not null default '{}';
  alter table users add column if not exists name text;
  alter table users add column if not exists email_verified_at timestamptz;
  alter table users add column if not exists last_active_at timestamptz;
  -- Signed up from a team invitation, so has no business of their own.
  alter table users add column if not exists member_only boolean not null default false;
  alter table users add column if not exists totp_secret text;
  alter table users add column if not exists totp_pending text;
  -- The last code used, so one that was watched being typed cannot be used again.
  alter table users add column if not exists totp_step bigint;
  alter table users add column if not exists recovery_codes jsonb;
  -- The business being worked on. Empty means the person's own.
  alter table sessions add column if not exists merchant_id text references users(id) on delete cascade;
  create table if not exists members (
    id text primary key,
    merchant_id text not null references users(id) on delete cascade,
    user_id text references users(id) on delete cascade,
    email text not null,
    name text not null,
    role text not null check (role in ('admin', 'finance', 'developer', 'viewer')),
    status text not null check (status in ('invited', 'active', 'suspended')),
    invited_by text,
    invite_hash text unique,
    invite_expires_at timestamptz,
    created_at timestamptz not null default now(),
    unique (merchant_id, email)
  );
  create index if not exists members_user on members (user_id);
  -- One-time links: password resets and confirming an email address.
  create table if not exists email_tokens (
    token_hash text primary key,
    user_id text not null references users(id) on delete cascade,
    purpose text not null,
    expires_at timestamptz not null
  );
  -- Every email sent. 'dedupe' stops an automatic one going out twice.
  create table if not exists emails (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    kind text not null,
    ref text,
    to_address text not null,
    subject text not null,
    status text not null check (status in ('sending', 'sent', 'failed')),
    error text,
    provider_id text,
    dedupe text unique,
    created_at timestamptz not null default now()
  );
  create index if not exists emails_user on emails (user_id, created_at desc);
  create index if not exists emails_ref on emails (ref);
  create table if not exists api_keys (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    name text not null,
    token_hash text not null unique,
    hint text not null,
    access text not null check (access in ('full', 'read')),
    created_by text,
    last_used_at timestamptz,
    created_at timestamptz not null default now()
  );
  create index if not exists api_keys_user on api_keys (user_id);
  create table if not exists api_requests (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    key_name text not null,
    method text not null,
    path text not null,
    status integer not null,
    error text,
    ms integer not null,
    created_at timestamptz not null default now()
  );
  create index if not exists api_requests_user on api_requests (user_id, created_at desc);
  create table if not exists idempotency (
    user_id text not null references users(id) on delete cascade,
    key text not null,
    request text not null,
    status integer,
    response jsonb,
    created_at timestamptz not null default now(),
    primary key (user_id, key)
  );
  create table if not exists events (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    type text not null,
    data jsonb not null,
    created_at timestamptz not null default now()
  );
  create index if not exists events_user on events (user_id, created_at desc);
  create table if not exists webhook_endpoints (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    url text not null,
    description text,
    events jsonb not null,
    secret text not null,
    active boolean not null default true,
    created_at timestamptz not null default now()
  );
  create index if not exists webhook_endpoints_user on webhook_endpoints (user_id);
  create table if not exists deliveries (
    id text primary key,
    user_id text not null references users(id) on delete cascade,
    endpoint_id text not null references webhook_endpoints(id) on delete cascade,
    event_id text not null references events(id) on delete cascade,
    status text not null check (status in ('pending', 'succeeded', 'failed')),
    attempts integer not null default 0,
    next_at timestamptz not null default now(),
    response_status integer,
    ms integer,
    error text,
    created_at timestamptz not null default now()
  );
  create index if not exists deliveries_user on deliveries (user_id, created_at desc);
  create index if not exists deliveries_due on deliveries (next_at) where status = 'pending';
`;

// Kept on globalThis so dev reloads do not leak a pool each time.
const shared = globalThis as unknown as { cpPool?: Pool; cpReady?: Promise<void> };

async function pool(): Promise<Pool> {
  if (!url) throw new Error('No database is connected');
  const p = shared.cpPool ??= new Pool({
    connectionString: url, max: 5, idleTimeoutMillis: 10_000, connectionTimeoutMillis: 10_000,
  });
  shared.cpReady ??= migrate(p).catch(error => {
    shared.cpReady = undefined; // retry on the next request
    throw error;
  });
  await shared.cpReady;
  return p;
}

async function inTransaction<T>(p: Pool, work: (c: PoolClient) => Promise<T>): Promise<T> {
  const client = await p.connect();
  try {
    await client.query('begin');
    const result = await work(client);
    await client.query('commit');
    return result;
  } catch (error) {
    await client.query('rollback').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Creates missing tables. The lock stops two cold starts racing each other. */
const migrate = (p: Pool) => inTransaction(p, async c => {
  await c.query('select pg_advisory_xact_lock(7203114)');
  await c.query(SCHEMA);
});

export async function query<R extends QueryResultRow>(text: string, values: unknown[] = []): Promise<R[]> {
  return (await (await pool()).query<R>(text, values)).rows;
}

export async function transaction<T>(work: (c: PoolClient) => Promise<T>): Promise<T> {
  return inTransaction(await pool(), work);
}

/** Which part of a list to read: one row by id, or a page after another row. */
export interface Page { id?: string; after?: string; limit?: number }

/** Narrows a list, given that $1 is the owner. Newest first. */
export function paged(table: string, alias: string, page: Page, max: number, column = 'created_at') {
  return {
    where: `($2::text is null or ${alias}.id = $2) and ($3::text is null or (${alias}.${column}, ${alias}.id) <
      (select ${column}, id from ${table} where id = $3 and user_id = $1))`,
    order: `order by ${alias}.${column} desc, ${alias}.id desc limit $4`,
    values: [page.id ?? null, page.after ?? null, page.limit ?? max],
  };
}
