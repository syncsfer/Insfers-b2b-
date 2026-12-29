import { NextResponse } from 'next/server';
import { progress, quote } from '@/lib/server/cctp';
import { getRecord, updateRecord } from '@/lib/server/collections';
import { problem, withAccount } from '@/lib/server/http';
import { isChain } from '@/lib/server/validate';
import type { EvmChain } from '@/lib/settlement';

/** Circle's fee for a route (?from&to&units), or how far a transfer has got (?id). */
export const GET = (request: Request) => withAccount('read', async account => {
  const q = new URL(request.url).searchParams;
  const id = q.get('id');
  try {
    if (id) {
      const bridge = await getRecord(account.id, 'bridges', id) as { from: EvmChain; burn_hash: string } | null;
      if (!bridge) return problem(404, 'Not found');
      const status = await progress(bridge.from, bridge.burn_hash);
      if (status.state === 'complete') await updateRecord(account.id, 'bridges', id, { mint_hash: status.hash });
      return NextResponse.json(status);
    }
    const [from, to, units] = [q.get('from'), q.get('to'), Number(q.get('units'))];
    if (!isChain(from) || !isChain(to) || from === 'solana' || to === 'solana' || from === to || !(units > 0)) {
      return problem(400, 'Choose two different networks and an amount');
    }
    return NextResponse.json(await quote(from, to, units));
  } catch (error) {
    console.warn('[bridge]', error instanceof Error ? error.message : error);
    return problem(502, 'Circle’s bridge service did not answer. Try again shortly.');
  }
});
