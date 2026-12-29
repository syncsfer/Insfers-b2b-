'use client';

import { useState } from 'react';
import { Copy, Pause, Play, Plus, X } from 'lucide-react';
import { PayoutFields, payoutNeeds } from '@/components/payout-fields';
import { CurrencySelect } from '@/components/ui/currency-select';
import { DataTable, type Column } from '@/components/ui/data-table';
import {
  Button, Empty, Field, inputClass, PageHeader, parseMinor, Stat, Tabs, useAction, useCopy,
} from '@/components/ui/form';
import { Modal } from '@/components/ui/modal';
import { StatusPill } from '@/components/ui/status-pill';
import { api } from '@/lib/api';
import { chainsFor } from '@/lib/balances';
import { SUBSCRIPTION_INTERVALS, type SubscriptionInterval } from '@/lib/catalog-options';
import { formatAmount, getCoin, toUsdCents } from '@/lib/currencies';
import { mockCustomers, mockPlans, mockSubscriptions } from '@/lib/mock-data';
import { usePayoutAddresses } from '@/lib/payout-addresses';
import { useList, useRecords, useRefresh } from '@/lib/records';
import { formatDay, formatUSDC } from '@/lib/utils';
import type { Currency, Plan, SubscriptionRecord } from '@/types';

const SAMPLE: SubscriptionRecord[] = mockSubscriptions.map(s => ({
  id: s.id, plan_id: mockPlans.find(p => p.name === s.plan_name)?.id ?? '', plan_name: s.plan_name, amount: s.amount,
  currency: 'USDC', interval: s.interval, status: s.status as SubscriptionRecord['status'],
  customer_email: mockCustomers.find(c => c.id === s.customer_id)?.email ?? 'Anonymous',
  next_billing_at: s.next_billing_date, created_at: s.created_at, open_invoices: [], paid_count: 0,
}));
const PER_YEAR = { week: 52, month: 12, year: 1 };
const monthly = (s: SubscriptionRecord) => toUsdCents(s.amount, s.currency) * PER_YEAR[s.interval] / 12;
const price = (p: { amount: number; currency?: Currency; interval: string }) =>
  `${formatAmount(p.amount, p.currency ?? 'USDC')} ${p.currency ?? 'USDC'} / ${p.interval}`;

type Tab = SubscriptionRecord['status'] | 'all' | 'plans';

export default function SubscriptionsPage() {
  const { items, real, loading, error } = useList<SubscriptionRecord>('subscriptions', SAMPLE);
  const plans = useRecords<Plan>('plans', mockPlans);
  const refresh = useRefresh();
  const { run } = useAction();
  const copy = useCopy();
  const [tab, setTab] = useState<Tab>('all');
  const [adding, setAdding] = useState<'plan' | 'subscription' | null>(null);

  const setStatus = (id: string, status: 'active' | 'paused' | 'canceled', done: string) => run(async () => {
    await api(`/api/data/subscriptions/${id}`, 'PATCH', { status });
    await refresh();
  }, done);
  const live = items.filter(s => s.status === 'active' || s.status === 'past_due');

  const columns: Column<SubscriptionRecord>[] = [
    { key: 'status', header: 'Status', width: '110px', render: s => <StatusPill status={s.status} size="sm" /> },
    { key: 'customer', header: 'Customer', width: '220px', render: s => <span className="text-sm text-gray-900">{s.customer_email}</span> },
    { key: 'plan', header: 'Plan', width: '200px', render: s => <div><div className="text-sm font-medium text-gray-900">{s.plan_name}</div><div className="text-xs text-gray-500">{price(s)}</div></div> },
    { key: 'next', header: 'Next invoice', width: '120px', render: s => <span className="text-sm text-gray-600">{s.status === 'canceled' || s.status === 'paused' ? '-' : formatDay(s.next_billing_at)}</span> },
    { key: 'invoices', header: 'Invoices', width: '140px', render: s => <span className="text-xs text-gray-500">{s.paid_count} paid, {s.open_invoices.length} open</span> },
    {
      key: 'actions', header: '', width: '200px', align: 'right',
      render: s => real && s.status !== 'canceled' && (
        <div className="flex justify-end gap-1.5">
          <Button small icon={Copy} onClick={() => copy(`${window.location.origin}/s/${s.id}`, 'Customer page')}>Copy link</Button>
          {s.status === 'paused'
            ? <Button small tone="plain" aria-label="Resume" title="Resume" icon={Play} onClick={() => setStatus(s.id, 'active', 'Subscription resumed')} />
            : <Button small tone="plain" aria-label="Pause" title="Pause" icon={Pause} onClick={() => setStatus(s.id, 'paused', 'Subscription paused')} />}
          <Button small tone="danger" aria-label="Cancel" title="Cancel" icon={X} onClick={() => {
            if (window.confirm(`Cancel ${s.customer_email}’s ${s.plan_name} subscription? No more invoices will be created.`)) setStatus(s.id, 'canceled', 'Subscription canceled');
          }} />
        </div>
      ),
    },
  ];

  const statuses: Tab[] = ['active', 'trialing', 'past_due', 'paused', 'canceled'];
  return (
    <div>
      <PageHeader title="Subscriptions" description="Each period creates an invoice for the customer to pay">
        <Button tone="plain" icon={Plus} onClick={() => setAdding('plan')}>Create plan</Button>
        {real && <Button icon={Plus} disabled={!plans.items.some(p => p.active)} onClick={() => setAdding('subscription')}>Add subscriber</Button>}
      </PageHeader>
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Monthly recurring revenue" value={`≈ ${formatUSDC(Math.round(live.reduce((sum, s) => sum + monthly(s), 0)))}`} note="US dollar equivalent" />
        <Stat label="Active subscribers" value={live.length} />
        <Stat label="Past due" value={items.filter(s => s.status === 'past_due').length} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[
        { value: 'all', label: 'All', count: items.length },
        ...statuses.map(value => ({ value, label: value === 'past_due' ? 'Past due' : value[0].toUpperCase() + value.slice(1), count: items.filter(s => s.status === value).length })),
        { value: 'plans', label: 'Plans', count: plans.items.length },
      ]} />
      {tab === 'plans' ? <>
        {plans.items.length === 0 && <Empty title={plans.loading ? 'Loading…' : 'No plans yet'}>Create a plan, then add the customers who are on it.</Empty>}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {plans.items.map(p => (
            <div key={p.id} className="rounded-xl border border-gray-200 bg-white p-5">
              <h3 className="font-semibold text-gray-900">{p.name}</h3>
              <p className="mt-2 text-lg font-bold text-gray-900">{price(p)}</p>
              {p.trial_days > 0 && <p className="mt-1 text-xs text-blue-600">{p.trial_days}-day free trial</p>}
              <p className="mt-2 text-xs text-gray-500">{real ? live.filter(s => s.plan_id === p.id).length : p.subscriber_count} active subscribers</p>
              <button onClick={() => run(() => plans.update(p.id, { active: !p.active }))} className="mt-3 text-xs font-medium text-blue-600">
                {p.active ? 'Stop new subscribers' : 'Reopen to subscribers'}
              </button>
            </div>
          ))}
        </div>
      </> : (
        <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
          <DataTable columns={columns} data={items.filter(s => tab === 'all' || s.status === tab)} keyExtractor={s => s.id}
            emptyMessage={error ?? (loading ? 'Loading…' : plans.items.length ? 'No subscriptions here' : 'Create a plan to get started')} />
        </div>
      )}
      <p className="mt-3 text-xs text-gray-400">
        Wallets cannot be charged automatically, so customers pay each invoice themselves. Send them their customer page once: it always shows what is due.
      </p>
      {adding === 'plan' && <NewPlan plans={plans} onClose={() => setAdding(null)} />}
      {adding === 'subscription' && (
        <NewSubscription plans={plans.items.filter(p => p.active)} onClose={() => setAdding(null)} onCreated={async id => {
          await refresh();
          copy(`${window.location.origin}/s/${id}`, 'Subscriber added. Customer page');
          setAdding(null);
        }} />
      )}
    </div>
  );
}

function NewPlan({ plans, onClose }: { plans: ReturnType<typeof useRecords<Plan>>; onClose: () => void }) {
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState<Currency>('USDC');
  const [amount, setAmount] = useState('');
  const [interval, setInterval] = useState<SubscriptionInterval>('month');
  const [trial, setTrial] = useState('0');
  const { run, busy } = useAction();
  const minor = parseMinor(amount, getCoin(currency).minorUnits);
  const save = async () => {
    if (await run(() => plans.add({ name, currency, amount: minor, interval, trial_days: Number(trial), active: true, subscriber_count: 0 }), `Plan “${name}” created`)) onClose();
  };
  return (
    <Modal open onClose={onClose} title="Create plan" footer={<>
      <Button tone="plain" onClick={onClose}>Cancel</Button>
      <Button onClick={save} busy={busy} disabled={!name.trim() || !(minor > 0)}>Create plan</Button>
    </>}>
      <div className="space-y-4">
        <Field label="Plan name"><input className={inputClass} value={name} onChange={e => setName(e.target.value)} placeholder="Pro Monthly" /></Field>
        <Field label="Currency"><CurrencySelect value={currency} onChange={setCurrency} isDisabled={c => (chainsFor(c).length ? null : 'Not available yet')} /></Field>
        <div className="grid grid-cols-3 gap-4">
          <Field label={`Price (${currency})`}><input className={inputClass} type="number" min="0" value={amount} onChange={e => setAmount(e.target.value)} /></Field>
          <Field label="Billed every">
            <select className={inputClass} value={interval} onChange={e => setInterval(e.target.value as SubscriptionInterval)}>
              {SUBSCRIPTION_INTERVALS.map(i => <option key={i} value={i}>{i}</option>)}
            </select>
          </Field>
          <Field label="Free trial (days)"><input className={inputClass} type="number" min="0" max="365" value={trial} onChange={e => setTrial(e.target.value)} /></Field>
        </div>
      </div>
    </Modal>
  );
}

function NewSubscription({ plans, onClose, onCreated }: { plans: Plan[]; onClose: () => void; onCreated: (id: string) => Promise<void> }) {
  const [planId, setPlanId] = useState(plans[0].id);
  const [email, setEmail] = useState('');
  const { payout, setPayout } = usePayoutAddresses();
  const { run, busy } = useAction();
  const currency = plans.find(p => p.id === planId)?.currency ?? 'USDC';
  // Either wallet is enough: customers are offered the networks it covers.
  const needs = payoutNeeds(currency, chainsFor(currency), payout);
  const canPay = (!!payout.evm && needs.evmOk) || (!!payout.solana && needs.solanaOk);
  return (
    <Modal open onClose={onClose} title="Add subscriber" footer={<>
      <Button tone="plain" onClick={onClose}>Cancel</Button>
      <Button busy={busy} disabled={!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !canPay} onClick={() => run(async () => {
        const { id } = await api<{ id: string }>('/api/data/subscriptions', 'POST', { planId, email, payout });
        await onCreated(id);
      })}>Add subscriber</Button>
    </>}>
      <div className="space-y-4">
        <Field label="Plan">
          <select className={inputClass} value={planId} onChange={e => setPlanId(e.target.value)}>
            {plans.map(p => <option key={p.id} value={p.id}>{p.name} ({price(p)})</option>)}
          </select>
        </Field>
        <Field label="Customer email"><input className={inputClass} type="email" value={email} onChange={e => setEmail(e.target.value)} /></Field>
        <PayoutFields needs={needs} payout={payout} setPayout={setPayout} note="One is enough." />
      </div>
    </Modal>
  );
}
