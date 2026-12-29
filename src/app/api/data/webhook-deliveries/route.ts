import { NextResponse } from 'next/server';
import { listDeliveries, runDeliveries } from '@/lib/server/events';
import { later, withAccount } from '@/lib/server/http';

export const GET = () => withAccount('developer', async account => {
  later('deliveries', () => runDeliveries(account.id));
  return NextResponse.json({ data: await listDeliveries(account.id) });
});
