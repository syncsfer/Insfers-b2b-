'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Bot, Copy, KeyRound, Pause, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { Button, Empty, Field, inputClass, PageHeader, parseMinor, Tabs, useAction, useCopy } from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { StatusPill } from '@/components/ui/status-pill';
import { useAccountInfo } from '@/lib/account';
import { api } from '@/lib/api';
import { formatAmount } from '@/lib/currencies';
import { mockAgentActions, mockAgents } from '@/lib/mock-data';
import { useList, useRecords } from '@/lib/records';
import { useTransfers } from '@/lib/transfers';
import { formatRelativeTime, formatUSDC } from '@/lib/utils';
import type { Currency } from '@/types';

interface Agent {
  id: string; name: string; description: string; permissions: string[];
  /** US cents. */
  tx_limit: number; daily_limit: number; paused: boolean; created_at: string;
}
interface Activity {
  id: string; agent_id: string; action: string; summary: string; ok: boolean;
  amount: number | null; currency: Currency | null; ref: string | null; created_at: string;
}

const PERMISSIONS: Record<string, { label: string; text: string }> = {
  create_invoice: { label: 'Create invoices', text: 'Invoices are live straight away' },
  collect_payment: { label: 'Create payment links', text: 'Paid into your settlement wallet' },
  send_payment: { label: 'Ask to send money', text: 'Nothing moves until you sign' },
  issue_refund: { label: 'Ask to refund', text: 'Nothing moves until you sign' },
  monitor_activity: { label: 'Read payments and invoices', text: 'Includes customer emails' },
};
const SAMPLE: Agent[] = mockAgents.map(a => ({
  id: a.id, name: a.name, description: a.description, permissions: a.capabilities.filter(c => c in PERMISSIONS),
  tx_limit: a.spending_limit_per_tx, daily_limit: a.spending_limit_daily, paused: a.status !== 'active', created_at: a.created_at,
}));
const SAMPLE_ACTIVITY: Activity[] = mockAgentActions.map(a => ({
  id: a.id, agent_id: a.agent_id, action: a.type, summary: a.title, ok: a.status !== 'failed', amount: a.amount,
  currency: 'USDC', ref: a.entity_id, created_at: a.created_at,
}));

export default function AgentsPage() {
  const agents = useRecords<Agent>('agents', SAMPLE);
  const activity = useList<Activity>('agent-activity', SAMPLE_ACTIVITY);
  const transfers = useTransfers();
  const { account } = useAccountInfo();
  const [tab, setTab] = useState<'agents' | 'activity' | 'guide'>('agents');
  const [editing, setEditing] = useState<Agent | 'new' | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const { run } = useAction();
  const waiting = transfers.items.filter(t => t.details?.agentId && t.status === 'draft' && t.recipient_address);
  const issueKey = async (id: string) => setKey((await api<{ key: string }>(`/api/data/agent-keys/${id}`, 'POST', {})).key);

  return (
    <div>
      <PageHeader title="AI Agents" description="Give an AI agent its own key to bill customers and prepare payments. Only you can sign them.">
        <Button icon={Plus} onClick={() => setEditing('new')}>New agent</Button>
      </PageHeader>
      {waiting.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          {waiting.length} request{waiting.length === 1 ? '' : 's'} from agents waiting for your signature
          <Link href="/dashboard/actions" className="font-medium text-blue-700">Review</Link>
        </div>
      )}
      {agents.real && !account?.payout && (
        <div className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Agents need to know where you get paid before they can bill anyone. <Link href="/dashboard/wallets" className="font-medium underline">Save your settlement wallet</Link>
        </div>
      )}
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'agents', label: 'Agents', count: agents.items.length }, { value: 'activity', label: 'Activity' }, { value: 'guide', label: 'How to connect one' },
      ]} />
      {tab === 'agents' && (
        <div className="grid gap-4 lg:grid-cols-2">
          {agents.items.length === 0 && <Empty title={agents.error ?? (agents.loading ? 'Loading…' : 'No agents yet')} />}
          {agents.items.map(a => (
            <div key={a.id} className="rounded-xl border border-gray-200 bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600"><Bot size={18} /></div>
                  <div><h3 className="font-semibold text-gray-900">{a.name}</h3><p className="text-sm text-gray-500">{a.description}</p></div>
                </div>
                <StatusPill status={a.paused ? 'paused' : 'active'} size="sm" />
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {a.permissions.map(p => <span key={p} className="rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">{PERMISSIONS[p]?.label}</span>)}
              </div>
              <p className="mt-3 text-xs text-gray-500">Limits: {formatUSDC(a.tx_limit)} each, {formatUSDC(a.daily_limit)} a day</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {agents.real && <Button small tone="plain" icon={KeyRound} onClick={() => { if (window.confirm(`Make a new key for ${a.name}? Its current key stops working.`)) run(() => issueKey(a.id)); }}>New key</Button>}
                <Button small tone="plain" icon={Pencil} onClick={() => setEditing(a)}>Edit</Button>
                <Button small tone="plain" icon={a.paused ? Play : Pause} onClick={() => run(() => agents.update(a.id, { paused: !a.paused }), a.paused ? 'Agent resumed' : 'Agent paused')}>{a.paused ? 'Resume' : 'Pause'}</Button>
                <Button small tone="danger" icon={Trash2} onClick={() => { if (window.confirm(`Delete ${a.name}? Its key stops working at once.`)) run(() => agents.remove(a.id), 'Agent deleted'); }}>Delete</Button>
              </div>
            </div>
          ))}
        </div>
      )}
      {tab === 'activity' && (
        <div className="rounded-xl border border-gray-200 bg-white">
          {activity.items.length === 0 && <p className="px-5 py-8 text-sm text-gray-500">{activity.loading ? 'Loading…' : 'Nothing yet. What agents do through the API shows here.'}</p>}
          {activity.items.map(x => (
            <div key={x.id} className="flex items-center justify-between gap-4 border-b border-gray-50 px-5 py-3 last:border-0">
              <div><p className={`text-sm ${x.ok ? 'text-gray-900' : 'text-red-700'}`}>{x.summary}</p><p className="text-xs text-gray-400">{agents.items.find(a => a.id === x.agent_id)?.name ?? 'Deleted agent'}, {formatRelativeTime(x.created_at)}</p></div>
              {x.amount !== null && x.currency && <span className="text-sm font-semibold">{formatAmount(x.amount, x.currency)} {x.currency}</span>}
            </div>
          ))}
        </div>
      )}
      {tab === 'guide' && <Guide />}
      {editing && (
        <AgentForm agent={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSave={async data => {
          if (editing !== 'new') return agents.update(editing.id, data);
          const id = await agents.add(data);
          if (agents.real) await issueKey(id);
        }} />
      )}
      {key && <KeyDialog value={key} onClose={() => { setKey(null); setTab('guide'); }} />}
    </div>
  );
}

function AgentForm({ agent, onSave, onClose }: { agent: Agent | null; onSave: (a: Partial<Agent>) => Promise<unknown>; onClose: () => void }) {
  const [name, setName] = useState(agent?.name ?? '');
  const [description, setDescription] = useState(agent?.description ?? '');
  const [permissions, setPermissions] = useState(agent?.permissions ?? ['create_invoice', 'monitor_activity']);
  const [tx, setTx] = useState(String((agent?.tx_limit ?? 10_000) / 100));
  const [daily, setDaily] = useState(String((agent?.daily_limit ?? 50_000) / 100));
  const { run, busy } = useAction();
  const limits = { tx_limit: parseMinor(tx, 100), daily_limit: parseMinor(daily, 100) };
  return (
    <Modal open onClose={onClose} title={agent ? `Edit ${agent.name}` : 'New agent'} footer={<>
      <Button tone="plain" onClick={onClose}>Cancel</Button>
      <Button busy={busy} disabled={!name.trim() || !permissions.length || !(limits.tx_limit > 0) || !(limits.daily_limit > 0)}
        onClick={async () => { if (await run(() => onSave({ name, description, permissions, ...limits, paused: agent?.paused ?? false }), 'Agent saved')) onClose(); }}>{agent ? 'Save' : 'Create agent'}</Button>
    </>}>
      <div className="space-y-4">
        <Field label="Name"><input className={inputClass} value={name} onChange={e => setName(e.target.value)} placeholder="Billing assistant" /></Field>
        <Field label="What it does"><input className={inputClass} value={description} onChange={e => setDescription(e.target.value)} /></Field>
        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-700">What it may do</p>
          {Object.entries(PERMISSIONS).map(([id, p]) => (
            <label key={id} className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input type="checkbox" className="mt-1" checked={permissions.includes(id)} onChange={() => setPermissions(list => (list.includes(id) ? list.filter(x => x !== id) : [...list, id]))} />
              <span><span className="text-gray-900">{p.label}</span> <span className="block text-xs text-gray-400">{p.text}</span></span>
            </label>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Most per transfer ($)" hint="Sends and refunds"><input className={inputClass} type="number" min="0" value={tx} onChange={e => setTx(e.target.value)} /></Field>
          <Field label="Most per day ($)" hint="Sends and refunds"><input className={inputClass} type="number" min="0" value={daily} onChange={e => setDaily(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function KeyDialog({ value, onClose }: { value: string; onClose: () => void }) {
  const copy = useCopy();
  return (
    <Modal open onClose={onClose} title="Your agent’s key" footer={<><Button tone="plain" onClick={onClose}>Done</Button><Button icon={Copy} onClick={() => copy(value, 'Key')}>Copy key</Button></>}>
      <p className="text-sm text-gray-600">Copy it now. We do not keep it, so it cannot be shown again. Treat it like a password.</p>
      <p className="mt-3 break-all rounded-lg bg-gray-50 p-3 font-mono text-xs text-gray-900">{value}</p>
    </Modal>
  );
}

function Guide() {
  const copy = useCopy();
  const base = typeof window === 'undefined' ? '' : window.location.origin;
  const example = `curl ${base}/api/v1/invoices \\
  -H "Authorization: Bearer YOUR_AGENT_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"customer_email": "customer@example.com", "currency": "USDC",
       "items": [{"description": "Consulting", "unit_price": 5000, "quantity": 2}]}'`;
  const calls = [
    ['GET', 'me', 'Its name and permissions'], ['GET', 'payments', 'Payments received'], ['GET', 'invoices', 'All invoices'],
    ['POST', 'invoices', 'customer_email, currency, items, and optionally due_in_days and memo'],
    ['POST', 'payment_links', 'name, amount, currency'],
    ['POST', 'transfers', 'amount, currency, network, to, and optionally label and memo'],
    ['POST', 'refunds', 'payment_id, amount, and optionally reason and method (direct or claimable)'],
  ];
  return (
    <div className="max-w-3xl space-y-5 rounded-xl border border-gray-200 bg-white p-6">
      <p className="text-sm text-gray-600">Give your agent its key and this address. Amounts are in the coin’s smallest unit, so 5000 is 50.00 USDC. Networks are base, ethereum, polygon, arbitrum, optimism and solana.</p>
      <div className="relative">
        <pre className="overflow-x-auto rounded-lg bg-gray-900 p-4 text-xs text-gray-100">{example}</pre>
        <Button small tone="plain" className="absolute right-2 top-2 bg-white" onClick={() => copy(example, 'Example')}>Copy</Button>
      </div>
      <table className="w-full text-left text-sm">
        <tbody>
          {calls.map(([method, path, text]) => (
            <tr key={method + path} className="border-t border-gray-100"><td className="py-2 pr-4 align-top font-mono text-xs text-gray-500">{method}</td><td className="py-2 pr-4 align-top font-mono text-xs text-gray-900">/api/v1/{path}</td><td className="py-2 text-gray-600">{text}</td></tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
