import { NextResponse } from 'next/server';
import { issueKey } from '@/lib/server/agents';
import { problem, readJson, withAccount } from '@/lib/server/http';

/** Makes a new key for an agent, ending the old one. */
export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) => withAccount('agents', async account => {
  if (!await readJson(request)) return problem(400, 'Invalid request');
  const key = await issueKey(account.id, (await params).id);
  return key ? NextResponse.json({ key }, { status: 201 }) : problem(404, 'Not found');
});
