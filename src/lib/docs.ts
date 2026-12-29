import { STABLECOINS } from '@/lib/currencies';
import { tokenAddressFor } from '@/lib/settlement';
import { RETRY_MINUTES, WEBHOOK_EVENTS } from '@/lib/webhook-events';

/** The developer guides. Endpoints and objects come from `api-reference.ts`. */
export interface DocSection {
  heading?: string;
  /** Text between `backticks` is shown as code. */
  body?: string[];
  steps?: string[];
  bullets?: string[];
  table?: { headers: string[]; rows: string[][] };
  code?: { label: string; source: string }[];
  /** Ids from API_ENDPOINTS, shown in full. */
  endpoints?: string[];
  /** Id from API_OBJECTS, shown with its fields and an example. */
  object?: string;
  note?: { tone: 'info' | 'warn'; text: string };
}

export interface DocPage {
  slug: string;
  title: string;
  group: 'Start here' | 'Take payments' | 'Send money' | 'Reference';
  summary: string;
  /** Where the same thing is done by hand. */
  dashboard?: string;
  sections: DocSection[];
  next?: string[];
}

const wait = (minutes: number) => (minutes < 60 ? `${minutes} minute${minutes === 1 ? '' : 's'}` : `${minutes / 60} hour${minutes === 60 ? '' : 's'}`);

export const DOC_GROUPS: DocPage['group'][] = ['Start here', 'Take payments', 'Send money', 'Reference'];

export const DOCS: DocPage[] = [
  {
    slug: 'quickstart', title: 'Quickstart', group: 'Start here', dashboard: '/dashboard/developer?tab=keys',
    summary: 'Take a test payment and hear about it on your own server, in about ten minutes.',
    sections: [
      {
        heading: 'Before you start',
        steps: [
          'Create an account, then choose a settlement wallet on the Wallets page. Payments go straight to it.',
          'Open Developer, API keys, and create a key with full access. Copy it: it is shown once.',
          'Install a browser wallet such as MetaMask to play the customer, and get test USDC from faucet.circle.com.',
        ],
        note: { tone: 'info', text: 'Everything here runs on test networks. The money has no real value.' },
      },
      {
        heading: '1. Check your key', body: ['This answers with your business name if the key works.'],
        code: [{ label: 'Terminal', source: 'export CHAIN_PAYMENTS_KEY=cp_test_...\n\ncurl {{base}}/api/v1/me \\\n  -H "Authorization: Bearer $CHAIN_PAYMENTS_KEY"' }],
      },
      { heading: '2. Create a payment link', body: ['Amounts are whole numbers of minor units, so `250` is $2.50.'], endpoints: ['create-payment_links'] },
      {
        heading: '3. Pay it',
        body: ['Open the `url` from the answer, connect your wallet and pay. When the network confirms it, the payment appears in your dashboard and at `GET /payments`.'],
      },
      {
        heading: '4. Hear about it',
        body: [
          'Do not wait for the customer’s browser to tell you they paid: they can close it. Add your server’s address under Developer, Webhooks, and choose `payment.succeeded`. The webhooks guide shows how to check that a message really came from us.',
        ],
      },
    ],
    next: ['webhooks', 'accept-payments', 'authentication'],
  },
  {
    slug: 'authentication', title: 'Authentication', group: 'Start here', dashboard: '/dashboard/developer?tab=keys',
    summary: 'Every request carries a secret key.',
    sections: [
      {
        heading: 'Send your key',
        body: ['Put the key in the `Authorization` header of every request. There is no other way to sign in to the API.'],
        code: [{ label: 'Header', source: 'Authorization: Bearer cp_test_...' }],
      },
      {
        heading: 'Kinds of key',
        table: { headers: ['Key', 'What it can do', 'Where to make it'], rows: [
          ['Full access', 'Read everything and create anything', 'Developer, API keys'],
          ['Read only', 'Read everything', 'Developer, API keys'],
          ['Agent', 'Only what you allowed that agent, within its limits', 'Agents'],
        ] },
        note: { tone: 'info', text: 'No key can move money. Transfers, refunds and payouts made with one wait for you to sign them with your wallet.' },
      },
      {
        heading: 'Keep it secret',
        bullets: [
          'Use keys only on your server. Never put one in a web page, an app or a repository.',
          'A key is shown once. We keep only a fingerprint of it, so we cannot show it again.',
          'If a key leaks, delete it in the dashboard. It stops working at once.',
        ],
      },
      { heading: 'Check a key', endpoints: ['me'] },
    ],
    next: ['errors', 'testing'],
  },
  {
    slug: 'testing', title: 'Testing', group: 'Start here', dashboard: '/dashboard/developer?tab=sandbox',
    summary: 'Real transactions on public test networks, with money that has no value.',
    sections: [
      {
        heading: 'How test mode works',
        body: ['Nothing is simulated. Payments are real transactions, confirmed on each network’s public test version. Main networks are not switched on yet, so every key starts with `cp_test_`.'],
        table: { headers: ['Network', 'Test version'], rows: [
          ['base', 'Base Sepolia'], ['ethereum', 'Ethereum Sepolia'], ['polygon', 'Polygon Amoy'], ['arbitrum', 'Arbitrum Sepolia'],
          ['optimism', 'OP Sepolia'], ['solana', 'Solana Devnet'],
        ] },
      },
      {
        heading: 'Get test money',
        body: ['A paying wallet needs two things on the network it uses: the stablecoin, and a little of the network’s own coin for fees.'],
        bullets: ['Test USDC and EURC: faucet.circle.com', 'Network coins: the checkout page links to a faucet for the network you picked'],
      },
      {
        heading: 'Try requests without code',
        body: ['Developer, Sandbox sends real requests with your key and shows the answers. What it creates appears in your dashboard.'],
      },
      {
        heading: 'Things worth trying',
        bullets: [
          'Pay from a wallet without enough USDC. Checkout says so before anything is sent.',
          'Reject the transaction in your wallet, then try again.',
          'Close the page straight after paying. The payment still arrives.',
          'Send the same request twice with one `Idempotency-Key`. Only one thing is created.',
          'Make your webhook answer 500. We try again.',
        ],
      },
    ],
    next: ['quickstart', 'webhooks'],
  },
  {
    slug: 'accept-payments', title: 'Payment links and checkout', group: 'Take payments', dashboard: '/dashboard/payment-links',
    summary: 'Send a customer to a page that handles the wallet, the network and the receipt.',
    sections: [
      {
        heading: 'How it works',
        steps: [
          'Your server creates a payment link and sends the customer to its `url`.',
          'The customer chooses a network, connects a wallet and signs once. The money goes from their wallet to yours.',
          'We find the transfer on the network, check the amount, currency and wallets, and record the payment.',
          'You get a `payment.succeeded` webhook, and the customer gets a receipt if we have their email.',
        ],
      },
      { heading: 'Create a link', endpoints: ['create-payment_links'] },
      {
        heading: 'Match a payment to an order',
        body: ['Make one link per order and store its id with the order. A payment’s `source` is the id of the link or invoice it paid.'],
        code: [{ label: 'Node.js', source: `// When the customer checks out
const link = await createPaymentLink({ name: \`Order \${order.id}\`, amount: order.total, currency: 'USDC' });
await db.orders.update(order.id, { paymentLink: link.id });
redirect(link.url);

// In your webhook, for payment.succeeded
const order = await db.orders.findByPaymentLink(event.data.source);
if (order && !order.paid && event.data.amount >= order.total && event.data.currency === 'USDC') {
  await markPaid(order);
}` }],
        note: { tone: 'warn', text: 'A link can be paid more than once. Turn it off with `deactivate` after the first payment, or use an invoice, which can only be paid once.' },
      },
      { heading: 'Turn a link off', endpoints: ['deactivate-payment_links', 'activate-payment_links'] },
      { heading: 'Read payments', endpoints: ['list-payments', 'get-payments'] },
      { heading: 'The payment link object', object: 'payment_link' },
      { heading: 'The payment object', object: 'payment' },
    ],
    next: ['invoices', 'webhooks', 'currencies'],
  },
  {
    slug: 'invoices', title: 'Invoices', group: 'Take payments', dashboard: '/dashboard/invoices',
    summary: 'Bill one customer for a list of items.',
    sections: [
      {
        body: ['An invoice has its own page where the customer pays it. It can be paid once. When you issue one, we email it to the customer if email is set up and Invoices is on in Settings, Emails.'],
      },
      { heading: 'Create an invoice', endpoints: ['create-invoices'] },
      {
        heading: 'What the statuses mean',
        table: { headers: ['Status', 'Meaning'], rows: [
          ['draft', 'Not issued. The customer cannot pay it.'], ['sent', 'Issued and waiting to be paid.'],
          ['overdue', 'Past its due date. It can still be paid.'], ['paid', 'Paid in full.'], ['void', 'Canceled. It cannot be paid.'],
        ] },
      },
      { heading: 'Issue or cancel one', endpoints: ['send-invoices', 'void-invoices'] },
      { heading: 'The invoice object', object: 'invoice' },
    ],
    next: ['subscriptions', 'emails', 'webhooks'],
  },
  {
    slug: 'subscriptions', title: 'Subscriptions', group: 'Take payments', dashboard: '/dashboard/subscriptions',
    summary: 'Bill a customer every week, month or year.',
    sections: [
      {
        heading: 'How billing works',
        body: ['A subscription issues an invoice at the start of each period, due 7 days later. The customer opens it and pays from their wallet.'],
        note: { tone: 'warn', text: 'We never take money automatically. Each invoice needs the customer to pay it, unlike a card on file.' },
      },
      { heading: 'Create a plan', endpoints: ['create-plans'] },
      { heading: 'Subscribe a customer', body: ['Send them the `url` in the answer. It always shows what they owe.'], endpoints: ['create-subscriptions'] },
      {
        heading: 'What the statuses mean',
        table: { headers: ['Status', 'Meaning'], rows: [
          ['trialing', 'In the free trial. Nothing billed yet.'], ['active', 'Up to date.'], ['past_due', 'An invoice is overdue.'],
          ['paused', 'Not being billed for now.'], ['canceled', 'Ended.'],
        ] },
      },
      { heading: 'Pause, resume or cancel', endpoints: ['pause-subscriptions', 'resume-subscriptions', 'cancel-subscriptions'] },
      { heading: 'The plan object', object: 'plan' },
      { heading: 'The subscription object', object: 'subscription' },
    ],
    next: ['invoices', 'webhooks'],
  },
  {
    slug: 'holds', title: 'Holds', group: 'Take payments', dashboard: '/dashboard/holds',
    summary: 'Have a customer set money aside now, and take what is due later.',
    sections: [
      {
        heading: 'How it works',
        steps: [
          'You create a hold and send the customer to its `url`.',
          'They deposit the money in a contract. Neither of you can spend it while the hold runs.',
          'You capture some or all of it from the dashboard. The rest goes back to the customer.',
          'If you do nothing before `expires_at`, the customer can take everything back.',
        ],
        note: { tone: 'warn', text: 'The holds contract has not been audited, so holds work on test networks only. They do not work on Solana.' },
      },
      { heading: 'Create a hold', endpoints: ['create-holds'] },
      { heading: 'Capture and release', body: ['Capturing and releasing need your wallet’s signature, so they are done in the dashboard, not with a key. You hear about both by webhook.'] },
      { heading: 'Cancel an unused hold', endpoints: ['cancel-holds'] },
      { heading: 'The hold object', object: 'hold' },
    ],
    next: ['webhooks', 'refunds'],
  },
  {
    slug: 'refunds', title: 'Refunds', group: 'Send money', dashboard: '/dashboard/refunds',
    summary: 'Send all or part of a payment back.',
    sections: [
      {
        heading: 'Two ways to refund',
        table: { headers: ['Method', 'Where the money goes', 'Use it when'], rows: [
          ['direct', 'The wallet that paid', 'The customer paid from their own wallet'],
          ['claimable', 'A wallet the customer chooses on a claim page', 'They paid from an exchange, or cannot use that wallet'],
        ] },
        note: { tone: 'warn', text: 'Many exchanges cannot credit money sent back to the address it came from. When unsure, use `claimable`.' },
      },
      { heading: 'Create a refund', endpoints: ['create-refunds'] },
      {
        heading: 'What happens next',
        steps: [
          'For a claimable refund, send the customer the `claim_url`. It works for 7 days. The first person to open it chooses the wallet, so send it only to them.',
          'You get `refund.claimed`. Check the wallet with the customer if the amount matters.',
          'Sign the refund in the dashboard. The money leaves your settlement wallet.',
          'You get `refund.completed` when the network confirms it.',
        ],
      },
      { heading: 'Cancel a refund', endpoints: ['cancel-refunds'] },
      { heading: 'The refund object', object: 'refund' },
    ],
    next: ['transfers', 'webhooks'],
  },
  {
    slug: 'transfers', title: 'Transfers and payouts', group: 'Send money', dashboard: '/dashboard/send',
    summary: 'Prepare money to go out from your server, and sign it from your wallet.',
    sections: [
      {
        heading: 'Prepared here, signed by you',
        body: ['Your money is in your own wallet, and we hold no key to it. A request to the API prepares a transfer. It waits as `waiting_for_approval` until you sign it in the dashboard.'],
      },
      { heading: 'Create a transfer', endpoints: ['create-transfers'], note: { tone: 'warn', text: 'A transfer cannot be undone. Check the address and the network before you sign.' } },
      {
        heading: 'Pay sellers their share',
        body: ['If you run a marketplace, add sellers under Connect in the dashboard. A payout sends one of them part of a payment you received, in the same currency and on the same network. All payouts and refunds of a payment together cannot be more than the payment.'],
        endpoints: ['create-payouts'],
      },
      { heading: 'Cancel one', endpoints: ['cancel-transfers', 'cancel-payouts'] },
      { heading: 'The transfer and payout object', object: 'transfer' },
    ],
    next: ['refunds', 'agents', 'webhooks'],
  },
  {
    slug: 'agents', title: 'AI agents', group: 'Send money', dashboard: '/dashboard/agents',
    summary: 'Give an AI agent its own key, with limits you set.',
    sections: [
      {
        body: ['An agent uses the same API with a key that starts with `cp_agent_`. It can only do what you allowed, and everything it asks for is written to its activity log. Like any key, it cannot move money: what it prepares waits for your signature.'],
        table: { headers: ['Permission', 'Lets it'], rows: [
          ['create_invoice', 'Create invoices'], ['collect_payment', 'Create payment links'], ['send_payment', 'Prepare transfers, within its limits'],
          ['issue_refund', 'Prepare refunds, within its limits'], ['monitor_activity', 'Read your records'],
        ] },
      },
      {
        heading: 'Limits',
        body: ['Each agent has a limit for one transfer and a limit for a day, in US dollars. A request over either is refused with `invalid_request`. Agents cannot create plans, subscriptions, holds or payouts, or change anything that already exists.'],
      },
      { heading: 'What an agent can see about itself', endpoints: ['me'] },
      { heading: 'Stop an agent', body: ['Pause it in the dashboard and its requests are refused with `forbidden` until you resume it. Making a new key stops the old one.'] },
    ],
    next: ['authentication', 'transfers'],
  },
  {
    slug: 'webhooks', title: 'Webhooks', group: 'Reference', dashboard: '/dashboard/developer?tab=webhooks',
    summary: 'We tell your server when something happens.',
    sections: [
      {
        heading: 'Set one up',
        steps: [
          'Make an address on your server that accepts POST requests. It must use https and be reachable from the internet.',
          'Add it under Developer, Webhooks, and choose the events you want.',
          'Copy its signing secret, which starts with `whsec_`, to your server.',
          'Press Send test. Your server gets a `test.ping` event, and Deliveries shows how it answered.',
        ],
      },
      { heading: 'What we send', body: ['An event, as JSON. `data` is the object as it was at that moment.'], object: 'event' },
      {
        heading: 'Check the signature',
        body: [
          'Anyone can send a request to your address, so check that it came from us. The `Chain-Signature` header holds a time and a signature: `t=1768210200,v1=5f2b…`. The signature is the HMAC-SHA256, in hex, of the time, a full stop and the exact body, made with your signing secret.',
          'Use the raw body. If your framework parses the JSON first, writing it out again can change it and the check fails.',
        ],
        code: [
          { label: 'Node.js (Express)', source: `import crypto from 'node:crypto';
import express from 'express';

const app = express();

app.post('/webhooks/payments', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!isFromChainPayments(req.body, req.get('Chain-Signature'))) return res.sendStatus(400);

  const event = JSON.parse(req.body);
  if (event.type === 'payment.succeeded') await recordPayment(event.data);
  res.sendStatus(200);
});

function isFromChainPayments(body, header = '') {
  const [, time, signature] = header.match(/^t=(\\d+),v1=([0-9a-f]{64})$/) ?? [];
  // Refuse anything older than five minutes, so a copied request cannot be sent again.
  if (!time || Math.abs(Date.now() / 1000 - time) > 300) return false;
  const expected = crypto.createHmac('sha256', process.env.CHAIN_PAYMENTS_WEBHOOK_SECRET)
    .update(\`\${time}.\`).update(body).digest();
  return crypto.timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}` },
          { label: 'Python (Flask)', source: `import hashlib, hmac, os, re, time
from flask import Flask, request

app = Flask(__name__)
SECRET = os.environ["CHAIN_PAYMENTS_WEBHOOK_SECRET"].encode()

@app.post("/webhooks/payments")
def payments():
    if not is_from_chain_payments(request.get_data(), request.headers.get("Chain-Signature", "")):
        return "", 400
    event = request.get_json()
    if event["type"] == "payment.succeeded":
        record_payment(event["data"])
    return "", 200

def is_from_chain_payments(body: bytes, header: str) -> bool:
    match = re.fullmatch(r"t=(\\d+),v1=([0-9a-f]{64})", header)
    # Refuse anything older than five minutes, so a copied request cannot be sent again.
    if not match or abs(time.time() - int(match[1])) > 300:
        return False
    expected = hmac.new(SECRET, match[1].encode() + b"." + body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, match[2])` },
        ],
      },
      {
        heading: 'Answer quickly, and expect repeats',
        bullets: [
          'Answer with any 2xx status within 10 seconds. Do slow work afterwards.',
          'The same event can arrive more than once. Remember each event’s `id` and ignore ones you have handled.',
          'Events can arrive out of order. If the latest state matters, read the object from the API.',
        ],
      },
      {
        heading: 'If your server does not answer',
        body: [
          `We try ${RETRY_MINUTES.length + 1} times over about two days, waiting ${RETRY_MINUTES.map(wait).join(', ')}. After that the delivery is marked failed, and you can send it again from Developer, Deliveries.`,
          'Retries run when there is activity on your account, and at least once a day. On a quiet account a retry can be up to a day later than the times above. To catch up on your own, read `GET /events`.',
        ],
      },
      { heading: 'Every event', table: { headers: ['Event', 'When it is sent', 'data'], rows: WEBHOOK_EVENTS.map(e => [e.type, e.description, e.object]) } },
      { heading: 'Read past events', endpoints: ['list-events', 'get-events'] },
    ],
    next: ['accept-payments', 'errors'],
  },
  {
    slug: 'errors', title: 'Errors, retries and limits', group: 'Reference',
    summary: 'What goes wrong, and how to try again safely.',
    sections: [
      {
        heading: 'Errors',
        body: ['A request that fails answers with a 4xx or 5xx status, a sentence for people and a code for programs.'],
        code: [{ label: '400', source: '{\n  "error": "amount must be a whole number of minor units above zero: 250 is $2.50",\n  "code": "invalid_request"\n}' }],
        table: { headers: ['Code', 'Status', 'What to do'], rows: [
          ['invalid_request', '400', 'Fix the request. The sentence says what is wrong.'],
          ['unauthorized', '401', 'Check the key. It may have been deleted.'],
          ['forbidden', '403', 'The key may not do this: it is read only, or the agent lacks permission or is paused.'],
          ['not_found', '404', 'Check the address and the id.'],
          ['conflict', '409', 'It no longer applies, such as voiding a paid invoice, or an Idempotency-Key was reused.'],
          ['rate_limited', '429', 'Wait, then try again.'],
          ['server_error', '500', 'Try again. Send an Idempotency-Key so nothing is created twice.'],
        ] },
      },
      {
        heading: 'Try again safely',
        body: [
          'If a connection drops, you cannot know whether the request worked. Send an `Idempotency-Key` header, with a value of your own such as an order number, on every request that creates something. Repeating the request with the same key within 24 hours returns the first answer instead of creating another.',
          'Using a key again for a different request answers `409`. A request that failed does not use up its key.',
        ],
        code: [{ label: 'Header', source: 'Idempotency-Key: order-1042' }],
      },
      { heading: 'Limits', body: ['Each key can make 1,000 requests every 10 minutes. After that, requests answer `429` until the 10 minutes are over.'] },
      {
        heading: 'Pages of results',
        body: ['Lists are newest first. `has_more` says whether there are more. To get the next page, send the last id you have as `starting_after`.'],
        code: [{ label: 'Node.js', source: `async function* everyPayment() {
  let after = '';
  for (;;) {
    const response = await fetch(\`{{base}}/api/v1/payments?limit=100\${after && \`&starting_after=\${after}\`}\`, {
      headers: { Authorization: \`Bearer \${process.env.CHAIN_PAYMENTS_KEY}\` },
    });
    if (!response.ok) throw new Error((await response.json()).error);
    const page = await response.json();
    yield* page.data;
    if (!page.has_more) return;
    after = page.data.at(-1).id;
  }
}` }],
      },
    ],
    next: ['webhooks', 'api-reference'],
  },
  {
    slug: 'currencies', title: 'Currencies and networks', group: 'Reference', dashboard: '/dashboard/settings?tab=currencies',
    summary: 'What you can take, where, and how amounts are written.',
    sections: [
      {
        heading: 'Amounts',
        body: ['Every amount is a whole number of the currency’s smallest unit. Never send or store decimals.'],
        table: { headers: ['Currency', 'Tracks', 'Minor units in one', '5000 means'], rows: Object.values(STABLECOINS).map(c => [
          c.symbol, c.fiat, String(c.minorUnits), `${c.sign}${(5000 / c.minorUnits).toLocaleString('en-US', { minimumFractionDigits: c.precision })}`,
        ]) },
        note: { tone: 'warn', text: 'JPYC has no smaller unit, so do not divide its amounts by 100.' },
      },
      {
        heading: 'Networks',
        table: { headers: ['Currency', 'Can be paid on'], rows: Object.values(STABLECOINS).map(c => {
          const live = c.networks.filter(n => tokenAddressFor(c.symbol, n));
          return [c.symbol, live.length ? live.join(', ') : 'Not yet. You can price in it, but nobody can pay.'];
        }) },
        body: ['A link or invoice can be paid on the networks its currency exists on, that you accept, and that you have a wallet for. Choose what you accept in Settings, Currencies.'],
      },
      { heading: 'Fees', body: ['We take no fee from payments. Whoever sends money pays the network’s own fee, in its own coin.'] },
    ],
    next: ['accept-payments', 'testing'],
  },
  {
    slug: 'emails', title: 'Customer emails', group: 'Reference', dashboard: '/dashboard/settings?tab=emails',
    summary: 'What we can send to customers for you.',
    sections: [
      {
        body: ['Emails carry your name, logo and color, and replies go to you. Turn each kind on or off in Settings. Nothing is sent until the site’s email service is set up and you have confirmed your own address.'],
        table: { headers: ['Email', 'When'], rows: [
          ['Receipt', 'A payment is confirmed and we have the customer’s address'], ['Invoice', 'You issue an invoice, or a subscription bills'],
          ['Reminder', 'Up to 3 days before an invoice is due, and again the day after'],
          ['Refund', 'There is a refund to claim, its link is about to expire, or it has been sent'],
          ['Payment request', 'You send a payment link from the dashboard'],
        ] },
      },
      { heading: 'Sending your own instead', body: ['Turn ours off in Settings, and send yours when webhooks arrive. Payments have a `receipt_url` you can include. An account can send 200 emails a day through us.'] },
    ],
    next: ['webhooks', 'invoices'],
  },
  {
    slug: 'api-reference', title: 'API reference', group: 'Reference', summary: 'Every endpoint and every object.',
    sections: [{
      heading: 'Basics',
      bullets: [
        'The address of every endpoint starts with `{{base}}/api/v1`.',
        'Send and receive JSON. Requests with a body need `Content-Type: application/json`.',
        'Times are in UTC, such as `2027-01-12T09:30:00.000Z`.',
        'We may add fields and events. Ignore ones you do not know.',
      ],
    }],
  },
];

export const getDoc = (slug: string) => DOCS.find(d => d.slug === slug);

/** Pages that used to exist, so old links still land somewhere useful. */
export const MOVED: Record<string, string> = {
  checkout: 'accept-payments', 'payment-links': 'accept-payments', 'payment-intents': 'accept-payments', 'agent-payments': 'agents',
  invoicing: 'invoices', catalog: 'invoices', receipts: 'emails', reporting: 'accept-payments', connect: 'transfers', splits: 'transfers',
  payouts: 'transfers', wallets: 'transfers', bridge: 'transfers', 'multi-currency': 'currencies', sandbox: 'testing',
};
