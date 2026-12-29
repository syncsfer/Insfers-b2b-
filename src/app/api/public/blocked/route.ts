import { NextResponse } from 'next/server';
import { hasDatabase } from '@/lib/server/db';
import { noDatabase } from '@/lib/server/http';
import { isBlocked } from '@/lib/server/records';

/** Whether a merchant has turned this wallet away, asked by checkout. */
export async function GET(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const { searchParams } = new URL(request.url);
  return NextResponse.json({ blocked: await isBlocked(searchParams.get('item') ?? '', searchParams.get('wallet') ?? '') });
}
