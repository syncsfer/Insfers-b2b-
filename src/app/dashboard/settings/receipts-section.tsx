'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { Mail } from 'lucide-react';
import { Button, Field, inputClass, useAction } from '@/components/ui/form';
import { useAccountInfo, useMail, useSettings } from '@/lib/account';
import { api } from '@/lib/api';
import { renderReceiptEmail } from '@/lib/email';
import { mockPayments, mockReceipts } from '@/lib/mock-data';
import { useRefresh } from '@/lib/records';
import { Card, Switch, useDraft } from './parts';

export function ReceiptsSection() {
  const { settings, brand, businessName } = useSettings();
  const { account } = useAccountInfo();
  const mail = useMail();
  const refresh = useRefresh();
  const { run, busy } = useAction();
  const { draft, set, dirty, saveButton } = useDraft(settings.receipts, receipts => ({
    settings: { receipts: { ...receipts, bcc_email: receipts.bcc_email || null } },
  }));
  const text = (key: 'from_name' | 'reply_to' | 'bcc_email' | 'subject_template', placeholder: string, type = 'text') => (
    <input className={inputClass} type={type} placeholder={placeholder} value={draft[key] ?? ''} onChange={e => set({ [key]: e.target.value })} />
  );
  // The email a customer would get, from an example payment.
  const preview = useMemo(
    () => renderReceiptEmail(mockReceipts[0], draft, mockPayments.find(p => p.id === mockReceipts[0].payment_intent_id), '', brand),
    [draft, brand]);

  return (
    <div className="space-y-4">
      <Card title="Email receipts" description="Sent to your customer when their payment is confirmed on-chain.">
        <div className="space-y-4">
          <Switch
            label="Send receipts automatically" checked={draft.auto_send} onChange={auto_send => set({ auto_send })}
            hint={draft.auto_send ? 'To anyone whose email we have: invoices, and payers who leave one at checkout.' : 'Send them yourself from each payment.'}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="From name" hint="The sender’s name in the customer’s inbox.">{text('from_name', businessName)}</Field>
            <Field label="Reply-to address" hint="Where replies go.">{text('reply_to', settings.business.support_email || account?.email || 'you@company.com', 'email')}</Field>
          </div>
          <Field label="BCC address (optional)" hint="Get a copy of every receipt.">{text('bcc_email', 'receipts@company.com', 'email')}</Field>
          <Field label="Subject line" hint="You can use {{merchant}}, {{amount}} and {{receipt_id}}.">{text('subject_template', '')}</Field>
          <Field label="Footer message">
            <textarea className={`${inputClass} h-20 resize-none`} value={draft.footer_message} onChange={e => set({ footer_message: e.target.value })} placeholder="Thank you for your business." />
          </Field>
          <Switch label="Include the transaction link" hint="Lets customers check the payment on a block explorer." checked={draft.include_tx_link} onChange={include_tx_link => set({ include_tx_link })} />
          {saveButton}
          <div className="border-t border-gray-100 pt-4">
            <Button
              tone="plain" icon={Mail} busy={busy} disabled={!mail.on || dirty}
              onClick={() => run(async () => { await api('/api/data/emails', 'POST', { kind: 'test' }); await refresh(); }, `Test receipt sent to ${account?.person.email}`)}
            >
              Send test receipt
            </Button>
            <p className="mt-1.5 text-xs text-gray-500">
              {mail.reason ? <>{mail.reason}. <Link href="/dashboard/settings?tab=emails" className="text-blue-600 hover:underline">See Emails</Link></>
                : dirty ? 'Save your changes first.' : `Goes to you, at ${account?.person.email}.`}
            </p>
          </div>
        </div>
      </Card>
      <Card title="Preview" description={`Subject: ${preview.subject}`}>
        <iframe title="Receipt preview" srcDoc={preview.html} sandbox="" className="w-full rounded-lg border border-gray-200" style={{ height: 620 }} />
      </Card>
    </div>
  );
}
