import 'server-only';
import { randomBytes } from 'node:crypto';
import { renderNotice } from '@/lib/email';
import { INVITE_ROLES, RANK } from '@/lib/roles';
import type { TeamMember, TeamRole } from '@/types';
import { digest, newServerId, type Account } from './auth';
import { query } from './db';
import { siteUrl } from './http';
import { deliver, sendingProblem } from './mail';

/** The people who can work on a business, besides its owner. */
const INVITE_HOURS = 72;
const MAX_MEMBERS = 50;

export async function listTeam(merchantId: string): Promise<TeamMember[]> {
  const rows = await query<Omit<TeamMember, 'last_active_at' | 'invite_expires_at' | 'created_at'> & Record<'last_active_at' | 'invite_expires_at' | 'created_at', Date | null>>(
    `select id, coalesce(name, business_name) as name, email, 'owner' as role, 'active' as status,
       totp_secret is not null as two_factor_enabled, last_active_at, null as invited_by,
       null::timestamptz as invite_expires_at, created_at, id as user_id
     from users where id = $1
     union all
     select m.id, coalesce(u.name, m.name), m.email, m.role, m.status, coalesce(u.totp_secret is not null, false), u.last_active_at,
       m.invited_by, m.invite_expires_at, m.created_at, m.user_id
     from members m left join users u on u.id = m.user_id where m.merchant_id = $1
     order by created_at`, [merchantId]);
  return rows.map(r => ({
    ...r, last_active_at: r.last_active_at?.toISOString() ?? null,
    invite_expires_at: r.invite_expires_at?.toISOString() ?? null, created_at: r.created_at!.toISOString(),
  }));
}

export const readRole = (v: unknown) => INVITE_ROLES.find(r => r === v) ?? null;
/** Nobody can hand out, or act on, their own level or above. */
export const outranks = (account: Account, role: TeamRole) => RANK[account.role] > RANK[role];

export interface Invited { id: string; url: string; emailed: boolean; reason: string | null }

/** Adds or renews an invitation. The link always comes back, so it can be shared without email. */
export async function invite(account: Account, person: { email: string; name: string; role: TeamRole }): Promise<Invited | string> {
  if (person.email === account.email.toLowerCase()) return 'That is the owner of this business';
  const token = randomBytes(32).toString('base64url');
  const [row] = await query<{ id: string }>(
    `insert into members (id, merchant_id, email, name, role, status, invited_by, invite_hash, invite_expires_at)
     select $1,$2,$3,$4,$5,'invited',$6,$7, now() + make_interval(hours => ${INVITE_HOURS})
       where (select count(*) from members where merchant_id = $2) < ${MAX_MEMBERS}
     on conflict (merchant_id, email) do update set name = excluded.name, role = excluded.role,
       invited_by = excluded.invited_by, invite_hash = excluded.invite_hash, invite_expires_at = excluded.invite_expires_at
       where members.status = 'invited' returning id`,
    [newServerId('tm'), account.id, person.email, person.name, person.role, account.person.name ?? account.person.email, digest(token)]);
  if (!row) return 'They are already on the team, or the team is full';
  const url = `${await siteUrl()}/invite#${token}`;
  const reason = sendingProblem(account);
  if (reason) return { id: row.id, url, emailed: false, reason };
  const sent = await deliver(account.id, {
    kind: 'invite', ref: row.id, fromName: 'Chain Payments', replyTo: account.person.email,
    email: renderNotice(person.email, {
      subject: `Join ${account.businessName} on Chain Payments`, heading: `You are invited to ${account.businessName}`,
      body: `${account.person.name ?? account.person.email} invited you to join as ${person.role}.`,
      button: 'Accept invitation', url, note: `The link works once, for ${INVITE_HOURS} hours.`,
      why: `You are receiving this because someone at ${account.businessName} entered your address.`,
    }),
  });
  return { id: row.id, url, emailed: sent.status === 'sent', reason: sent.error ?? null };
}

export interface Invitation { id: string; merchantId: string; business: string; email: string; name: string; role: TeamRole; userId: string | null }

/** What an invitation link is for, while it still works. */
export async function readInvite(token: unknown): Promise<Invitation | null> {
  if (typeof token !== 'string' || token.length > 100) return null;
  const [row] = await query<Invitation>(
    `select m.id, m.merchant_id as "merchantId", b.business_name as business, m.email, m.name, m.role, u.id as "userId"
     from members m join users b on b.id = m.merchant_id left join users u on u.email = m.email
     where m.invite_hash = $1 and m.status = 'invited' and m.invite_expires_at > now()`, [digest(token)]);
  return row ?? null;
}
