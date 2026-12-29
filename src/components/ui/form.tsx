'use client';

import { useCallback, useState, type ButtonHTMLAttributes, type ElementType, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { ChainBadge } from '@/components/ui/chain-badge';
import { useToast } from '@/components/ui/toast';
import { networkLabel } from '@/lib/settlement';
import { cn } from '@/lib/utils';
import type { Chain } from '@/types';

export const inputClass =
  'w-full px-3 py-2.5 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent';

export function Field({ label, hint, error, children }: {
  label: string; hint?: ReactNode; error?: string | false | null; children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-gray-700">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-red-600">{error}</span>
        : hint && <span className="mt-1 block text-[11px] text-gray-400">{hint}</span>}
    </label>
  );
}

const TONES = {
  primary: 'bg-blue-600 text-white hover:bg-blue-700',
  plain: 'border border-gray-200 text-gray-700 hover:bg-gray-50',
  danger: 'border border-red-200 text-red-600 hover:bg-red-50',
};

export function Button({ tone = 'primary', small, busy, icon: Icon, className, children, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { tone?: keyof typeof TONES; small?: boolean; busy?: boolean; icon?: ElementType }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={cn(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50',
        small ? 'px-3 py-1.5 text-xs' : 'px-4 py-2.5 text-sm', TONES[tone], className)}
    >
      {busy ? <Loader2 size={small ? 12 : 15} className="animate-spin" /> : Icon && <Icon size={small ? 12 : 15} />}
      {children}
    </button>
  );
}

export function PageHeader({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-bold text-gray-900">{title}</h1>
        {description && <p className="mt-0.5 text-sm text-gray-500">{description}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange }: {
  tabs: { value: T; label: string; count?: number }[]; value: T; onChange: (value: T) => void;
}) {
  return (
    <div className="mb-5 flex items-center overflow-x-auto border-b border-gray-200">
      {tabs.map(tab => (
        <button
          key={tab.value}
          onClick={() => onChange(tab.value)}
          className={cn('whitespace-nowrap border-b-[3px] px-5 py-3 text-sm font-medium transition-colors',
            value === tab.value ? 'border-blue-600 text-blue-600' : 'border-transparent text-gray-500 hover:text-gray-700')}
        >
          {tab.label}{tab.count !== undefined && ` (${tab.count})`}
        </button>
      ))}
    </div>
  );
}

export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <div className="mb-1 text-xs text-gray-500">{label}</div>
      <div className="text-xl font-bold tabular-nums text-gray-900">{value}</div>
      {note && <div className="mt-0.5 text-[11px] text-gray-400">{note}</div>}
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-gray-200 bg-white px-6 py-12 text-center">
      <p className="text-sm font-medium text-gray-900">{title}</p>
      {children && <div className="mx-auto mt-1.5 max-w-md text-sm text-gray-500">{children}</div>}
    </div>
  );
}

export function ChainPicker({ chains, value, onChange }: { chains: Chain[]; value: Chain; onChange: (chain: Chain) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {chains.map(c => (
        <button
          key={c}
          type="button"
          onClick={() => onChange(c)}
          className={cn('flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
            value === c ? 'border-blue-500 bg-blue-50 text-blue-700' : 'border-gray-200 text-gray-600 hover:border-gray-300')}
        >
          <ChainBadge chain={c} showLabel={false} /> {networkLabel(c)}
        </button>
      ))}
    </div>
  );
}

/** Runs something that can fail, showing why if it does. Resolves to whether it worked. */
export function useAction() {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async (action: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await action();
      if (done) toast(done);
      return true;
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Something went wrong. Try again.', 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }, [toast]);
  return { run, busy };
}

export function useCopy() {
  const { toast } = useToast();
  return useCallback((value: string, what = 'Link') => {
    navigator.clipboard.writeText(value).then(() => toast(`${what} copied`), () => toast(`Could not copy: ${value}`, 'error'));
  }, [toast]);
}

/** An amount typed in a coin's own units, as whole minor units. NaN when it is not one. */
export function parseMinor(value: string, minorUnits: number): number {
  const n = Number(value);
  return value.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * minorUnits) : NaN;
}
