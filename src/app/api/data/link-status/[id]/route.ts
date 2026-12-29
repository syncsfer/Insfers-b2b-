import { NextResponse } from 'next/server';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { setLinkActive } from '@/lib/server/records';

/** Turns a payment link on or off. */
export const PATCH = (request: Request, { params }: { params: Promise<{ id: string }> }) => withAccount('sell', async account => {
  const active = (await readJson(request))?.active;
  if (typeof active !== 'boolean') return problem(400, 'Invalid request');
  return await setLinkActive(account.id, (await params).id, active) ? NextResponse.json({ active }) : problem(404, 'Not found');
});
