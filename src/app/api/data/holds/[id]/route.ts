import { NextResponse } from 'next/server';
import { cancelHold } from '@/lib/server/holds';
import { problem, withAccount } from '@/lib/server/http';

export const DELETE = (_: Request, { params }: { params: Promise<{ id: string }> }) => withAccount('money', async account =>
  await cancelHold(account.id, (await params).id)
    ? NextResponse.json({ ok: true }) : problem(409, 'The customer has already paid into this hold'));
