import { NextResponse } from 'next/server';
import { deleteKey } from '@/lib/server/api-keys';
import { problem, withAccount } from '@/lib/server/http';

export const DELETE = (_: Request, { params }: { params: Promise<{ id: string }> }) => withAccount('developer', async account =>
  await deleteKey(account.id, (await params).id) ? NextResponse.json({ ok: true }) : problem(404, 'Not found'));
