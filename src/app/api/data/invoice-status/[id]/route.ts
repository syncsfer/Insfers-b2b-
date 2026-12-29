import { NextResponse } from 'next/server';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { setInvoiceStatus } from '@/lib/server/records';

/** Issues a draft, or voids an unpaid invoice. */
export const PATCH = (request: Request, { params }: { params: Promise<{ id: string }> }) => withAccount('sell', async account => {
  const status = (await readJson(request))?.status;
  if (status !== 'sent' && status !== 'void') return problem(400, 'Unknown status');
  return await setInvoiceStatus(account.id, (await params).id, status)
    ? NextResponse.json({ status }) : problem(409, 'That no longer applies to this invoice');
});
