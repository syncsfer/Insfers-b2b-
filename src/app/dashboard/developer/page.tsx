'use client';

import { Suspense, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { BookOpen, Key, RotateCcw, ScrollText, Send, TestTube, Trash2, Webhook } from 'lucide-react';
import { DataTable, type Column } from '@/components/ui/data-table';
import { Button, Empty, Field, inputClass, PageHeader, useAction, useCopy } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { StatusPill } from '@/components/ui/status-pill';
import { useAccountInfo, useCan } from '@/lib/account';
import { api } from '@/lib/api';
import { useList, useRefresh } from '@/lib/records';
import type { listKeys, listRequests } from '@/lib/server/api-keys';
import type { listDeliveries, listEndpoints } from '@/lib/server/events';
import { cn, formatRelativeTime } from '@/lib/utils';
import { WEBHOOK_EVENTS } from '@/lib/webhook-events';
import { Sandbox } from './sandbox';

type ApiKey = Awaited<ReturnType<typeof listKeys>>[number] & { id: string; name: string; hint: string; access: 'full' | 'read'; created_by: string };
type Request = Awaited<ReturnType<typeof listRequests>>[number] & { id: string; key_name: string; method: string; path: string; status: number; error: string | null; ms: number };
type Endpoint = Awaited<ReturnType<typeof listEndpoints>>[number];
type Delivery = Awaited<ReturnType<typeof listDeliveries>>[number] & {
  id: string; event_id: string; attempts: number; response_status: number | null; ms: number | null; error: string | null; url: string; type: string; data: unknown;
};

const TABS = [
  { key: 'keys', label: 'API keys', icon: Key, View: Keys },
  { key: 'webhooks', label: 'Webhooks', icon: Webhook, View: Webhooks },
  { key: 'deliveries', label: 'Deliveries', icon: Send, View: Deliveries },
  { key: 'requests', label: 'Requests', icon: ScrollText, View: Requests },
  { key: 'sandbox', label: 'Sandbox', icon: TestTube, View: Sandbox },
];

export default function DeveloperPage() {
  // useSearchParams needs a Suspense boundary to keep the route static.
  return <Suspense fallback={null}><Console /></Suspense>;
}

function Console() {
  const requested = useSearchParams().get('tab');
  const [picked, setPicked] = useState<string | null>(null);
  const { account } = useAccountInfo();
  const allowed = useCan('developer');
  const { key, View } = TABS.find(t => t.key === (picked ?? requested)) ?? TABS[0];
  return (
    <div>
      <PageHeader title="Developer" description="Keys, webhooks and logs for connecting your own server.">
        <Link href="/developers" className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <BookOpen size={14} /> Read the docs
        </Link>
      </PageHeader>
      {!account ? <Empty title="Keys and webhooks need an account">Sign up on a site with a database to use the API.</Empty>
        : !allowed ? <Empty title="Your role can’t open this">Ask the owner or an admin for the Developer role.</Empty> : (
          <>
            <div className="mb-6 flex flex-wrap gap-1">
              {TABS.map(t => (
                <button
                  key={t.key} onClick={() => setPicked(t.key)}
                  className={cn('flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium', key === t.key ? 'bg-blue-50 text-blue-700' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-700')}
                >
                  <t.icon size={16} /> {t.label}
                </button>
              ))}
            </div>
            <View />
          </>
        )}
    </div>
  );
}

const Table = ({ children }: { children: React.ReactNode }) => <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">{children}</div>;
const when = (iso: string | null) => <span className="text-xs text-gray-500">{iso ? formatRelativeTime(iso) : 'Never'}</span>;
const mono = (s: string) => <code className="break-all font-mono text-xs text-gray-700">{s}</code>;

function Secret({ value, label }: { value: string; label: string }) {
  const copy = useCopy();
  return (
    <div className="flex items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3">
      <code className="flex-1 break-all font-mono text-xs text-gray-900">{value}</code>
      <Button small tone="plain" onClick={() => copy(value, label)}>Copy</Button>
    </div>
  );
}

function Keys() {
  const { items, loading, error } = useList<ApiKey>('api-keys', []);
  const { account } = useAccountInfo();
  const refresh = useRefresh();
  const { run, busy } = useAction();
  const canFull = account?.role !== 'developer';
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [access, setAccess] = useState<'full' | 'read'>(canFull ? 'full' : 'read');
  const [made, setMade] = useState<string | null>(null);
  const columns: Column<ApiKey>[] = [
    { key: 'name', header: 'Name', render: k => <span className="text-sm font-medium text-gray-900">{k.name}</span> },
    { key: 'hint', header: 'Key', render: k => mono(k.hint) },
    { key: 'access', header: 'Access', render: k => <span className="text-xs text-gray-600">{k.access === 'full' ? 'Full' : 'Read only'}</span> },
    { key: 'by', header: 'Made by', render: k => <span className="text-xs text-gray-600">{k.created_by}</span> },
    { key: 'used', header: 'Last used', render: k => when(k.last_used_at) },
    { key: 'delete', header: '', align: 'right', render: k => (
      <Button small tone="danger" icon={Trash2} disabled={busy} onClick={() => {
        if (window.confirm(`Delete ${k.name}? Anything using it stops working at once.`)) void run(async () => { await api(`/api/data/api-keys/${k.id}`, 'DELETE'); await refresh(); }, 'Key deleted');
      }}>Delete</Button>
    ) },
  ];
  const close = () => { setOpen(false); setMade(null); setName(''); };
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-sm text-gray-500">Keep keys on your server. None of them can move money without your signature.</p>
        <Button onClick={() => setOpen(true)}>Create key</Button>
      </div>
      <Table><DataTable columns={columns} data={items} keyExtractor={k => k.id} emptyMessage={error ?? (loading ? 'Loading…' : 'No keys yet')} /></Table>
      <Modal open={open} onClose={close} title={made ? 'Copy your key now' : 'Create a key'} footer={made ? <Button onClick={close}>I have copied it</Button> : (
        <Button busy={busy} disabled={!name.trim()} onClick={() => run(async () => {
          setMade((await api<{ key: string }>('/api/data/api-keys', 'POST', { name, access })).key);
          await refresh();
        })}>Create key</Button>
      )}>
        {made ? (
          <div className="space-y-3"><Secret value={made} label="Key" /><p className="text-xs text-gray-500">This is the only time it is shown. If you lose it, delete it and make another.</p></div>
        ) : (
          <div className="space-y-4">
            <Field label="Name" hint="So you know what uses it."><input className={inputClass} value={name} onChange={e => setName(e.target.value)} placeholder="My shop’s server" /></Field>
            <Field label="Access" hint={canFull ? undefined : 'Ask the owner or an admin for a full key.'}>
              <select className={inputClass} value={access} onChange={e => setAccess(e.target.value as 'full' | 'read')}>
                {canFull && <option value="full">Full: read, and create links, invoices, refunds and transfers</option>}
                <option value="read">Read only</option>
              </select>
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}

function Webhooks() {
  const { items, loading, error } = useList<Endpoint>('webhook-endpoints', []);
  const refresh = useRefresh();
  const { run, busy } = useAction();
  const [editing, setEditing] = useState<Endpoint | 'new' | null>(null);
  const change = (work: () => Promise<unknown>, done: string) => run(async () => { await work(); await refresh(); }, done);
  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4">
        <p className="text-sm text-gray-500">We tell these addresses when something happens. <Link href="/developers/webhooks" className="text-blue-600 hover:underline">How to receive them</Link></p>
        <Button onClick={() => setEditing('new')}>Add endpoint</Button>
      </div>
      {!items.length && <Empty title={error ?? (loading ? 'Loading…' : 'No endpoints yet')} />}
      <div className="space-y-3">
        {items.map(w => (
          <div key={w.id} className="rounded-xl border border-gray-200 bg-white p-5">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                {mono(w.url)}
                <p className="mt-1 text-xs text-gray-500">
                  {w.events.length} event{w.events.length === 1 ? '' : 's'}, last sent {w.last_delivery_at ? formatRelativeTime(w.last_delivery_at) : 'never'}{w.success_rate !== null && `, ${w.success_rate}% delivered`}
                </p>
              </div>
              <StatusPill status={w.active ? 'active' : 'paused'} size="sm" />
            </div>
            <details className="mt-3"><summary className="cursor-pointer text-xs font-medium text-blue-600">Show signing secret</summary><div className="mt-2"><Secret value={w.secret} label="Signing secret" /></div></details>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button small tone="plain" icon={Send} disabled={busy || !w.active} onClick={() => change(() => api(`/api/data/webhook-endpoints/${w.id}`, 'POST', {}), 'Test sent. See Deliveries for the answer')}>Send test</Button>
              <Button small tone="plain" disabled={busy} onClick={() => setEditing(w)}>Edit</Button>
              <Button small tone="plain" disabled={busy} onClick={() => change(() => api(`/api/data/webhook-endpoints/${w.id}`, 'PATCH', { active: !w.active }), w.active ? 'Paused' : 'Resumed')}>{w.active ? 'Pause' : 'Resume'}</Button>
              <Button small tone="danger" disabled={busy} onClick={() => { if (window.confirm('Delete this endpoint and its deliveries?')) void change(() => api(`/api/data/webhook-endpoints/${w.id}`, 'DELETE'), 'Endpoint deleted'); }}>Delete</Button>
            </div>
          </div>
        ))}
      </div>
      {editing && <EndpointForm endpoint={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function EndpointForm({ endpoint, onClose }: { endpoint: Endpoint | null; onClose: () => void }) {
  const refresh = useRefresh();
  const { run, busy } = useAction();
  const [url, setUrl] = useState(endpoint?.url ?? '');
  const [events, setEvents] = useState<string[]>(endpoint?.events ?? ['payment.succeeded']);
  const save = async () => {
    const ok = await run(async () => {
      await api(endpoint ? `/api/data/webhook-endpoints/${endpoint.id}` : '/api/data/webhook-endpoints', endpoint ? 'PATCH' : 'POST', { url, events });
      await refresh();
    }, endpoint ? 'Endpoint saved' : 'Endpoint added. Its signing secret is on its card');
    if (ok) onClose();
  };
  const all = events.length === WEBHOOK_EVENTS.length;
  return (
    <Modal open onClose={onClose} title={endpoint ? 'Edit endpoint' : 'Add endpoint'} size="lg" footer={<Button busy={busy} disabled={!url || !events.length} onClick={save}>{endpoint ? 'Save' : 'Add endpoint'}</Button>}>
      <div className="space-y-4">
        <Field label="URL" hint="Must start with https:// and be reachable from the internet."><input className={inputClass} value={url} onChange={e => setUrl(e.target.value)} placeholder="https://api.example.com/webhooks/payments" /></Field>
        <div>
          <div className="mb-2 flex justify-between text-sm">
            <span className="font-medium text-gray-700">Events</span>
            <button className="text-xs font-medium text-blue-600" onClick={() => setEvents(all ? [] : WEBHOOK_EVENTS.map(e => e.type))}>{all ? 'Clear all' : 'Choose all'}</button>
          </div>
          <div className="max-h-64 divide-y divide-gray-50 overflow-y-auto rounded-lg border border-gray-200">
            {WEBHOOK_EVENTS.map(e => (
              <label key={e.type} className="flex cursor-pointer items-start gap-2.5 px-3 py-2 hover:bg-gray-50">
                <input type="checkbox" className="mt-0.5" checked={events.includes(e.type)} onChange={() => setEvents(now => (now.includes(e.type) ? now.filter(t => t !== e.type) : [...now, e.type]))} />
                <span>{mono(e.type)}<span className="block text-[11px] text-gray-500">{e.description}</span></span>
              </label>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}

function Deliveries() {
  const { items, loading, error } = useList<Delivery>('webhook-deliveries', []);
  const refresh = useRefresh();
  const { run, busy } = useAction();
  const [open, setOpen] = useState<Delivery | null>(null);
  const columns: Column<Delivery>[] = [
    { key: 'type', header: 'Event', render: d => mono(d.type) },
    { key: 'status', header: 'Status', render: d => <StatusPill status={d.status === 'succeeded' || d.status === 'failed' ? d.status : 'pending'} size="sm" /> },
    { key: 'answer', header: 'Answer', render: d => <span className="text-xs text-gray-600">{d.response_status ?? d.error ?? '-'}</span> },
    { key: 'attempts', header: 'Tries', render: d => <span className="text-xs text-gray-600">{d.attempts}</span> },
    { key: 'url', header: 'Sent to', render: d => mono(d.url) },
    { key: 'at', header: 'When', render: d => when(d.created_at) },
    { key: 'again', header: '', align: 'right', render: d => (
      <Button small tone="plain" icon={RotateCcw} disabled={busy} onClick={e => { e.stopPropagation(); void run(async () => { await api(`/api/data/webhook-deliveries/${d.id}`, 'POST', {}); await refresh(); }, 'Sent again'); }}>Send again</Button>
    ) },
  ];
  return (
    <>
      <p className="mb-4 text-sm text-gray-500">The last 200 webhooks we sent, and how your server answered.</p>
      <Table><DataTable columns={columns} data={items} keyExtractor={d => d.id} onRowClick={setOpen} emptyMessage={error ?? (loading ? 'Loading…' : 'Nothing sent yet')} /></Table>
      <Modal open={!!open} onClose={() => setOpen(null)} title={open?.type ?? ''} size="lg">
        {open && (
          <div className="space-y-3 text-sm text-gray-600">
            {open.error && <p className="text-red-700">{open.error}</p>}
            {open.next_at && <p>We will try again from {new Date(open.next_at).toLocaleString()}.</p>}
            <pre className="max-h-96 overflow-auto rounded-lg bg-gray-900 p-4 font-mono text-xs text-gray-300">{JSON.stringify({ object: 'event', id: open.event_id, type: open.type, data: open.data }, null, 2)}</pre>
          </div>
        )}
      </Modal>
    </>
  );
}

function Requests() {
  const { items, loading, error } = useList<Request>('api-requests', []);
  const columns: Column<Request>[] = [
    { key: 'status', header: 'Status', width: '80px', render: r => <span className={cn('text-xs font-semibold', r.status < 400 ? 'text-green-700' : 'text-red-700')}>{r.status}</span> },
    { key: 'request', header: 'Request', render: r => <div>{mono(`${r.method} ${r.path}`)}{r.error && <p className="mt-0.5 text-xs text-red-600">{r.error}</p>}</div> },
    { key: 'key', header: 'Key', render: r => <span className="text-xs text-gray-600">{r.key_name}</span> },
    { key: 'ms', header: 'Time', render: r => <span className="text-xs text-gray-600">{r.ms} ms</span> },
    { key: 'at', header: 'When', render: r => when(r.created_at) },
  ];
  return (
    <>
      <p className="mb-4 text-sm text-gray-500">The last 200 requests made with your keys. Kept for 30 days.</p>
      <Table><DataTable columns={columns} data={items} keyExtractor={r => r.id} emptyMessage={error ?? (loading ? 'Loading…' : 'No requests yet')} /></Table>
    </>
  );
}
