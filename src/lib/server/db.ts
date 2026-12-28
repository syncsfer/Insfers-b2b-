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
