import { NextResponse } from 'next/server';
import { query } from '@/lib/server/db';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { readPayout, text } from '@/lib/server/validate';

/** The name payers see at checkout, or the wallets new links pay into. */
export const PATCH = (request: Request) => withAccount(async account => {
  const body = await readJson(request);
  if (body?.payout) {
    const payout = readPayout(body.payout);
    await query('update users set payout = $2 where id = $1', [account.id, JSON.stringify(payout)]);
    return NextResponse.json({ payout });
  }
  const businessName = text(body?.businessName, 80);
  if (!businessName) return problem(400, 'Enter a business name');
  await query('update users set business_name = $2 where id = $1', [account.id, businessName]);
  return NextResponse.json({ businessName });
});
