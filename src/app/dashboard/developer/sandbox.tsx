'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CodeBlock } from '@/app/developers/code-block';
import { Button, Field, inputClass, useAction } from '@/components/ui/form';
import { API_ENDPOINTS, codeSamples } from '@/lib/api-reference';
import { api } from '@/lib/api';
import { useRefresh } from '@/lib/records';
import { IS_TESTNET } from '@/lib/settlement';

interface Answer { status: number; ms: number; body: string }

/** Sends real requests to the real API. The key stays in this tab and is gone when it closes. */
export function Sandbox() {
  const refresh = useRefresh();
  const { run, busy } = useAction();
  const [key, setKey] = useState('');
  const [picked, setPicked] = useState('create-payment_links');
  const [id, setId] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);

  const endpoint = API_ENDPOINTS.find(e => e.id === picked)!;
  const needsId = endpoint.path.includes('{id}');
  const body = draft ?? (endpoint.body ? JSON.stringify(endpoint.body, null, 2) : '');
  let parsed: Record<string, unknown> | undefined;
  let bodyError = '';
  try { parsed = body ? JSON.parse(body) : undefined; } catch { bodyError = 'This is not valid JSON.'; }

  const send = () => run(async () => {
    const started = performance.now();
    const response = await fetch(`/api/v1${endpoint.path.replace('{id}', encodeURIComponent(id.trim()))}`, {
      method: endpoint.method,
      headers: { Authorization: `Bearer ${key.trim()}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body }),
    });
    const text = await response.text();
    let pretty = text;
    try { pretty = JSON.stringify(JSON.parse(text), null, 2); } catch { /* shown as it came */ }
    setAnswer({ status: response.status, ms: Math.round(performance.now() - started), body: pretty });
    await refresh();
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-5">
        <p className="text-sm text-gray-500">
          {IS_TESTNET ? 'Real requests on test networks. What you create appears in your dashboard.' : 'These are real requests on your live account.'}
        </p>
        <Field label="Key" hint="Kept in this tab only.">
          <input className={`${inputClass} font-mono`} type="password" autoComplete="off" value={key} onChange={e => setKey(e.target.value)} placeholder="cp_test_..." />
        </Field>
        {!key && (
          <Button small tone="plain" busy={busy} onClick={() => run(async () => {
            setKey((await api<{ key: string }>('/api/data/api-keys', 'POST', { name: 'Sandbox', access: 'full' })).key);
            await refresh();
          }, 'Created a key called Sandbox')}>Make a key for me</Button>
        )}
        <Field label="Request">
          <select className={inputClass} value={picked} onChange={e => { setPicked(e.target.value); setDraft(null); setAnswer(null); }}>
            {API_ENDPOINTS.map(e => <option key={e.id} value={e.id}>{e.method} {e.path}</option>)}
          </select>
        </Field>
        <p className="text-xs text-gray-500">
          {endpoint.summary.replaceAll('`', '')} <Link href={`/developers/api-reference#${endpoint.id}`} className="text-blue-600 hover:underline">Reference</Link>
        </p>
        {needsId && <Field label="Id"><input className={`${inputClass} font-mono`} value={id} onChange={e => setId(e.target.value)} placeholder="Copy one from a list" /></Field>}
        {endpoint.body && (
          <Field label="Body" error={bodyError || undefined}>
            <textarea className={`${inputClass} h-52 font-mono !text-xs`} spellCheck={false} value={body} onChange={e => setDraft(e.target.value)} />
          </Field>
        )}
        <Button busy={busy} disabled={!key || !!bodyError || (needsId && !id.trim())} onClick={send}>Send request</Button>
      </div>
      <div className="min-w-0 space-y-4">
        {answer ? (
          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white" aria-live="polite">
            <p className="border-b border-gray-200 px-4 py-2.5 text-sm"><span className={answer.status < 400 ? 'font-semibold text-green-700' : 'font-semibold text-red-700'}>{answer.status}</span> <span className="text-gray-500">in {answer.ms} ms</span></p>
            <pre className="max-h-[28rem] overflow-auto p-4 font-mono text-xs text-gray-700">{answer.body}</pre>
          </div>
        ) : <div className="rounded-xl border border-dashed border-gray-200 p-10 text-center text-sm text-gray-500">The answer shows here.</div>}
        <CodeBlock key={picked} samples={codeSamples({ ...endpoint, body: parsed })} />
      </div>
    </div>
  );
}
