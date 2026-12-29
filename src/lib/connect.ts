'use client';

import { useRecords } from '@/lib/records';
import { payoutFor } from '@/lib/settlement';
import type { Chain } from '@/types';

/** A seller on the merchant's marketplace. */
export interface MarketplaceAccount {
  id: string;
  business_name: string;
  email: string | null;
  evm: string;
  solana: string;
  /** Their part of a payment that is split, in hundredths of a percent. */
  share_bps: number;
  suspended: boolean;
  created_at: string;
}

const seller = (n: number, business_name: string, share_bps: number, extra: Partial<MarketplaceAccount> = {}): MarketplaceAccount => ({
  id: `acct_00${n}`, business_name, email: null, evm: `0x${String(n).repeat(40)}`, solana: '', share_bps, suspended: false,
  created_at: `2026-0${n}-12T10:00:00.000Z`, ...extra,
});
const SAMPLE = [seller(1, 'Seller A', 6000), seller(2, 'Shop Pro', 2500), seller(3, 'Studio', 0, { evm: '' }), seller(4, 'Agency', 0, { suspended: true })];

export const useAccounts = () => useRecords<MarketplaceAccount>('accounts', SAMPLE);

export const accountStatus = (a: MarketplaceAccount) =>
  a.suspended ? 'suspended' : payoutFor(a, 'base') || payoutFor(a, 'solana') ? 'active' : 'onboarding';

/**
 * How a payment divides between the accounts with a share. Rounds each one
 * down, so what is left over stays with the merchant and never goes missing.
 */
export function splitOf(amount: number, chain: Chain, accounts: MarketplaceAccount[]) {
  const parts = accounts.filter(a => !a.suspended && a.share_bps > 0).map(account => ({
    account, amount: Math.floor(amount * account.share_bps / 10_000), wallet: payoutFor(account, chain),
  }));
  return { parts, kept: amount - parts.reduce((sum, p) => sum + p.amount, 0) };
}
