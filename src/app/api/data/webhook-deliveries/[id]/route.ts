import { NextResponse } from 'next/server';
import { redeliver } from '@/lib/server/events';
import { problem, readJson, withAccount } from '@/lib/server/http';

/** Sends the same event again. */
export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) => withAccount('developer', async account => {
  if (!await readJson(request)) return problem(400, 'Invalid request');
  return await redeliver(account.id, (await params).id) ? NextResponse.json({ ok: true }) : problem(404, 'Not found');
});
