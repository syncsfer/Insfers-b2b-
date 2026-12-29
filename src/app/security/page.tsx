import Link from 'next/link';
import {
  AlertTriangle, ArrowRight, Ban, CheckCircle2, Clock, Database, ExternalLink,
  Eye, Key, Lock, Shield, ShieldCheck, Users, Zap,
} from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { IS_TESTNET } from '@/lib/settlement';
import type { Chain } from '@/types';

/*
 * Everything here must be true of the product as it runs today. Don't add a
 * certification, audit, screening or response-time claim without the evidence.
 */

const CHAINS: Chain[] = ['base', 'ethereum', 'polygon', 'arbitrum', 'optimism', 'solana'];

const NAV = [['#security', 'Security'], ['#limits', 'What we don’t do'], ['#networks', 'Networks'], ['#fees', 'Fees'], ['#questions', 'Questions']];

const PROTECTIONS = [
  { icon: Lock, title: 'We never hold your money', text: 'A payment is a transfer from the customer’s wallet to yours. It never passes through an account of ours.' },
  { icon: Shield, title: 'Only you can sign', text: 'Refunds, payouts and transfers wait for a signature from your own wallet. We never have your private keys.' },
  { icon: Eye, title: 'Checked on the blockchain', text: 'A payment counts only after we find the transaction ourselves and its recipient, currency and amount match. Every one links to a public explorer.' },
  { icon: Key, title: 'Protected sign-in', text: 'Passwords and API keys are stored only as one-way hashes. You can add two-factor codes, and password guessing is slowed down.' },
  { icon: Users, title: 'Roles for your team', text: 'Owner, Admin, Finance, Developer and Viewer. The server checks the role on every request, and only the owner can change where you are paid.' },
  { icon: Zap, title: 'Signed webhooks', text: 'Each webhook carries a signature made with your endpoint’s secret, so your server can tell that it came from us.' },
  { icon: Ban, title: 'Blocking wallets', text: 'You can block a customer’s wallet. Our checkout then refuses to let it pay you.' },
  { icon: Database, title: 'What we store', text: 'Contact details, wallet addresses, payment records, and the customer emails you or they enter. Never card numbers, bank accounts or private keys.' },
];

const NOT_DONE = [
  { title: 'No security certification', text: 'We do not hold SOC 2, ISO 27001 or any similar certification.' },
  { title: 'No independent audit', text: 'No outside firm has audited our code. Holds use an escrow contract that has not been audited either, so holds work with test money only.' },
  { title: 'No sanctions or identity checks', text: 'We do not screen wallets against sanctions lists, score their risk, or verify who your customers are. If the law requires you to, you need to do this yourself.' },
  { title: 'No undoing a payment', text: 'Blockchain payments are final. Only the person who received the money can send it back.' },
];

const FEES = [
  { feature: 'Payments, links and invoices', fee: 'Free' },
  { feature: 'Refunds, payouts and transfers', fee: 'Free' },
  { feature: 'Subscriptions and holds', fee: 'Free' },
  { feature: 'API and webhooks', fee: 'Free' },
  { feature: 'Network fee (gas)', fee: 'Varies', details: 'Set by the blockchain, not by us. Whoever signs the transaction pays it.' },
  { feature: 'Moving USDC between networks', fee: 'Varies', details: 'Circle may charge a fee, shown before you sign. Network fees apply too.' },
];

const QUESTIONS = [
  { q: 'Can Chain Payments move my money?', a: 'No. Money in your wallet moves only when you sign for it. We never see your private keys, so we also cannot recover a wallet you lose access to.' },
  { q: 'What happens if a payment fails?', a: 'No money reaches you and nothing is recorded as paid. The customer keeps their money, though the network may still charge its fee, and they can try again.' },
  { q: 'How do refunds work?', a: 'You send one to a wallet, or create a claim link where the customer enters the address they want. Either way the money stays in your wallet until you sign the refund.' },
  { q: 'How do holds work?', a: 'The customer deposits the money in an escrow contract. You can capture some or all of it before it expires, or release it. After it expires you can no longer capture it, and anyone, including the customer, can send it back to them. This takes a transaction; it does not happen by itself.' },
  { q: 'How do marketplace splits work?', a: 'The payment arrives in your wallet first. We work out each seller’s share, and you sign a transfer to each one.' },
  { q: 'Do I need to check my customers?', a: 'That depends on your business and where you operate, so ask a lawyer. We do no identity or sanctions checks for you.' },
  { q: 'Is USDC the same as a dollar?', a: 'It is a token issued by Circle, which says it holds reserves to redeem each one for a dollar. We do not issue it or guarantee its value.' },
];

function Heading({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto mb-10 max-w-2xl text-center">
      <h2 className="mb-3 text-2xl font-bold text-gray-900">{title}</h2>
      <p className="text-sm leading-relaxed text-gray-500">{children}</p>
    </div>
  );
}

export default function SecurityPage() {
  return (
    <div className="min-h-screen bg-white">
      <nav className="sticky top-0 z-50 border-b border-gray-200 bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/dashboard" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600"><Zap size={16} className="text-white" /></span>
            <span className="text-[15px] font-bold text-gray-900">Chain Payments</span>
          </Link>
          <div className="flex items-center gap-6">
            {NAV.map(([href, label]) => <a key={href} href={href} className="hidden text-sm font-medium text-gray-600 hover:text-gray-900 lg:block">{label}</a>)}
            <Link href="/help" className="hidden text-sm font-medium text-gray-600 hover:text-gray-900 sm:block">Help</Link>
            <Link href="/dashboard" className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white hover:bg-blue-700">Dashboard <ArrowRight size={14} /></Link>
          </div>
        </div>
      </nav>

      <section className="bg-gradient-to-b from-blue-50/50 to-white px-6 py-20 text-center">
        <h1 className="mx-auto mb-4 max-w-3xl text-4xl font-bold leading-tight text-gray-900">Trust & Security at Chain Payments</h1>
        <p className="mx-auto max-w-2xl text-lg leading-relaxed text-gray-500">How your money and your account are protected, and what we don’t do yet.</p>
        {IS_TESTNET && (
          <p className="mx-auto mt-8 inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800">
            <Clock size={16} /> This site runs on test networks. No real money moves here.
          </p>
        )}
      </section>

      <section id="security" className="mx-auto max-w-6xl scroll-mt-16 px-6 py-16">
        <Heading title="How you are protected">Payments go straight from one wallet to another.</Heading>
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {PROTECTIONS.map(p => (
            <div key={p.title} className="rounded-xl border border-gray-200 p-5">
              <p.icon size={20} className="mb-3 text-blue-600" />
              <h3 className="mb-1.5 text-sm font-semibold text-gray-900">{p.title}</h3>
              <p className="text-sm leading-relaxed text-gray-500">{p.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="limits" className="scroll-mt-16 border-y border-gray-200 bg-gray-50">
        <div className="mx-auto max-w-4xl px-6 py-16">
          <Heading title="What we don’t do">Know these before you rely on us.</Heading>
          <div className="grid gap-5 sm:grid-cols-2">
            {NOT_DONE.map(n => (
              <div key={n.title} className="flex gap-3 rounded-xl border border-gray-200 bg-white p-5">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-500" />
                <div>
                  <h3 className="mb-1 text-sm font-semibold text-gray-900">{n.title}</h3>
                  <p className="text-sm leading-relaxed text-gray-500">{n.text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="networks" className="mx-auto max-w-4xl scroll-mt-16 px-6 py-16">
        <Heading title="Currencies and networks">USDC works on all six networks. EURC works on Base, Ethereum and Solana. Each payment arrives in the currency it was made in.</Heading>
        <div className="flex flex-wrap justify-center gap-3">
          {CHAINS.map(c => <div key={c} className="rounded-lg border border-gray-100 bg-gray-50 px-4 py-2.5"><ChainBadge chain={c} /></div>)}
        </div>
        <p className="mt-6 text-center text-sm text-gray-500"><Link href="/currencies" className="text-blue-600 hover:underline">More about each currency</Link></p>
      </section>

      <section id="fees" className="scroll-mt-16 border-y border-gray-200 bg-gray-50">
        <div className="mx-auto max-w-3xl px-6 py-16">
          <Heading title="Fees">We charge nothing today. You receive the full amount the customer pays.</Heading>
          <div className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white text-sm">
            {FEES.map(f => (
              <div key={f.feature} className="flex items-start justify-between gap-6 px-6 py-3.5">
                <div>
                  <p className="font-medium text-gray-900">{f.feature}</p>
                  {f.details && <p className="mt-0.5 text-xs text-gray-500">{f.details}</p>}
                </div>
                <span className={f.fee === 'Free' ? 'font-semibold text-green-600' : 'font-semibold text-gray-700'}>{f.fee}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="questions" className="mx-auto max-w-3xl scroll-mt-16 px-6 py-16">
        <h2 className="mb-8 text-center text-2xl font-bold text-gray-900">Common questions</h2>
        <div className="space-y-3">
          {QUESTIONS.map(({ q, a }) => (
            <details key={q} className="group rounded-xl border border-gray-200">
              <summary className="flex cursor-pointer list-none items-center justify-between px-6 py-4 text-sm font-semibold text-gray-900">
                {q} <ArrowRight size={14} className="shrink-0 text-gray-400 transition-transform group-open:rotate-90" />
              </summary>
              <p className="border-t border-gray-100 px-6 py-4 text-sm leading-relaxed text-gray-600">{a}</p>
            </details>
          ))}
        </div>
        <div className="mt-10 flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-5">
          <ShieldCheck size={18} className="mt-0.5 shrink-0 text-blue-600" />
          <p className="text-sm leading-relaxed text-blue-900">
            Found a security problem? Email <a href="mailto:security@chainpayments.com" className="font-semibold underline">security@chainpayments.com</a>.
          </p>
        </div>
        <div className="mt-10 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard" className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-6 py-3 text-sm font-semibold text-white hover:bg-blue-700"><CheckCircle2 size={14} /> Go to dashboard</Link>
          <Link href="/developers" className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-6 py-3 text-sm font-semibold text-gray-700 hover:bg-gray-50">Developer docs <ExternalLink size={14} /></Link>
        </div>
      </section>
    </div>
  );
}
