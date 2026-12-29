import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { DOC_GROUPS, DOCS } from '@/lib/docs';
import { CodeBlock } from './code-block';

export const metadata = {
  title: 'Developer docs — Chain Payments',
  description: 'Take stablecoin payments, bill customers and send money from your own server.',
};

export default function DevelopersPage() {
  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-bold tracking-tight text-gray-900">Developer docs</h1>
      <p className="mt-3 text-[15px] leading-relaxed text-gray-600">
        Take stablecoin payments, bill customers and prepare transfers from your own server. Payments go straight to your wallet, and one request is enough to start.
      </p>
      <CodeBlock className="mt-6" samples={[{
        label: 'Create a payment link for $2.50',
        source: `curl -X POST {{base}}/api/v1/payment_links \\
  -H "Authorization: Bearer $CHAIN_PAYMENTS_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{ "name": "Coffee beans", "amount": 250, "currency": "USDC" }'`,
      }]} />
      <div className="mt-5 flex flex-wrap gap-2.5">
        <Link href="/developers/quickstart" className="inline-flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-medium text-white hover:bg-blue-700">Start the quickstart <ArrowRight size={15} /></Link>
        <Link href="/dashboard/developer?tab=keys" className="inline-flex h-10 items-center rounded-lg border border-gray-200 px-4 text-sm font-medium text-gray-700 hover:bg-gray-50">Get a key</Link>
      </div>
      {DOC_GROUPS.map(group => (
        <section key={group} className="mt-12">
          <h2 className="text-lg font-semibold text-gray-900">{group}</h2>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {DOCS.filter(d => d.group === group).map(d => (
              <Link key={d.slug} href={`/developers/${d.slug}`} className="rounded-xl border border-gray-200 p-4 hover:border-blue-300 hover:bg-gray-50">
                <span className="text-sm font-semibold text-gray-900">{d.title}</span>
                <span className="mt-1 block text-[13px] leading-relaxed text-gray-500">{d.summary}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
