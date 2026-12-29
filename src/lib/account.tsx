'use client';

import { createContext, useContext, useState, type ReactNode } from 'react';
import { adoptAccount } from '@/lib/payout-addresses';
import type { PayoutAddresses } from '@/types';

export interface AccountInfo {
  /** Whether records live in the database rather than this browser. */
  database: boolean;
  account: { id: string; email: string; businessName: string; payout: PayoutAddresses | null } | null;
}

const AccountContext = createContext<AccountInfo>({ database: false, account: null });

export function AccountProvider({ value, children }: { value: AccountInfo; children: ReactNode }) {
  // Before any child reads them: wallets saved here by someone else must not
  // be offered as this merchant's own.
  useState(() => {
    if (value.account && typeof window !== 'undefined') adoptAccount(value.account.id, value.account.payout);
  });
  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export const useAccountInfo = () => useContext(AccountContext);
