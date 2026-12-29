import type { TeamRole } from '@/types';

/** What each role may do. The server checks these; the browser only uses them to hide buttons. */
export type Permission =
  | 'read'
  /** Links, invoices, catalog, customers, plans. */
  | 'sell'
  /** Sends, refunds, payouts, holds, bridging. */
  | 'money'
  | 'developer'
  | 'agents'
  | 'settings'
  | 'team'
  /** Where the business is paid. */
  | 'wallets';

const GRANTS: Record<TeamRole, Permission[]> = {
  owner: ['read', 'sell', 'money', 'developer', 'agents', 'settings', 'team', 'wallets'],
  admin: ['read', 'sell', 'money', 'developer', 'agents', 'settings', 'team'],
  finance: ['read', 'sell', 'money'],
  developer: ['read', 'developer'],
  viewer: ['read'],
};

export const can = (role: TeamRole, permission: Permission) => GRANTS[role].includes(permission);

/** Higher outranks lower. Nobody can act on their own level or above. */
export const RANK: Record<TeamRole, number> = { owner: 4, admin: 3, finance: 2, developer: 2, viewer: 1 };

export const INVITE_ROLES = ['admin', 'finance', 'developer', 'viewer'] as const;
