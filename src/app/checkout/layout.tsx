import { Suspense } from 'react';
import { SolanaProviders } from '@/components/solana-providers';

export default function CheckoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <SolanaProviders>
      <Suspense fallback={null}>{children}</Suspense>
    </SolanaProviders>
  );
}
