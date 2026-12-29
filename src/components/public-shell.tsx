import type { ElementType, ReactNode } from 'react';
import Link from 'next/link';
import { ShieldCheck } from 'lucide-react';

/** The frame around pages a merchant sends to other people. */
export function PublicShell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-gray-50 p-4">
      <div className="w-full max-w-[500px]">
        <div className="rounded-2xl bg-white p-8 shadow-xl">{children}</div>
        <p className="mt-5 text-center">
          <Link href="/security" className="inline-flex items-center gap-1 text-[11px] text-gray-400 hover:text-blue-500">
            <ShieldCheck size={11} /> Powered by <span className="font-medium">Chain Payments</span>
          </Link>
        </p>
      </div>
    </div>
  );
}

export function Notice({ icon: Icon, tone = 'gray', title, children }: {
  icon: ElementType; tone?: 'gray' | 'green'; title: string; children: ReactNode;
}) {
  return (
    <div className="text-center">
      <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${tone === 'green' ? 'bg-green-100 text-green-600' : 'bg-gray-100 text-gray-500'}`}>
        <Icon size={26} />
      </div>
      <h1 className="mb-1 text-lg font-semibold text-gray-900">{title}</h1>
      <div className="text-sm leading-relaxed text-gray-500">{children}</div>
    </div>
  );
}
