import { NextResponse } from 'next/server';
import { getMerchant, throttled } from '@/lib/server/auth';
import { hasDatabase } from '@/lib/server/db';
import { clientIp, isEmail, noDatabase, problem, readJson } from '@/lib/server/http';
import { sendingProblem } from '@/lib/server/mail';
import { emailReceipt } from '@/lib/server/notify';
import { setReceiptEmail } from '@/lib/server/records';
import { isChain, readHash, text } from '@/lib/server/validate';

/** A payer asking for their receipt by email, right after paying. One per payment. */
export async function POST(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const body = await readJson(request);
  const chain = body?.chain;
  const hash = isChain(chain) ? readHash(body?.hash, chain) : null;
  if (!isEmail(body?.email)) return problem(400, 'Enter a valid email address');
  if (!isChain(chain) || !hash) return problem(400, 'Invalid transaction');
  if (await throttled(`receipt:${clientIp(request)}`, 20, 60)) return problem(429, 'Too many requests');
  const row = await setReceiptEmail(text(body.entityId, 60) ?? '', chain, hash, body.email);
  // The payment has not reached us yet. The browser tries again.
  if (!row) return problem(404, 'We have not seen that payment yet');
  const merchant = await getMerchant(row.user_id);
  if (!merchant || sendingProblem(merchant) || !merchant.settings.receipts.auto_send) return problem(422, 'This merchant does not email receipts');
  if (row.status !== 'succeeded') return problem(404, 'We are still confirming that payment');
  const sent = await emailReceipt(merchant, row.id, null, true);
  return sent.status === 'failed' ? problem(422, 'The receipt could not be sent') : NextResponse.json({ ok: true });
}
