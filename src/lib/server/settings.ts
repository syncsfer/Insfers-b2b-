import 'server-only';
import { normalise } from '@/lib/currency-rules';
import { DEFAULT_SUBJECT, type MerchantSettings } from '@/lib/settings';
import { isEmail } from './http';
import { text } from './validate';

type Raw = Record<string, unknown>;

/** Thrown inside this file only, and turned into the sentence it carries. */
class Bad extends Error {}
const bad = (message: string): never => { throw new Bad(message); };

const optional = (v: unknown, max: number, what: string) => {
  if (v == null || v === '' || (typeof v === 'string' && !v.trim())) return '';
  return text(v, max) ?? bad(`${what} is too long`);
};
const email = (v: unknown, what: string) => {
  const s = optional(v, 254, what);
  return !s || isEmail(s) ? s : bad(`${what} is not a valid email address`);
};
const link = (v: unknown, what: string, protocols: string[]) => {
  const s = optional(v, 500, what);
  if (!s) return '';
  try {
    if (protocols.includes(new URL(s).protocol)) return s;
  } catch { /* said below */ }
  return bad(`${what} must be a full address starting with https://`);
};

const SECTIONS: { [K in keyof MerchantSettings]: (r: Raw) => MerchantSettings[K] } = {
  business: r => ({
    contact_email: email(r.contact_email, 'Contact email'), support_email: email(r.support_email, 'Support email'),
    website: link(r.website, 'Website', ['https:', 'http:']), postal_address: optional(r.postal_address, 200, 'Address'),
  }),
  branding: r => ({
    // Secure only: customers' browsers and mail apps block anything else.
    logo_url: link(r.logo_url, 'Logo URL', ['https:']),
    brand_color: /^#[0-9a-f]{6}$/i.test(String(r.brand_color)) ? String(r.brand_color).toLowerCase() : bad('Choose a color like #2563eb'),
  }),
  receipts: r => ({
    auto_send: r.auto_send === true, include_tx_link: r.include_tx_link === true,
    from_name: optional(r.from_name, 78, 'From name'), reply_to: email(r.reply_to, 'Reply-to address'),
    bcc_email: email(r.bcc_email, 'BCC address') || null,
    subject_template: optional(r.subject_template, 200, 'Subject line') || DEFAULT_SUBJECT,
    footer_message: optional(r.footer_message, 500, 'Footer message'),
  }),
  emails: r => ({ invoices: r.invoices === true, reminders: r.reminders === true, refunds: r.refunds === true }),
  currencies: r => normalise({
    enabled: Array.isArray(r.enabled) ? r.enabled : [], networks: Array.isArray(r.networks) ? r.networks : [],
    defaultCurrency: r.defaultCurrency as never,
  }),
};

/** Rebuilds the sections sent, or says what is wrong with one. */
export function readSettings(v: unknown): Partial<MerchantSettings> | string {
  if (!v || typeof v !== 'object') return 'Invalid settings';
  try {
    const out: Raw = {};
    for (const [key, read] of Object.entries(SECTIONS)) {
      const section = (v as Raw)[key];
      if (section && typeof section === 'object') out[key] = read(section as Raw);
    }
    return Object.keys(out).length ? out : 'Nothing to save';
  } catch (error) {
    if (error instanceof Bad) return error.message;
    throw error;
  }
}
