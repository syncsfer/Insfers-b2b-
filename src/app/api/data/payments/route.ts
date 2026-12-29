import { after, NextResponse } from 'next/server';
import { withAccount } from '@/lib/server/http';
import { listPayments, recheckSubmitted } from '@/lib/server/records';

export const GET = () => withAccount('read', async account => {
  // Runs once the reply is sent, so a slow network never holds up the page.
  after(() => recheckSubmitted(account.id).catch(e => console.error('[recheck]', e)));
  return NextResponse.json({ data: await listPayments(account.id) });
});
