'use client';

import { useState, useSyncExternalStore } from 'react';
import { Check, Copy } from 'lucide-react';
import { cn } from '@/lib/utils';

const never = () => () => {};
/** Swaps `{{base}}` for the address this site is really at. */
export function useBase() {
  const base = useSyncExternalStore(never, () => window.location.origin, () => 'https://YOUR_SITE');
  return (text: string) => text.replaceAll('{{base}}', base);
}

export interface Sample { id?: string; label: string; source: string }

/** Code with a copy button, and a tab for each sample when there are several. */
export function CodeBlock({ samples, className }: { samples: Sample[]; className?: string }) {
  const [active, setActive] = useState(0);
  const [copied, setCopied] = useState(false);
  const withBase = useBase();
  const source = withBase(samples[active].source);
  return (
    <div className={cn('overflow-hidden rounded-xl bg-gray-900', className)}>
      <div className="flex items-center justify-between border-b border-white/10 px-2 py-1.5">
        <div className="flex items-center gap-0.5">
          {samples.map((s, i) => samples.length > 1 ? (
            <button
              key={s.label} onClick={() => setActive(i)} aria-pressed={i === active}
              className={cn('rounded-md px-2.5 py-1 text-[11px] font-medium', i === active ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-gray-200')}
            >
              {s.label}
            </button>
          ) : <span key={s.label} className="px-2.5 py-1 text-[11px] font-medium text-gray-400">{s.label}</span>)}
        </div>
        <button
          onClick={() => { navigator.clipboard.writeText(source); setCopied(true); setTimeout(() => setCopied(false), 1600); }}
          className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium text-gray-400 hover:bg-white/10 hover:text-white"
        >
          {copied ? <Check size={12} className="text-green-400" /> : <Copy size={12} />} {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-4"><code className="whitespace-pre font-mono text-[12.5px] leading-relaxed text-gray-300">{source}</code></pre>
    </div>
  );
}

/** Text where `backticks` mean code. */
export function Prose({ children }: { children: string }) {
  const withBase = useBase();
  return withBase(children).split('`').map((part, i) => (i % 2
    ? <code key={i} className="break-words rounded bg-gray-100 px-1 py-0.5 font-mono text-[0.88em] text-gray-800">{part}</code>
    : part));
}
