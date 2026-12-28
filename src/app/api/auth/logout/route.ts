import { NextResponse } from 'next/server';
import { endSession } from '@/lib/server/auth';
import { hasDatabase } from '@/lib/server/db';

export async function POST() {
  if (hasDatabase()) await endSession();
  return NextResponse.json({ ok: true });
}
