import { NextResponse } from 'next/server';
import { hasDatabase } from '@/lib/server/db';
import { noDatabase, problem } from '@/lib/server/http';
import { publicItem } from '@/lib/server/records';

/** What a payer needs to see to pay a link or invoice. No sign-in. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasDatabase()) return noDatabase();
  const { id } = await params;
  const item = /^(pl|inv)_[A-Za-z0-9]{1,40}$/.test(id) ? await publicItem(id) : null;
  return item ? NextResponse.json(item) : problem(404, 'Not found');
}
