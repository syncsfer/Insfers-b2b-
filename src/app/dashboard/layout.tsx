import { redirect } from 'next/navigation';
import { Sidebar } from '@/components/layout/sidebar';
import { SolanaProviders } from '@/components/solana-providers';
import { SetupBanner } from '@/components/layout/setup-banner';
import { AccountProvider } from '@/lib/account';
import { currentAccount } from '@/lib/server/auth';
import { hasDatabase } from '@/lib/server/db';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const account = await currentAccount();
  if (hasDatabase() && !account) redirect('/login');

  return (
    <AccountProvider value={{ database: hasDatabase(), account }}>
      <div className="min-h-screen bg-white">
        <Sidebar />
        <main className="ml-[240px] min-h-screen">
          <div className="max-w-[1400px] mx-auto px-8 py-6">
            <SetupBanner />
            <SolanaProviders>{children}</SolanaProviders>
          </div>
        </main>
      </div>
    </AccountProvider>
  );
}
