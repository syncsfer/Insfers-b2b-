import { NextResponse } from 'next/server';
import { deleteRecord, isKind, needFor, updateRecord } from '@/lib/server/collections';
import { problem, readJson, withAccount } from '@/lib/server/http';

type Context = { params: Promise<{ kind: string; id: string }> };

export async function PATCH(request: Request, { params }: Context) {
  const { kind, id } = await params;
  return withAccount(needFor(kind), async account => {
    const body = await readJson(request);
    if (!isKind(kind)) return problem(404, 'Not found');
    if (!body) return problem(400, 'Invalid request');
    const result = await updateRecord(account.id, kind, id, body);
    if (!result) return problem(404, 'Not found');
    return typeof result === 'string' ? problem(400, result) : NextResponse.json(result);
  });
}

export async function DELETE(_: Request, { params }: Context) {
  const { kind, id } = await params;
  return withAccount(needFor(kind), async account =>
    isKind(kind) && await deleteRecord(account.id, kind, id)
      ? NextResponse.json({ ok: true }) : problem(404, 'Not found'));
}
