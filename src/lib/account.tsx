'use client';

import { createContext, useCallback, useContext, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/api';
import { adoptCurrencies } from '@/lib/currency-settings';
import { adoptAccount } from '@/lib/payout-addresses';
import { can, type Permission } from '@/lib/roles';
import { brandOf, withDefaults, type MerchantSettings } from '@/lib/settings';
import type { PayoutAddresses, TeamRole } from '@/types';

export interface AccountInfo {
  /** Whether records live in the database rather than this browser. */
  database: boolean;
  account: {
    id: string; email: string; businessName: string; payout: PayoutAddresses | null; settings: MerchantSettings;
    emailVerified: boolean; role: TeamRole;
    person: { id: string; email: string; name: string | null; twoFactor: boolean; emailVerified: boolean };
  } | null;
  /** Whether this site can send email, and whether only to its own owner. */
  mail?: { ready: boolean; testSender: boolean };
  /** Every business this person can work on. */
  businesses?: { id: string; name: string }[];
}

const AccountContext = createContext<AccountInfo>({ database: false, account: null });

export function AccountProvider({ value, children }: { value: AccountInfo; children: ReactNode }) {
  // Before any child reads them: wallets and choices saved here by someone
  // else must not be offered as this merchant's own.
  useState(() => {
    const { account } = value;
    if (!account || typeof window === 'undefined') return;
    adoptAccount(account.id, account.payout);
    adoptCurrencies(account.settings.currencies, can(account.role, 'settings')
      ? next => { api('/api/account', 'PATCH', { settings: { currencies: next } }).catch(() => {}); }
      : null);
  });
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export const useAccountInfo = () => useContext(AccountContext);

/** Whether the signed-in person's role allows something. Sample data allows everything. */
export function useCan(permission: Permission) {
  const { account } = useAccountInfo();
  return !account || can(account.role, permission);
}

/** Whether emails to customers really go out, or why they do not. */
export function useMail() {
  const { account, mail } = useAccountInfo();
  const reason = !account || !mail?.ready ? 'Email is not set up on this site yet'
    : !account.emailVerified ? 'Confirm the business’s email address to start sending' : null;
  return { on: !reason, reason, configured: !!mail?.ready, testSender: !!mail?.testSender };
}

const KEY = 'cp.settings';
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const readLocal = () => { try { return window.localStorage.getItem(KEY) ?? '{}'; } catch { return '{}'; } };

export interface SettingsChange { businessName?: string; settings?: Partial<MerchantSettings> }

/** The merchant's settings: from their account, or this browser when there is none. */
export function useSettings() {
  const { account } = useAccountInfo();
  const router = useRouter();
  const local = JSON.parse(useSyncExternalStore(subscribe, readLocal, () => '{}')) as SettingsChange;
  const businessName = account?.businessName ?? local.businessName ?? 'Acme Corp';
  const settings = account?.settings ?? withDefaults(local.settings);
  const signedIn = !!account;

  const save = useCallback(async (change: SettingsChange) => {
    if (signedIn) {
      await api('/api/account', 'PATCH', change);
      router.refresh();
      return;
    }
    const before = JSON.parse(readLocal()) as SettingsChange;
    window.localStorage.setItem(KEY, JSON.stringify({
      businessName: change.businessName ?? before.businessName, settings: { ...before.settings, ...change.settings },
    }));
    listeners.forEach(l => l());
  }, [signedIn, router]);

  return { businessName, settings, brand: brandOf(businessName, settings), save };
}
