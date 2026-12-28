import 'server-only';
import { NextResponse } from 'next/server';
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

/** Runs a handler for the signed-in merchant, or refuses. */
export async function withAccount(handler: (account: Account) => Promise<Response>): Promise<Response> {
  if (!hasDatabase()) return noDatabase();
  const account = await currentAccount();
  return account ? handler(account) : problem(401, 'Sign in to continue');
}
