import { redirect } from 'next/navigation';
import { Sidebar } from '@/components/layout/sidebar';
import { SolanaProviders } from '@/components/solana-providers';
import { SetupBanner } from '@/components/layout/setup-banner';
import { AccountProvider } from '@/lib/account';
import { businessesOf, currentAccount } from '@/lib/server/auth';
import { hasDatabase } from '@/lib/server/db';
import { emailReady, usingTestSender } from '@/lib/server/mail';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const account = await currentAccount();
  if (hasDatabase() && !account) redirect('/login');

  const businesses = account ? await businessesOf(account.person.id) : [];
  const mail = { ready: emailReady(), testSender: usingTestSender() };

  return (
    // Keyed, so switching business starts clean.
    <AccountProvider key={account?.id} value={{ database: hasDatabase(), account, mail, businesses }}>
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
