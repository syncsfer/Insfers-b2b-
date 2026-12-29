'use client';

import { useAccountInfo } from '@/lib/account';
import { mockReceipts } from '@/lib/mock-data';
import { useList } from '@/lib/records';
import type { EmailLog } from '@/lib/server/mail';

export interface ReceiptState {
  status: 'sent' | 'delivered' | 'opened' | 'pending' | 'failed' | 'bounced';
  email: string; at: string | null; error: string | null;
}

/** The latest receipt emailed for each payment, by payment id. */
export function useReceipts(): Map<string, ReceiptState> {
  const { database } = useAccountInfo();
  const { items } = useList<EmailLog>('emails', []);
  const out = new Map<string, ReceiptState>();
  if (!database) {
    for (const r of mockReceipts) {
      out.set(r.payment_intent_id, { status: r.status as ReceiptState['status'], email: r.customer_email, at: r.sent_at, error: r.error_message });
    }
    return out;
  }
  for (const e of items) {
    if (e.kind === 'receipt' && e.ref && !out.has(e.ref)) {
      out.set(e.ref, { status: e.status === 'sending' ? 'pending' : e.status, email: e.to, at: e.created_at, error: e.error });
    }
  }
  return out;
}
