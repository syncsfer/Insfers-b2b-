import 'server-only';
import { headers } from 'next/headers';
import { after, NextResponse } from 'next/server';
import { can, type Permission } from '@/lib/roles';
import { currentAccount, type Account } from './auth';
import { hasDatabase } from './db';

export const problem = (status: number, error: string) => NextResponse.json({ error }, { status });

/** Tells the browser to carry on with its own sample data. */
export const noDatabase = () => NextResponse.json({ error: 'No database is connected', database: false }, { status: 404 });

/** JSON only: a cross-site form cannot send this content type. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return null;
  try {
    const body = await request.json();
    return body && typeof body === 'object' && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export const clientIp = (request: Request) =>
  request.headers.get('x-forwarded-for')?.split(',')[0].trim() || 'unknown';

export const isEmail = (v: unknown): v is string =>
  typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

/** Runs a handler for someone signed in whose role allows it, or refuses. */
export async function withAccount(need: Permission, handler: (account: Account) => Promise<Response>): Promise<Response> {
  if (!hasDatabase()) return noDatabase();
  const account = await currentAccount();
  if (!account) return problem(401, 'Sign in to continue');
  return can(account.role, need) ? handler(account)
    : problem(403, `Your role (${account.role}) cannot do that. Ask the owner or an admin`);
}

/** The site's own address, for links in emails, webhooks and API replies. */
export async function siteUrl(): Promise<string> {
  const { SITE_URL, VERCEL_PROJECT_PRODUCTION_URL } = process.env;
  if (SITE_URL) return SITE_URL.replace(/\/$/, '');
  if (VERCEL_PROJECT_PRODUCTION_URL) return `https://${VERCEL_PROJECT_PRODUCTION_URL}`;
  const h = await headers();
  return `${h.get('x-forwarded-proto')?.split(',')[0] ?? 'http'}://${h.get('host')}`;
}

/** Carries on with something after the reply is sent, so it never slows one down. */
export const later = (what: string, work: () => Promise<unknown>) =>
  after(() => work().catch(error => console.error(`[${what}]`, error)));
