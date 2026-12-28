'use client';

import { usePathname } from 'next/navigation';
import { Info } from 'lucide-react';
import { useAccountInfo } from '@/lib/account';

/** Sections still showing made-up records, which sit beside real ones now. */
const SAMPLE = [
  'actions', 'send', 'refunds', 'holds', 'subscriptions', 'connect', 'agents',
  'bridge', 'customers', 'wallets', 'reporting', 'catalog',
];

export function SampleDataNotice() {
  const section = usePathname().split('/')[2] ?? '';
  if (!useAccountInfo().database || !SAMPLE.includes(section)) return null;
  return (
    <div className="mb-6 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
      <Info size={15} className="mt-0.5 shrink-0 text-amber-600" />
      <p className="text-[13px] leading-relaxed text-amber-900">
        <span className="font-semibold">Sample data.</span> This section isn&rsquo;t connected to your account yet.
      </p>
    </div>
  );
}
