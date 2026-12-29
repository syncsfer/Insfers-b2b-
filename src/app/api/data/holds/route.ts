import { NextResponse } from 'next/server';
import { canHold } from '@/lib/holds-contract';
import { createHold, listHolds } from '@/lib/server/holds';
import { isEmail, problem, readJson, withAccount } from '@/lib/server/http';
import { isAmount, isChain, isCurrency, payoutFrom, readAddress, text } from '@/lib/server/validate';
import { IS_TESTNET } from '@/lib/settlement';

export const GET = () => withAccount('read', async a => NextResponse.json({ data: await listHolds(a.id) }));

export const POST = (request: Request) => withAccount('money', async account => {
  const b = await readJson(request);
  // The escrow contract has not been audited, so it never touches real funds.
  if (!IS_TESTNET) return problem(400, 'Holds are only available on test networks');
  if (!b || !isAmount(b.amount)) return problem(400, 'Enter an amount above zero');
  if (!isChain(b.chain) || b.chain === 'solana' || !isCurrency(b.currency) || !canHold(b.currency, b.chain)) {
    return problem(400, 'That currency cannot be held on that network');
  }
  const merchantAddress = readAddress(b.merchantAddress, b.chain);
  if (!merchantAddress) return problem(400, 'Enter the wallet that will capture this hold');
  const allowed = payoutFrom(account, { evm: merchantAddress });
  if (typeof allowed === 'string') return problem(403, allowed);
  const duration = Number(b.duration);
  if (!Number.isInteger(duration) || duration < 3_600 || duration > 30 * 86_400) return problem(400, 'Choose 1 hour to 30 days');
  const id = await createHold(account.id, {
    chain: b.chain, currency: b.currency, amount: b.amount, merchantAddress, duration,
    email: isEmail(b.email) ? b.email : null, memo: text(b.memo, 300),
  });
  return NextResponse.json({ id }, { status: 201 });
});
