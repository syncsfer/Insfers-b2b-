import 'server-only';
import { createPublicClient, zeroAddress, type Address } from 'viem';
import { HOLD_TOKEN_DECIMALS, HOLDS_ADDRESS, holdsAbi } from '@/lib/holds-contract';
import { holdTerms } from '@/lib/holds';
import { TESTNET_TRANSPORTS } from '@/lib/rpc';
import { fromTokenUnits, type EvmChain } from '@/lib/settlement';
import type { Currency, HoldRecord } from '@/types';
import { newServerId } from './auth';
import { query } from './db';

/**
 * Holds live in an escrow contract. This table keeps what the merchant asked
 * for, and copies the money side from the contract rather than from browsers.
 */
interface Row {
  id: string; user_id: string; chain: EvmChain; currency: Currency; amount: string; merchant_address: Address;
  duration: number; customer_email: string | null; memo: string | null; payer: string | null;
  expires_at: Date | null; captured: string; released: string; canceled: boolean; created_at: Date;
  business_name: string;
}

function toHold(r: Row): HoldRecord {
  const [amount, captured, released] = [r.amount, r.captured, r.released].map(Number);
  const left = amount - captured - released;
  return {
    id: r.id, chain: r.chain, currency: r.currency, amount, captured_amount: captured, released_amount: released,
    merchant_address: r.merchant_address, duration: r.duration, customer_email: r.customer_email, memo: r.memo,
    from_address: r.payer, expires_at: r.expires_at?.toISOString() ?? null, created_at: r.created_at.toISOString(),
    merchant_name: r.business_name,
    status: !r.payer ? (r.canceled ? 'canceled' : 'awaiting_deposit')
      : left > 0 ? (r.expires_at! > new Date() ? 'active' : 'expired')
      : captured > 0 ? 'captured' : 'released',
  };
}

const HOLDS = 'select h.*, u.business_name from holds h join users u on u.id = h.user_id';

export async function createHold(userId: string, h: {
  chain: EvmChain; currency: Currency; amount: number; merchantAddress: string; duration: number;
  email: string | null; memo: string | null;
}) {
  const id = newServerId('hold');
  await query(
    `insert into holds (id, user_id, chain, currency, amount, merchant_address, duration, customer_email, memo)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, userId, h.chain, h.currency, h.amount, h.merchantAddress, h.duration, h.email, h.memo]);
  return id;
}

/** Copies a hold's state from the contract. Leaves the row alone if it cannot be read. */
async function refresh(r: Row) {
  try {
    const client = createPublicClient({ transport: TESTNET_TRANSPORTS[r.chain] });
    const [payer, , , expiresAt, , captured, released] = await client.readContract({
      address: HOLDS_ADDRESS, abi: holdsAbi, functionName: 'holds',
      args: [holdTerms(toHold(r)).id],
    });
    if (payer === zeroAddress) return;
    const minor = (v: bigint) => fromTokenUnits(v, r.currency, HOLD_TOKEN_DECIMALS);
    await query(
      'update holds set payer = $2, expires_at = $3, captured = $4, released = $5 where id = $1',
      [r.id, payer, new Date(Number(expiresAt) * 1000), minor(captured), minor(released)]);
  } catch {
    // Before the contract is on this network there is nothing to read.
  }
}

const OPEN = `(h.payer is null and h.created_at > now() - interval '60 days'
  or h.payer is not null and h.captured + h.released < h.amount)`;

export async function listHolds(userId: string): Promise<HoldRecord[]> {
  const due = await query<Row>(
    `with due as (
       update holds set checked_at = now() where id in (
         select id from holds h where h.user_id = $1 and ${OPEN} and h.checked_at < now() - interval '4 seconds'
         order by h.checked_at limit 5)
       returning *)
     select due.*, '' as business_name from due`, [userId]);
  await Promise.all(due.map(refresh));
  return (await query<Row>(`${HOLDS} where h.user_id = $1 order by h.created_at desc limit 500`, [userId])).map(toHold);
}

/** One hold, for the customer who funds it. Read fresh from the chain. */
export async function publicHold(id: string): Promise<HoldRecord | null> {
  const get = () => query<Row>(`${HOLDS} where h.id = $1`, [id]);
  const [row] = await get();
  if (!row) return null;
  await refresh(row);
  const hold = toHold((await get())[0]);
  return { ...hold, customer_email: null };
}

/** Only before the customer has put money in. */
export const cancelHold = async (userId: string, id: string) =>
  (await query('update holds set canceled = true where id = $1 and user_id = $2 and payer is null returning id', [id, userId])).length > 0;
