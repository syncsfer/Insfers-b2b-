import { NextResponse } from 'next/server';
import type { Account } from '@/lib/server/auth';
import { query } from '@/lib/server/db';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { outranks, readRole } from '@/lib/server/team';
import type { TeamRole } from '@/types';

type Context = { params: Promise<{ id: string }> };

/** The member, if this person may act on them. */
async function manageable(account: Account, id: string) {
  const [row] = await query<{ id: string; role: TeamRole; status: string }>(
    'select id, role, status from members where id = $1 and merchant_id = $2', [id, account.id]);
  return row && outranks(account, row.role) ? row : null;
}

/** Changes a member's role, or suspends and restores them. Takes effect on their next click. */
export const PATCH = (request: Request, { params }: Context) => withAccount('team', async account => {
  const member = await manageable(account, (await params).id);
  if (!member) return problem(403, 'You cannot change that person');
  const body = await readJson(request);
  const role = body?.role === undefined ? member.role : readRole(body.role);
  if (!role || !outranks(account, role)) return problem(403, 'You can only give roles below your own');
  const status = body?.status === undefined ? member.status : body.status;
  if (status !== member.status && (member.status === 'invited' || (status !== 'active' && status !== 'suspended'))) {
    return problem(400, 'Unknown status');
  }
  await query('update members set role = $2, status = $3 where id = $1', [member.id, role, status]);
  return NextResponse.json({ ok: true });
});

export const DELETE = (_: Request, { params }: Context) => withAccount('team', async account => {
  const member = await manageable(account, (await params).id);
  if (!member) return problem(403, 'You cannot remove that person');
  await query('delete from members where id = $1', [member.id]);
  return NextResponse.json({ ok: true });
});
