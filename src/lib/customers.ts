'use client';

import { useMemo } from 'react';
import { mockCustomers, mockPayments } from '@/lib/mock-data';
import { useInvoices, usePayments, useRecords } from '@/lib/records';
import type { Currency, Invoice, PaymentIntent } from '@/types';

/** What a merchant writes about a customer. Everything else comes from their payments. */
interface Note { id: string; key: string; label: string; blocked: boolean; wallets: string[] }

export interface CustomerSummary {
  /** Their email, or their wallet when they never gave one. */
  key: string;
  email: string | null;
  wallets: string[];
  label: string;
  blocked: boolean;
  payments: PaymentIntent[];
  /** Paid so far, by currency. Different coins are never added together. */
  paid: Partial<Record<Currency, number>>;
  openInvoices: Invoice[];
}

export const same = (wallet: string) => (wallet.startsWith('0x') ? wallet.toLowerCase() : wallet);

export function summarize(payments: PaymentIntent[], invoices: Invoice[], notes: Note[]): CustomerSummary[] {
  const paid = payments.filter(p => p.status === 'succeeded');
  // A wallet that once came with an email belongs to that person everywhere.
  const owner = new Map<string, string>();
  for (const p of paid) if (p.customer_email) owner.set(same(p.from_address), p.customer_email.toLowerCase());

  const customers = new Map<string, CustomerSummary>();
  const customer = (key: string, email: string | null) => {
    let c = customers.get(key);
    if (!c) customers.set(key, c = { key, email, wallets: [], label: '', blocked: false, payments: [], paid: {}, openInvoices: [] });
    return c;
  };
  for (const p of paid) {
    const wallet = same(p.from_address);
    const email = owner.get(wallet) ?? null;
    const c = customer(email ?? wallet, email);
    c.payments.push(p);
    c.paid[p.currency] = (c.paid[p.currency] ?? 0) + p.amount;
    if (!c.wallets.includes(wallet)) c.wallets.push(wallet);
  }
  for (const i of invoices) {
    if (!i.customer_email || i.status === 'draft' || i.status === 'void') continue;
    const c = customer(i.customer_email.toLowerCase(), i.customer_email.toLowerCase());
    if (i.status !== 'paid') c.openInvoices.push(i);
  }
  for (const c of customers.values()) {
    const note = notes.find(n => n.key === c.key) ?? notes.find(n => n.wallets.some(w => c.wallets.includes(w)));
    if (note) { c.label = note.label; c.blocked = note.blocked; }
  }
  return [...customers.values()].sort((a, b) => (b.payments[0]?.created_at ?? '').localeCompare(a.payments[0]?.created_at ?? ''));
}

const SAMPLE_NOTES: Note[] = mockCustomers.map(c => ({
  id: c.id, key: same(c.wallet_address), label: c.label ?? '', blocked: c.is_blocked, wallets: [same(c.wallet_address)],
}));

export function useCustomers() {
  const payments = usePayments();
  const invoices = useInvoices();
  const notes = useRecords<Note>('customers', SAMPLE_NOTES);
  const { real } = payments;
  const items = useMemo(
    () => summarize(real ? payments.items : mockPayments, invoices.items, notes.items),
    [real, payments.items, invoices.items, notes.items]);

  /** Saves a label or a block, against every wallet this customer has used. */
  const annotate = (c: CustomerSummary, changes: { label?: string; blocked?: boolean }) => {
    const note = { key: c.key, label: c.label, blocked: c.blocked, wallets: c.wallets, ...changes };
    const existing = notes.items.find(n => n.key === c.key) ?? notes.items.find(n => n.wallets.some(w => c.wallets.includes(w)));
    return existing ? notes.update(existing.id, note) : notes.add(note);
  };
  return { items, real, loading: payments.loading || invoices.loading, error: payments.error, annotate };
}
