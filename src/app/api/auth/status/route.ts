import { NextResponse } from 'next/server';
import { hasDatabase } from '@/lib/server/db';

export const dynamic = 'force-dynamic';

/** Whether accounts are real on this deployment. */
export async function GET() {
  return NextResponse.json({ database: hasDatabase() });
}
