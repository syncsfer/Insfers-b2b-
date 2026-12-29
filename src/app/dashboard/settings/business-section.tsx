'use client';

import { Field, inputClass } from '@/components/ui/form';
import { useSettings } from '@/lib/account';
import { Card, useDraft } from './parts';

export function BusinessSection() {
  const { businessName, settings } = useSettings();
  const { draft, set, saveButton } = useDraft(
    { businessName, ...settings.business },
    ({ businessName: name, ...business }) => ({ businessName: name, settings: { business } }));
  const input = (key: keyof typeof draft, placeholder = '', type = 'text') => (
    <input className={inputClass} type={type} placeholder={placeholder} value={draft[key]} onChange={e => set({ [key]: e.target.value })} />
  );
  return (
    <Card title="Business information" description="Shown to customers at checkout and on receipts and invoices.">
      <div className="space-y-4">
        <Field label="Business name">{input('businessName')}</Field>
        <Field label="Contact email" hint="How we reach you. Customers don’t see it.">{input('contact_email', 'you@company.com', 'email')}</Field>
        <Field label="Support email" hint="Shown to customers who need help with a payment.">{input('support_email', 'support@company.com', 'email')}</Field>
        <Field label="Website">{input('website', 'https://company.com', 'url')}</Field>
        <Field label="Postal address" hint="Optional. Added to the foot of your emails.">{input('postal_address')}</Field>
        {saveButton}
      </div>
    </Card>
  );
}
