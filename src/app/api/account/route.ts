import { NextResponse } from 'next/server';
import { query } from '@/lib/server/db';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { text } from '@/lib/server/validate';

/** The name payers see at checkout. */
export const PATCH = (request: Request) => withAccount(async account => {
  const businessName = text((await readJson(request))?.businessName, 80);
  if (!businessName) return problem(400, 'Enter a business name');
  await query('update users set business_name = $2 where id = $1', [account.id, businessName]);
  return NextResponse.json({ businessName });
});
