import { NextResponse } from 'next/server';
import { hasDatabase } from '@/lib/server/db';
import { publicHold } from '@/lib/server/holds';
import { noDatabase, problem } from '@/lib/server/http';

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!hasDatabase()) return noDatabase();
  const hold = await publicHold((await params).id);
  return hold ? NextResponse.json(hold) : problem(404, 'Not found');
}
