import 'server-only';
import { CATEGORY_ACCENT_NAMES, SUBSCRIPTION_INTERVALS } from '@/lib/catalog-options';
import type { Permission } from '@/lib/roles';
import { isEvmAddress, isSolanaAddress } from '@/lib/settlement';
import { newServerId } from './auth';
import { query, transaction } from './db';
import { isEmail } from './http';
import { isAmount, isChain, isCurrency, readAddress, readHash, readPayout, text } from './validate';

/**
 * Small records a merchant keeps: catalog, saved recipients, wallets and so on.
 *
 * Each kind has one reader that rebuilds the record from the fields it knows,
 * so nothing else a browser sends is ever stored. It returns a sentence for
 * the merchant when something is wrong.
 */
type Data = Record<string, unknown>;
type Reader = (d: Data) => Data | string;

const optional = (v: unknown, max: number) => text(v, max) ?? '';
const optionalEmail = (v: unknown) => (isEmail(v) ? v : null);

const READERS: Record<string, { prefix: string; read: Reader }> = {
  'catalog-items': {
    prefix: 'item',
    read: d => {
      const name = text(d.name, 120);
      if (!name) return 'Enter a name';
      if (!isCurrency(d.currency)) return 'Unknown currency';
      if (!isAmount(d.price)) return 'Enter a price';
      return {
        name, price: d.price, currency: d.currency,
        description: optional(d.description, 500), sku: optional(d.sku, 60),
        type: d.type === 'service' ? 'service' : 'product',
        category_id: optional(d.category_id, 60), unit: optional(d.unit, 40) || 'each',
        active: d.active !== false,
      };
    },
  },
  'catalog-categories': {
    prefix: 'cat',
    read: d => {
      const name = text(d.name, 80);
      if (!name) return 'Enter a name';
      return {
        name, description: optional(d.description, 300),
        accent: CATEGORY_ACCENT_NAMES.find(a => a === d.accent) ?? 'blue',
      };
    },
  },
  recipients: {
    prefix: 'rcpt',
    read: d => {
      const label = text(d.label, 80);
      const fullName = text(d.full_name, 120);
      if (!label || !fullName) return 'Enter a label and a full name';
      if (!isChain(d.chain)) return 'Choose a network';
      const address = readAddress(d.address, d.chain);
      if (!address) return 'Enter a wallet address for that network';
      return { label, full_name: fullName, email: optionalEmail(d.email), address, chain: d.chain };
    },
  },
  wallets: {
    prefix: 'w',
    read: d => {
      const label = text(d.label, 80);
      if (!label) return 'Enter a label';
      const address = text(d.address, 60);
      if (!isEvmAddress(address) && !isSolanaAddress(address)) return 'Enter a valid wallet address';
      return { label, address };
    },
  },
  /** Notes about a customer. Who they are comes from their payments. */
  customers: {
    prefix: 'cus',
    read: d => {
      const key = text(d.key, 260);
      if (!key) return 'Unknown customer';
      const wallets = Array.isArray(d.wallets) ? d.wallets.flatMap(w => text(w, 60) ?? []).slice(0, 50) : [];
      return {
        key, label: optional(d.label, 80), blocked: d.blocked === true,
        wallets: wallets.map(w => (w.startsWith('0x') ? w.toLowerCase() : w)),
      };
    },
  },
  plans: {
    prefix: 'plan',
    read: d => {
      const name = text(d.name, 80);
      if (!name) return 'Enter a plan name';
      if (!isCurrency(d.currency)) return 'Unknown currency';
      if (!isAmount(d.amount)) return 'Enter a price';
      const interval = SUBSCRIPTION_INTERVALS.find(i => i === d.interval);
      if (!interval) return 'Choose how often to bill';
      const trial = Number(d.trial_days ?? 0);
      if (!Number.isInteger(trial) || trial < 0 || trial > 365) return 'Enter a trial of 0 to 365 days';
      return { name, amount: d.amount, currency: d.currency, interval, trial_days: trial, active: d.active !== false };
    },
  },
  /** A marketplace seller, who may fill in their own wallets from a link. */
  accounts: {
    prefix: 'acct',
    read: d => {
      const name = text(d.business_name, 120);
      if (!name) return 'Enter a business name';
      const payout = readPayout({ evm: text(d.evm, 60), solana: text(d.solana, 60) });
      if ((d.evm && !payout.evm) || (d.solana && !payout.solana)) return 'Enter a valid wallet address';
      const bps = Number(d.share_bps ?? 0);
      if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) return 'Enter a share between 0% and 100%';
      return {
        business_name: name, email: optionalEmail(d.email), ...payout, share_bps: bps,
        suspended: d.suspended === true,
      };
    },
  },
  agents: {
    prefix: 'ag',
    read: d => {
      const name = text(d.name, 80);
      if (!name) return 'Enter a name';
      const permissions = AGENT_PERMISSIONS.filter(p => Array.isArray(d.permissions) && d.permissions.includes(p));
      if (!permissions.length) return 'Choose at least one thing it may do';
      if (!isAmount(d.tx_limit) || !isAmount(d.daily_limit)) return 'Enter spending limits above zero';
      return {
        name, description: optional(d.description, 300), permissions,
        tx_limit: d.tx_limit, daily_limit: d.daily_limit, paused: d.paused === true,
      };
    },
  },
  bridges: {
    prefix: 'br',
    read: d => {
      if (!isChain(d.from) || !isChain(d.to) || d.from === 'solana' || d.to === 'solana' || d.from === d.to) {
        return 'Choose two different networks';
      }
      const recipient = readAddress(d.recipient, d.to);
      const burnHash = readHash(d.burn_hash, d.from);
      if (!isAmount(d.amount) || !recipient || !burnHash) return 'Invalid bridge transfer';
      return {
        from: d.from, to: d.to, amount: d.amount, recipient, burn_hash: burnHash,
        mint_hash: readHash(d.mint_hash, d.to),
      };
    },
  },
  /** Items ticked off in the Action Center. */
  dismissed: {
    prefix: 'dis',
    read: d => {
      const key = text(d.key, 120);
      return key ? { key } : 'Unknown item';
    },
  },
};

export const AGENT_PERMISSIONS = ['create_invoice', 'collect_payment', 'send_payment', 'issue_refund', 'monitor_activity'];

/** Kinds a merchant may only have one of per key. Saving again updates it. */
const KEYED = ['customers', 'dismissed'];
const MAX_PER_KIND = 5_000;

/** What it takes to change each kind. Anything not listed is part of selling. */
const NEEDS: Record<string, Permission> = {
  recipients: 'money', accounts: 'money', bridges: 'money', agents: 'agents', wallets: 'settings', dismissed: 'read',
};
export const needFor = (kind: string): Permission => (Object.hasOwn(NEEDS, kind) ? NEEDS[kind] : 'sell');

export const isKind = (kind: string) => Object.hasOwn(READERS, kind);

interface Row { id: string; data: Data; created_at: Date }
const toRecord = (r: Row) => ({ ...r.data, id: r.id, created_at: r.created_at.toISOString() });

export async function listRecords(userId: string, kind: string) {
  const rows = await query<Row>(
    `select id, data, created_at from records where user_id = $1 and kind = $2
     order by created_at desc limit ${MAX_PER_KIND}`, [userId, kind]);
  return rows.map(toRecord);
}

export async function createRecord(userId: string, kind: string, input: Data): Promise<{ id: string } | string> {
  const { prefix, read } = READERS[kind];
  const data = read(input);
  if (typeof data === 'string') return data;
  if (KEYED.includes(kind)) {
    const [existing] = await query<{ id: string }>(
      `update records set data = $4 where user_id = $1 and kind = $2 and data->>'key' = $3 returning id`,
      [userId, kind, data.key, JSON.stringify(data)]);
    if (existing) return existing;
  }
  const id = newServerId(prefix);
  const added = await query(
    `insert into records (id, user_id, kind, data) select $1, $2, $3, $4
     where (select count(*) from records where user_id = $2 and kind = $3) < ${MAX_PER_KIND} returning id`,
    [id, userId, kind, JSON.stringify(data)]);
  return added.length ? { id } : 'You have reached the limit for this list';
}

/** Changes some fields. The result still has to make a valid record. */
export async function updateRecord(userId: string, kind: string, id: string, changes: Data) {
  return transaction(async c => {
    const { rows } = await c.query<Row>(
      'select id, data, created_at from records where id = $1 and user_id = $2 and kind = $3 for update',
      [id, userId, kind]);
    if (!rows[0]) return null;
    const data = READERS[kind].read({ ...rows[0].data, ...changes });
    if (typeof data === 'string') return data;
    await c.query('update records set data = $2 where id = $1', [id, JSON.stringify(data)]);
    return { ok: true };
  });
}

export const deleteRecord = async (userId: string, kind: string, id: string) =>
  (await query('delete from records where id = $1 and user_id = $2 and kind = $3 returning id', [id, userId, kind])).length > 0;

export async function getRecord(userId: string, kind: string, id: string) {
  const [row] = await query<Row>(
    'select id, data, created_at from records where id = $1 and user_id = $2 and kind = $3', [id, userId, kind]);
  return row ? toRecord(row) as Data & { id: string } : null;
}
