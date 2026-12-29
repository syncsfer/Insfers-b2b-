import { NextResponse } from 'next/server';
import { can } from '@/lib/roles';
import { query } from '@/lib/server/db';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { readSettings } from '@/lib/server/settings';
import { readPayout, text } from '@/lib/server/validate';

/** Saves any of: the business name, where it is paid, sections of its settings, the person's own name. */
export const PATCH = (request: Request) => withAccount('read', async account => {
  const body = await readJson(request);
  if (!body) return problem(400, 'Invalid request');
  if (body.payout !== undefined && !can(account.role, 'wallets')) return problem(403, 'Only the owner can change settlement wallets');
  if ((body.businessName !== undefined || body.settings !== undefined) && !can(account.role, 'settings')) {
    return problem(403, 'Only the owner or an admin can change settings');
  }
  const name = body.businessName === undefined ? null : text(body.businessName, 80);
  if (body.businessName !== undefined && !name) return problem(400, 'Enter a business name');
  const settings = body.settings === undefined ? null : readSettings(body.settings);
  if (typeof settings === 'string') return problem(400, settings);
  const payout = body.payout === undefined ? null : readPayout(body.payout);

  await query(
    `update users set business_name = coalesce($2, business_name), payout = coalesce($3, payout),
       settings = settings || coalesce($4, '{}'::jsonb) where id = $1`,
    [account.id, name, payout && JSON.stringify(payout), settings && JSON.stringify(settings)]);
  if (body.personName !== undefined) {
    await query('update users set name = $2 where id = $1', [account.person.id, text(body.personName, 80)]);
  }
  return NextResponse.json({ ok: true });
});
