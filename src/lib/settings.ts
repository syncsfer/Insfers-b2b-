import { DEFAULT_CURRENCY_SETTINGS, type CurrencySettings } from './currency-rules';
import type { EmailBrand } from './email/theme';
import type { ReceiptSettings } from '@/types';

/** Everything a merchant can set, apart from their business name and wallets. */
export interface MerchantSettings {
  business: { contact_email: string; website: string; support_email: string; postal_address: string };
  branding: { logo_url: string; brand_color: string };
  receipts: ReceiptSettings;
  /** Emails sent to customers without anyone pressing a button. */
  emails: { invoices: boolean; reminders: boolean; refunds: boolean };
  currencies: CurrencySettings | null;
}

export const DEFAULT_SUBJECT = 'Your receipt from {{merchant}}: {{amount}}';

export const DEFAULT_SETTINGS: MerchantSettings = {
  business: { contact_email: '', website: '', support_email: '', postal_address: '' },
  branding: { logo_url: '', brand_color: '#2563eb' },
  receipts: {
    auto_send: true, from_name: '', reply_to: '', bcc_email: null,
    subject_template: DEFAULT_SUBJECT, footer_message: '', include_tx_link: true,
  },
  emails: { invoices: true, reminders: true, refunds: true },
  currencies: null,
};

/** Fills in anything never saved, so callers can read every field. */
export function withDefaults(saved: Partial<MerchantSettings> | null | undefined): MerchantSettings {
  const d = DEFAULT_SETTINGS;
  return {
    business: { ...d.business, ...saved?.business },
    branding: { ...d.branding, ...saved?.branding },
    receipts: { ...d.receipts, ...saved?.receipts },
    emails: { ...d.emails, ...saved?.emails },
    currencies: saved?.currencies ?? null,
  };
}

export const currenciesOf = (s: MerchantSettings): CurrencySettings => s.currencies ?? DEFAULT_CURRENCY_SETTINGS;

export const brandOf = (merchantName: string, s: MerchantSettings): EmailBrand => ({
  merchantName, brandColor: s.branding.brand_color, logoUrl: s.branding.logo_url || null,
  supportEmail: s.business.support_email || null, footerMessage: null, postalAddress: s.business.postal_address || null,
});

/** What payers see of a merchant's branding. */
export interface PublicBrand { color: string; logo: string | null; supportEmail: string | null }

export const publicBrand = (s: MerchantSettings): PublicBrand => ({
  color: s.branding.brand_color, logo: s.branding.logo_url || null, supportEmail: s.business.support_email || null,
});
