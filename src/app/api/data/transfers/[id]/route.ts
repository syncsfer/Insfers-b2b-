import { NextResponse } from 'next/server';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { cancelTransfer, reportTransfer } from '@/lib/server/transfers';
import { isChain, readHash } from '@/lib/server/validate';

type Context = { params: Promise<{ id: string }> };

/** The merchant's browser reporting the transaction they signed. Checked on-chain. */
export const POST = (request: Request, { params }: Context) => withAccount('money', async account => {
  const { id } = await params;
  const body = await readJson(request);
  const hash = isChain(body?.chain) ? readHash(body.hash, body.chain) : null;
  if (!hash) return problem(400, 'Invalid transaction');
  const status = await reportTransfer(account.id, id, hash);
  if (status === 'not_found') return problem(404, 'Not found');
  if (status === 'invalid') return problem(422, 'That transaction did not make this transfer');
  return NextResponse.json({ status }, { status: status === 'confirming' ? 202 : 200 });
});

export const DELETE = (_: Request, { params }: Context) => withAccount('money', async account =>
  await cancelTransfer(account.id, (await params).id)
    ? NextResponse.json({ ok: true })
    : problem(409, 'It has already been sent or canceled'));
