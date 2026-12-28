'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '@/lib/api';
import { useAccountInfo } from '@/lib/account';
import { mockInvoices, mockPaymentLinks, mockPayments } from '@/lib/mock-data';
import { useCollection } from '@/lib/use-collection';
import type { Chain, Invoice, PaymentIntent, PaymentLink } from '@/types';

/**
 * The merchant's links, invoices and payments.
 *
 * Read from the database when one is connected, and otherwise from the sample
 * data held in this browser. Lists refresh while the tab is open, which is how
 * a payment appears without a reload.
 */
const REFRESH_MS = 5_000;

interface Records<T> {
  items: T[];
  /** Real records from the database, not samples. */
  real: boolean;
  loading: boolean;
  error: string | null;
}

function useList<T>(name: 'links' | 'invoices' | 'payments', sample: T[]): Records<T> {
  const { database, account } = useAccountInfo();
  const query = useQuery({
    queryKey: ['records', account?.id, name],
    queryFn: async () => (await api<{ data: T[] }>(`/api/data/${name}`)).data,
    enabled: database,
    refetchInterval: REFRESH_MS,
    refetchOnWindowFocus: 'always',
    staleTime: 0,
  });
  if (!database) return { items: sample, real: false, loading: false, error: null };
  return {
    items: query.data ?? [], real: true, loading: query.isPending,
    error: query.data ? null : query.error?.message ?? null,
  };
}

export const usePayments = () => useList<PaymentIntent>('payments', mockPayments);

export function usePaymentLinks() {
  const local = useCollection<PaymentLink>('payment-links', mockPaymentLinks);
  const list = useList<PaymentLink>('links', local.items);
  const client = useQueryClient();
  /** Saves to the database and returns the new link's id. */
  const create = async (link: Pick<PaymentLink, 'name' | 'amount' | 'currency' | 'chains' | 'payout'>) => {
    const { id } = await api<{ id: string }>('/api/data/links', 'POST', link);
    await client.invalidateQueries({ queryKey: ['records'] });
    return id;
  };
  return { ...list, addLocal: local.add, create };
}

export function useInvoices() {
  const local = useCollection<Invoice>('invoices', mockInvoices);
  const list = useList<Invoice>('invoices', local.items);
  const client = useQueryClient();
  const create = async (invoice: {
    customerEmail: string; currency: string; status: 'draft' | 'sent'; dueDate: string;
    items: Invoice['items']; memo: string | null; payout: Invoice['payout'];
  }) => {
    const { id } = await api<{ id: string }>('/api/data/invoices', 'POST', invoice);
    await client.invalidateQueries({ queryKey: ['records'] });
    return id;
  };
  return { ...list, addLocal: local.add, create };
}

export type PublicItem =
  | { kind: 'link'; link: PaymentLink; merchantName: string }
  | { kind: 'invoice'; invoice: Invoice; merchantName: string };

/** A link or invoice as its payer sees it. `item` is null when it is not stored. */
export function usePublicItem(id: string | null) {
  const query = useQuery({
    queryKey: ['public-item', id],
    enabled: !!id,
    retry: 2,
    queryFn: async (): Promise<PublicItem | null> => {
      try {
        return await api<PublicItem>(`/api/public/items/${id}`);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null;
        throw error;
      }
    },
  });
  return { item: query.data ?? null, loading: !!id && query.isPending, failed: query.isError };
}

/**
 * Tells the server which transaction paid a link or invoice. It checks the
 * chain itself, so repeating this is harmless, and it keeps trying because the
 * merchant's record depends on it arriving once.
 */
export async function reportPayment(entityId: string, chain: Chain, hash: string) {
  for (const wait of [0, 2_000, 5_000, 15_000]) {
    await new Promise(r => setTimeout(r, wait));
    try {
      await api('/api/public/payments', 'POST', { entityId, chain, hash });
      return;
    } catch (error) {
      // 4xx is an answer, apart from being asked to slow down.
      if (error instanceof ApiError && error.status < 500 && error.status !== 429) return;
    }
  }
}
