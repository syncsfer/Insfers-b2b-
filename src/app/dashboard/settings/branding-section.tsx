'use client';

import { Field, inputClass } from '@/components/ui/form';
import { MerchantMark } from '@/components/ui/merchant-mark';
import { useSettings } from '@/lib/account';
import { Card, useDraft } from './parts';

export function BrandingSection() {
  const { businessName, settings } = useSettings();
  const { draft, set, saveButton } = useDraft(settings.branding, branding => ({ settings: { branding } }));
  const color = /^#[0-9a-f]{6}$/i.test(draft.brand_color) ? draft.brand_color : '#2563eb';
  return (
    <Card title="Branding" description="Your logo and color on payment links, invoices, checkout, receipts and emails.">
      <div className="space-y-4">
        <Field label="Logo URL" hint="A square PNG or JPG that is already online, starting with https://">
          <input className={inputClass} value={draft.logo_url} onChange={e => set({ logo_url: e.target.value })} placeholder="https://company.com/logo.png" />
        </Field>
        <Field label="Brand color">
          <span className="flex items-center gap-3">
            <input type="color" aria-label="Pick a color" value={color} onChange={e => set({ brand_color: e.target.value })} className="h-10 w-10 cursor-pointer rounded-lg border border-gray-200" />
            <input className={`${inputClass} !w-32 font-mono`} value={draft.brand_color} onChange={e => set({ brand_color: e.target.value })} />
          </span>
        </Field>
        <div className="rounded-xl border border-gray-200 bg-gray-50 p-6">
          <div className="mx-auto w-[280px] rounded-xl bg-white p-6 text-center shadow-lg">
            <MerchantMark name={businessName} brand={{ color, logo: draft.logo_url.startsWith('https://') ? draft.logo_url : null, supportEmail: null }} />
            <p className="mt-3 text-sm font-semibold text-gray-900">{businessName}</p>
            <p className="mb-4 text-xs text-gray-500">$50.00 USDC</p>
            <div className="flex h-10 items-center justify-center rounded-lg text-sm font-medium text-white" style={{ backgroundColor: color }}>Pay $50.00</div>
          </div>
        </div>
        {saveButton}
      </div>
    </Card>
  );
}
