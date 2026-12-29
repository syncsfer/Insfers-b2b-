import { NextResponse } from 'next/server';
import { createRecord, isKind, listRecords, needFor } from '@/lib/server/collections';
import { problem, readJson, withAccount } from '@/lib/server/http';

type Context = { params: Promise<{ kind: string }> };

export const GET = (_: Request, { params }: Context) => withAccount('read', async account => {
  const { kind } = await params;
  return isKind(kind) ? NextResponse.json({ data: await listRecords(account.id, kind) }) : problem(404, 'Not found');
});

export async function POST(request: Request, { params }: Context) {
  const { kind } = await params;
  return withAccount(needFor(kind), async account => {
    if (!isKind(kind)) return problem(404, 'Not found');
    const body = await readJson(request);
    if (!body) return problem(400, 'Invalid request');
    const result = await createRecord(account.id, kind, body);
    return typeof result === 'string' ? problem(400, result) : NextResponse.json(result, { status: 201 });
  });
}
