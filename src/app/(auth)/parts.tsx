'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';

export const authInput =
  'w-full rounded-xl border border-gray-200 bg-white px-3.5 py-2.5 text-sm text-gray-900 placeholder:text-gray-400 transition-shadow focus:border-blue-500 focus:outline-none focus:ring-4 focus:ring-blue-500/10';

export function Heading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-6">
      <h1 className="text-[1.75rem] font-semibold tracking-tight text-gray-900">{title}</h1>
      {children && <p className="mt-2 text-[15px] leading-relaxed text-gray-500">{children}</p>}
    </div>
  );
}

export function Submit({ busy, disabled, children }: { busy: boolean; disabled?: boolean; children: ReactNode }) {
  return (
    <button disabled={busy || disabled} className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-[15px] font-medium text-white hover:bg-blue-700 disabled:opacity-50">
      {busy && <Loader2 size={15} className="animate-spin" />} {children}
    </button>
  );
}

export const Problem = ({ children }: { children: ReactNode }) => (
  <p role="alert" className="rounded-xl border border-red-100 bg-red-50/70 px-4 py-3 text-[13px] text-red-800">{children}</p>
);

export function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-[13px] font-medium text-gray-700">{label}</span>{children}</label>;
}

/** The one-time token after the # of an emailed link. Null until the page is in a browser. */
export const useLinkToken = () => useSyncExternalStore(
  notify => { window.addEventListener('hashchange', notify); return () => window.removeEventListener('hashchange', notify); },
  () => window.location.hash.slice(1), () => null);
