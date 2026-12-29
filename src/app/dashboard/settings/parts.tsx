'use client';

import { useState, type ReactNode } from 'react';
import { Save } from 'lucide-react';
import { Button, useAction } from '@/components/ui/form';
import { useCan, useSettings, type SettingsChange } from '@/lib/account';
import { cn } from '@/lib/utils';

export function Card({ title, description, children }: { title: string; description?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-6">
      <h2 className="text-lg font-semibold text-gray-900">{title}</h2>
      {description && <p className="mt-1 text-sm text-gray-500">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

export function Switch({ label, hint, checked, disabled, onChange }: {
  label: string; hint: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-gray-200 p-3.5">
      <div>
        <p className="text-sm font-medium text-gray-900">{label}</p>
        <p className="mt-0.5 text-xs text-gray-500">{hint}</p>
      </div>
      <button
        type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
        className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors disabled:opacity-50', checked ? 'bg-blue-600' : 'bg-gray-200')}
      >
        <span className={cn('absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform', checked && 'translate-x-5')} />
      </button>
    </div>
  );
}

/**
 * A form over something saved: starts from it, and saves only when asked.
 * Until something is typed it follows the saved value.
 */
export function useDraft<T extends object>(saved: T, toChange: (draft: T) => SettingsChange) {
  const [edits, setEdits] = useState<Partial<T>>({});
  const { save } = useSettings();
  const { run, busy } = useAction();
  const allowed = useCan('settings');
  const draft = { ...saved, ...edits };
  const dirty = (Object.keys(edits) as (keyof T)[]).some(k => edits[k] !== saved[k]);
  return {
    draft, dirty,
    set: (changes: Partial<T>) => setEdits(e => ({ ...e, ...changes })),
    saveButton: (
      <div className="flex items-center gap-3">
        <Button icon={Save} busy={busy} disabled={!dirty || !allowed} onClick={() => run(() => save(toChange(draft)), 'Settings saved')}>Save changes</Button>
        {!allowed && <span className="text-xs text-gray-500">Only the owner or an admin can change this.</span>}
      </div>
    ),
  };
}
