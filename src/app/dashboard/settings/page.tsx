'use client';

import { Suspense, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Building, Coins, Mail, Palette, Send, Shield, Users } from 'lucide-react';
import { useAccountInfo } from '@/lib/account';
import { cn } from '@/lib/utils';
import { BrandingSection } from './branding-section';
import { BusinessSection } from './business-section';
import { CurrenciesSection } from './currencies-section';
import { EmailsSection } from './emails-section';
import { ReceiptsSection } from './receipts-section';
import { SecuritySection } from './security-section';
import { TeamSection } from './team-section';

const TABS = [
  { key: 'business', label: 'Business', icon: Building, width: 'max-w-2xl', Section: BusinessSection },
  { key: 'currencies', label: 'Currencies', icon: Coins, width: 'max-w-3xl', Section: CurrenciesSection },
  { key: 'receipts', label: 'Receipts', icon: Mail, width: 'max-w-2xl', Section: ReceiptsSection },
  { key: 'emails', label: 'Emails', icon: Send, width: 'max-w-5xl', Section: EmailsSection },
  { key: 'team', label: 'Team', icon: Users, width: 'max-w-4xl', Section: TeamSection },
  { key: 'security', label: 'Security', icon: Shield, width: 'max-w-2xl', Section: SecuritySection },
  { key: 'branding', label: 'Branding', icon: Palette, width: 'max-w-2xl', Section: BrandingSection },
];

export default function SettingsPage() {
  // useSearchParams needs a Suspense boundary to keep the route static.
  return <Suspense fallback={null}><Settings /></Suspense>;
}

function Settings() {
  // Other pages deep-link here, e.g. /dashboard/settings?tab=currencies.
  const requested = useSearchParams().get('tab');
  const [picked, setPicked] = useState<string | null>(null);
  const { account } = useAccountInfo();
  const { key, width, Section } = TABS.find(t => t.key === (picked ?? requested)) ?? TABS[0];

  return (
    <div>
      <h1 className="mb-6 text-xl font-bold text-gray-900">Settings</h1>
      <div className="flex gap-6">
        <nav className="w-48 shrink-0 space-y-0.5">
          {TABS.map(tab => (
            <button
              key={tab.key}
              onClick={() => setPicked(tab.key)}
              className={cn('flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                key === tab.key ? 'bg-blue-50 text-blue-700' : 'text-gray-600 hover:bg-gray-50')}
            >
              <tab.icon size={16} /> {tab.label}
            </button>
          ))}
        </nav>
        <div className={cn('min-w-0 flex-1', width)}>
          {!account && (
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              You are looking at sample data. Changes are kept in this browser only.
            </p>
          )}
          <Section />
        </div>
      </div>
    </div>
  );
}
