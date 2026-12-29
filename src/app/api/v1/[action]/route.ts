import { NextResponse } from 'next/server';
import { formatAmount } from '@/lib/currencies';
import { payableChains } from '@/lib/settlement';
import { agentFor, logActivity, overLimit, type Agent } from '@/lib/server/agents';
import { throttled, type Account } from '@/lib/server/auth';
import { hasDatabase, query } from '@/lib/server/db';
import { isEmail, noDatabase, problem, readJson } from '@/lib/server/http';
import { createInvoice, createLink, listInvoices, listPayments } from '@/lib/server/records';
import { createTransfer } from '@/lib/server/transfers';
import { isAmount, isChain, isCurrency, readItems, text } from '@/lib/server/validate';
import type { Currency } from '@/types';

/** The API an AI agent uses with its own key. Amounts are whole minor units: 250 is $2.50. */
interface Done { id: string; summary: string; amount?: number; currency?: Currency; url?: string }
type Action = (agent: Agent, account: Account, body: Record<string, unknown>) => Promise<Done | string>;

const NO_WALLET = 'The merchant has not chosen a settlement wallet for that currency yet (Dashboard, Wallets)';

const WRITES: Record<string, { permission: string; run: Action }> = {
  invoices: {
    permission: 'create_invoice',
    run: async (agent, account, b) => {
      if (!isEmail(b.customer_email)) return 'customer_email must be an email address';
      if (!isCurrency(b.currency)) return 'Unknown currency';
      const items = readItems(b.items);
      const amount = items?.reduce((sum, i) => sum + i.amount, 0);
      if (!items || !isAmount(amount)) return 'items needs a description, unit_price and quantity for each line';
      if (!account.payout || !payableChains(b.currency, account.payout).length) return NO_WALLET;
      const days = Number(b.due_in_days ?? 14);
      if (!Number.isInteger(days) || days < 0 || days > 365) return 'due_in_days must be 0 to 365';
      const id = await createInvoice(account.id, {
        customerEmail: b.customer_email, amount, currency: b.currency, status: 'sent', items, payout: account.payout,
        dueDate: new Date(Date.now() + days * 86_400_000), memo: text(b.memo, 1000), source: agent.id,
      });
      return { id, url: `/i/${id}`, amount, currency: b.currency, summary: `Invoiced ${b.customer_email} for ${formatAmount(amount, b.currency, { withCode: true })}` };
    },
  },
  payment_links: {
    permission: 'collect_payment',
    run: async (_agent, account, b) => {
      const name = text(b.name, 120);
      if (!name) return 'name is required';
      if (!isCurrency(b.currency)) return 'Unknown currency';
      if (!isAmount(b.amount)) return 'amount must be a whole number of minor units above zero';
      const chains = account.payout ? payableChains(b.currency, account.payout) : [];
      if (!chains.length) return NO_WALLET;
      const id = await createLink(account.id, { name, amount: b.amount, currency: b.currency, chains, payout: account.payout! });
      return { id, url: `/l/${id}`, amount: b.amount, currency: b.currency, summary: `Created the payment link “${name}”` };
    },
  },
  transfers: {
    permission: 'send_payment',
    run: async (agent, account, b) => {
      if (!isAmount(b.amount) || !isCurrency(b.currency) || !isChain(b.network)) return 'amount, currency and network are required';
      const refused = await overLimit(account.id, agent, b.amount, b.currency);
      if (refused) return refused;
      const t = await createTransfer(account.id, {
        kind: 'send', amount: b.amount, currency: b.currency, chain: b.network, to: b.to,
        label: text(b.label, 120), memo: text(b.memo, 300), agentId: agent.id,
      });
      if (typeof t === 'string') return t;
      return { id: t.id, amount: t.amount, currency: t.currency, summary: `Asked to send ${formatAmount(t.amount, t.currency, { withCode: true })} to ${t.recipient_label ?? t.recipient_address}` };
    },
  },
  refunds: {
    permission: 'issue_refund',
    run: async (agent, account, b) => {
      if (!isAmount(b.amount)) return 'amount must be a whole number of minor units above zero';
      const [payment] = await query<{ currency: Currency }>(
        'select currency from payments where id = $1 and user_id = $2', [text(b.payment_id, 60), account.id]);
      if (!payment) return 'payment_id was not found';
      const refused = await overLimit(account.id, agent, b.amount, payment.currency);
      if (refused) return refused;
      const t = await createTransfer(account.id, {
        kind: 'refund', amount: b.amount, paymentId: text(b.payment_id, 60), memo: text(b.reason, 300),
        method: b.method === 'claimable' ? 'claimable' : 'direct', agentId: agent.id,
      });
      if (typeof t === 'string') return t;
      return { id: t.id, amount: t.amount, currency: t.currency, summary: `Asked to refund ${formatAmount(t.amount, t.currency, { withCode: true })}` };
    },
  },
};

type Context = { params: Promise<{ action: string }> };

async function open(request: Request) {
  if (!hasDatabase()) return noDatabase();
  const found = await agentFor(request);
  if (!found) return problem(401, 'Missing or unknown agent key');
  if (found.agent.paused) return problem(403, 'This agent is paused');
  if (await throttled(`agent:${found.agent.id}`, 300, 10)) return problem(429, 'Too many requests');
  return found;
}

export async function GET(request: Request, { params }: Context) {
  const found = await open(request);
  if (found instanceof Response) return found;
  const { agent, account } = found;
  const { action } = await params;
  if (action === 'me') return NextResponse.json({ id: agent.id, name: agent.name, permissions: agent.permissions, business: account.businessName });
  if (action !== 'payments' && action !== 'invoices') return problem(404, 'Not found');
  if (!agent.permissions.includes('monitor_activity')) return problem(403, 'This agent may not read activity');
  return NextResponse.json({ data: action === 'payments' ? await listPayments(account.id) : await listInvoices(account.id) });
}

export async function POST(request: Request, { params }: Context) {
  const found = await open(request);
  if (found instanceof Response) return found;
  const { agent, account } = found;
  const { action } = await params;
  const write = Object.hasOwn(WRITES, action) ? WRITES[action] : null;
  if (!write) return problem(404, 'Not found');
  if (!agent.permissions.includes(write.permission)) {
    await logActivity(account.id, agent.id, { action, ok: false, summary: `Refused: not allowed to use ${action}` });
    return problem(403, `This agent does not have the ${write.permission} permission`);
  }
  const body = await readJson(request);
  if (!body) return problem(400, 'Send JSON');
  const result = await write.run(agent, account, body);
  if (typeof result === 'string') {
    await logActivity(account.id, agent.id, { action, ok: false, summary: `Refused: ${result}` });
    return problem(400, result);
  }
  const { summary, url, ...rest } = result;
  await logActivity(account.id, agent.id, { action, ok: true, summary, amount: rest.amount, currency: rest.currency, ref: rest.id });
  return NextResponse.json({
    ...rest, ...(url && { url: new URL(url, request.url).href }),
    ...((action === 'transfers' || action === 'refunds') && { status: 'waiting_for_approval' }),
  }, { status: 201 });
}
