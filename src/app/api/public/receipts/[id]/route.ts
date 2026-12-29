import { NextResponse } from 'next/server';
import { hasDatabase } from '@/lib/server/db';
import { noDatabase, problem } from '@/lib/server/http';
import { publicReceipt } from '@/lib/server/records';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasDatabase()) return noDatabase();
  const receipt = await publicReceipt((await params).id);
  return receipt ? NextResponse.json(receipt) : problem(404, 'Not found');
}
