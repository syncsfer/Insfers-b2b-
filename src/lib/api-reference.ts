/**
 * What `/api/v1` accepts and returns. The docs and the sandbox both read this,
 * and a test compares it with real answers, so it cannot drift from the code.
 */
type Field = [name: string, type: string, description: string];

export interface ApiObject {
  id: string;
  name: string;
  summary: string;
  fields: Field[];
  example: Record<string, unknown>;
}

const ID: Field = ['id', 'string', 'Unique id.'];
const AMOUNT: Field = ['amount', 'integer', 'Minor units of `currency`: 250 is $2.50.'];
const CURRENCY: Field = ['currency', 'string', '`USDC`, `EURC`, `JPYC` or `HTGC`.'];
const NETWORK: Field = ['network', 'string', '`base`, `ethereum`, `polygon`, `arbitrum`, `optimism` or `solana`.'];
const CREATED: Field = ['created_at', 'timestamp', 'When it was created, in UTC.'];
const HASH: Field = ['transaction_hash', 'string or null', 'The transaction on the network, once there is one.'];

const WALLET = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
const SHOP = '0x9dE24F2c5A1b7E3f8C0a4B6d2E9f1A3c5B7d113a';
const TX = `0x${'8f2a44b1c9e07b41'.repeat(4)}`;
const AT = '2027-01-12T09:30:00.000Z';

export const API_OBJECTS: ApiObject[] = [
  {
    id: 'payment', name: 'Payment', summary: 'Money a customer sent you. We create one after finding the transfer on the network ourselves.',
    fields: [
      ID, AMOUNT, CURRENCY, NETWORK,
      ['status', 'string', 'Always `succeeded`. Payments still being confirmed are not listed.'],
      ['source', 'string', 'The payment link or invoice that was paid.'],
      ['description', 'string or null', 'The name of what was paid.'],
      ['customer_email', 'string or null', 'From the invoice, or left by the payer at checkout.'],
      ['from_address', 'string', 'The customer’s wallet.'], ['to_address', 'string', 'Your wallet.'], HASH,
      ['receipt_url', 'string', 'A receipt page you can share.'], ['created_at', 'timestamp', 'When it was confirmed.'],
    ],
    example: {
      object: 'payment', id: 'pi_a1b2c3', amount: 250, currency: 'USDC', network: 'base', status: 'succeeded', source: 'pl_d4e5f6',
      description: 'Coffee beans', customer_email: 'customer@example.com', from_address: WALLET, to_address: SHOP, transaction_hash: TX,
      receipt_url: '{{base}}/r/pi_a1b2c3', created_at: AT,
    },
  },
  {
    id: 'payment_link', name: 'Payment link', summary: 'A page anyone can pay on, as often as they like.',
    fields: [
      ID, ['name', 'string', 'Shown to the payer.'], ['amount', 'integer or null', 'Minor units, or null when the payer chooses.'], CURRENCY,
      ['networks', 'array of strings', 'Where it can be paid.'], ['active', 'boolean', 'Whether it can be paid now.'],
      ['url', 'string', 'The page to send customers to.'], ['payment_count', 'integer', 'Payments received.'],
      ['total_collected', 'integer', 'Total received, in minor units.'], CREATED,
    ],
    example: {
      object: 'payment_link', id: 'pl_d4e5f6', name: 'Coffee beans', amount: 250, currency: 'USDC', networks: ['base'], active: true,
      url: '{{base}}/l/pl_d4e5f6', payment_count: 0, total_collected: 0, created_at: AT,
    },
  },
  {
    id: 'invoice', name: 'Invoice', summary: 'A bill for one customer, which can be paid once.',
    fields: [
      ID, ['customer_email', 'string', 'Who it is for.'], ['amount', 'integer', 'The total of its items, in minor units.'], CURRENCY,
      ['status', 'string', '`draft`, `sent`, `paid`, `overdue` or `void`.'],
      ['items', 'array', 'Lines with `description`, `quantity`, `unit_price` and `amount`.'], ['memo', 'string or null', 'A note to the customer.'],
      ['due_date', 'timestamp', 'When it is due.'], ['paid_at', 'timestamp or null', 'When it was paid.'],
      ['payment_id', 'string or null', 'The payment that covered it.'], ['subscription_id', 'string or null', 'The subscription that billed it.'],
      ['url', 'string', 'The page where the customer pays.'], CREATED,
    ],
    example: {
      object: 'invoice', id: 'inv_g7h8i9', customer_email: 'customer@example.com', amount: 5000, currency: 'USDC', status: 'sent',
      items: [{ description: 'Design work', quantity: 2, unit_price: 2500, amount: 5000 }], memo: null, due_date: '2027-01-26T09:30:00.000Z',
      paid_at: null, payment_id: null, subscription_id: null, url: '{{base}}/i/inv_g7h8i9', created_at: AT,
    },
  },
  {
    id: 'refund', name: 'Refund', summary: 'Money going back to a customer. It leaves your wallet only when you sign it.',
    fields: [
      ID, ['payment_id', 'string', 'The payment being refunded.'], AMOUNT, CURRENCY, NETWORK,
      ['method', 'string', '`direct` goes back to the wallet that paid. `claimable` lets the customer choose a wallet.'],
      ['reason', 'string or null', 'Your reason.'], ['customer_email', 'string or null', 'Who to tell.'],
      ['status', 'string', '`waiting_for_claim`, `waiting_for_approval`, `confirming`, `completed`, `canceled` or `expired`.'],
      ['to', 'string or null', 'The receiving wallet, once known.'], ['claim_url', 'string or null', 'The claim page, for a claimable refund.'],
      ['claim_expires_at', 'timestamp or null', 'When the claim page stops working.'], HASH, CREATED,
      ['completed_at', 'timestamp or null', 'When it was confirmed.'],
    ],
    example: {
      object: 'refund', id: 'rf_j1k2l3', payment_id: 'pi_a1b2c3', amount: 250, currency: 'USDC', network: 'base', method: 'claimable',
      reason: 'Order canceled', customer_email: 'customer@example.com', status: 'waiting_for_claim', to: null,
      claim_url: '{{base}}/claim/rf_j1k2l3', claim_expires_at: '2027-01-19T09:30:00.000Z', transaction_hash: null, created_at: AT, completed_at: null,
    },
  },
  {
    id: 'transfer', name: 'Transfer and payout', summary: 'Money out: a transfer to anyone, or a payout to a marketplace seller. Both have these fields, with `object` set to `transfer` or `payout`.',
    fields: [
      ID, AMOUNT, CURRENCY, NETWORK, ['status', 'string', '`waiting_for_approval`, `confirming`, `completed` or `canceled`.'],
      ['to', 'string', 'The receiving wallet.'], ['label', 'string or null', 'Who it is for.'], ['memo', 'string or null', 'Your own note.'],
      ['payment_id', 'string or null', 'For a payout, the payment it shares.'], ['account_id', 'string or null', 'For a payout, the seller.'],
      HASH, CREATED, ['completed_at', 'timestamp or null', 'When it was confirmed.'],
    ],
    example: {
      object: 'transfer', id: 'tr_m4n5o6', amount: 10000, currency: 'USDC', network: 'base', status: 'waiting_for_approval', to: WALLET,
      label: 'Studio rent', memo: null, payment_id: null, account_id: null, transaction_hash: null, created_at: AT, completed_at: null,
    },
  },
  {
    id: 'plan', name: 'Plan', summary: 'A price that repeats.',
    fields: [
      ID, ['name', 'string', 'Shown to subscribers.'], AMOUNT, CURRENCY, ['interval', 'string', '`week`, `month` or `year`.'],
      ['trial_days', 'integer', 'Days before the first bill.'], ['active', 'boolean', 'Whether new customers can be subscribed.'], CREATED,
    ],
    example: { object: 'plan', id: 'plan_p7q8r9', name: 'Pro', amount: 2900, currency: 'USDC', interval: 'month', trial_days: 14, active: true, created_at: AT },
  },
  {
    id: 'subscription', name: 'Subscription', summary: 'A customer on a plan. We issue an invoice each period, and the customer pays it.',
    fields: [
      ID, ['plan_id', 'string', 'Its plan.'], ['plan_name', 'string', 'The plan’s name when they subscribed.'], AMOUNT, CURRENCY,
      ['interval', 'string', '`week`, `month` or `year`.'], ['customer_email', 'string', 'Who is billed.'],
      ['status', 'string', '`trialing`, `active`, `past_due`, `paused` or `canceled`.'], ['next_billing_at', 'timestamp', 'When the next invoice is issued.'],
      ['open_invoices', 'array of strings', 'Unpaid invoices.'], ['paid_count', 'integer', 'Invoices paid so far.'],
      ['url', 'string', 'A page where the customer sees what they owe.'], CREATED,
    ],
    example: {
      object: 'subscription', id: 'sub_s1t2u3', plan_id: 'plan_p7q8r9', plan_name: 'Pro', amount: 2900, currency: 'USDC', interval: 'month',
      customer_email: 'customer@example.com', status: 'trialing', next_billing_at: '2027-01-26T09:30:00.000Z', open_invoices: [], paid_count: 0,
      url: '{{base}}/s/sub_s1t2u3', created_at: AT,
    },
  },
  {
    id: 'hold', name: 'Hold', summary: 'Money a customer deposits in a contract, for you to capture or give back.',
    fields: [
      ID, AMOUNT, CURRENCY, ['network', 'string', 'Any network except `solana`.'],
      ['status', 'string', '`awaiting_deposit`, `active`, `captured`, `released`, `expired` or `canceled`.'],
      ['captured_amount', 'integer', 'What you have taken.'], ['released_amount', 'integer', 'What went back to the customer.'],
      ['duration', 'integer', 'Seconds you have to capture, from the deposit.'], ['customer_email', 'string or null', 'The customer.'],
      ['memo', 'string or null', 'What it is for.'], ['from_address', 'string or null', 'The wallet that deposited.'],
      ['to_address', 'string', 'The wallet that captures.'], ['expires_at', 'timestamp or null', 'When the customer can take it back.'],
      ['url', 'string', 'The page where the customer deposits.'], CREATED,
    ],
    example: {
      object: 'hold', id: 'hold_v4w5x6', amount: 20000, currency: 'USDC', network: 'base', status: 'awaiting_deposit', captured_amount: 0,
      released_amount: 0, duration: 86400, customer_email: 'customer@example.com', memo: 'Camera rental', from_address: null, to_address: SHOP,
      expires_at: null, url: '{{base}}/hold/hold_v4w5x6', created_at: AT,
    },
  },
  {
    id: 'event', name: 'Event', summary: 'Something that happened. This is also what a webhook sends. Events are kept for 30 days.',
    fields: [ID, ['type', 'string', 'What happened, such as `payment.succeeded`.'], CREATED, ['data', 'object', 'The object it happened to, as it was then.']],
    example: { object: 'event', id: 'evt_y7z8a9', type: 'payment.succeeded', created_at: AT, data: { object: 'payment', id: 'pi_a1b2c3', amount: 250, currency: 'USDC' } },
  },
];

export const getObject = (id: string) => API_OBJECTS.find(o => o.id === id)!;

export interface ApiEndpoint {
  id: string;
  method: 'GET' | 'POST';
  /** After `/api/v1`. */
  path: string;
  summary: string;
  /** [name, type, required, description] */
  params?: [string, string, boolean, string][];
  body?: Record<string, unknown>;
  /** What comes back: an object's id, or `list:` and one. */
  returns: string;
}

const LIST: ApiEndpoint['params'] = [
  ['limit', 'integer', false, 'How many to return, 1 to 100. 20 if left out.'],
  ['starting_after', 'string', false, 'The last id you have. Returns the ones after it.'],
];
const read = (resource: string, object: string, plural: string): ApiEndpoint[] => [
  { id: `list-${resource}`, method: 'GET', path: `/${resource}`, summary: `List your ${plural}, newest first.`, params: LIST, returns: `list:${object}` },
  { id: `get-${resource}`, method: 'GET', path: `/${resource}/{id}`, summary: 'Get one by its id.', returns: object },
];
const act = (resource: string, action: string, object: string, summary: string): ApiEndpoint =>
  ({ id: `${action}-${resource}`, method: 'POST', path: `/${resource}/{id}/${action}`, summary, returns: object });

const pAmount: [string, string, boolean, string] = ['amount', 'integer', true, 'Minor units, above zero.'];
const pCurrency: [string, string, boolean, string] = ['currency', 'string', true, '`USDC`, `EURC`, `JPYC` or `HTGC`.'];

export const API_ENDPOINTS: ApiEndpoint[] = [
  { id: 'me', method: 'GET', path: '/me', summary: 'Check a key: whose it is and what it can do.', returns: 'me' },
  ...read('payments', 'payment', 'payments'),
  {
    id: 'create-payment_links', method: 'POST', path: '/payment_links', summary: 'Create a payment link.', returns: 'payment_link',
    params: [
      ['name', 'string', true, 'Shown to the payer. Up to 120 characters.'],
      ['amount', 'integer or null', false, 'Minor units. Leave it out to let the payer choose.'], pCurrency,
      ['networks', 'array of strings', false, 'Where it can be paid. Every network you accept if left out.'],
    ],
    body: { name: 'Coffee beans', amount: 250, currency: 'USDC' },
  },
  ...read('payment_links', 'payment_link', 'payment links'),
  act('payment_links', 'deactivate', 'payment_link', 'Stop a link from being paid.'),
  act('payment_links', 'activate', 'payment_link', 'Let a link be paid again.'),
  {
    id: 'create-invoices', method: 'POST', path: '/invoices', summary: 'Create an invoice, and issue it unless `draft` is true.', returns: 'invoice',
    params: [
      ['customer_email', 'string', true, 'Who it is for.'], pCurrency,
      ['items', 'array', true, 'Up to 100 lines, each with `description`, `quantity` and `unit_price` in minor units. We work out the totals.'],
      ['due_in_days', 'integer', false, '0 to 365. 14 if left out.'], ['memo', 'string', false, 'A note to the customer.'],
      ['draft', 'boolean', false, 'True to keep it as a draft. It is not emailed or announced until you send it.'],
    ],
    body: { customer_email: 'customer@example.com', currency: 'USDC', items: [{ description: 'Design work', quantity: 2, unit_price: 2500 }], due_in_days: 14 },
  },
  ...read('invoices', 'invoice', 'invoices'),
  act('invoices', 'send', 'invoice', 'Issue a draft.'),
  act('invoices', 'void', 'invoice', 'Cancel an unpaid invoice, so it can no longer be paid.'),
  {
    id: 'create-refunds', method: 'POST', path: '/refunds', summary: 'Prepare a refund for your signature.', returns: 'refund',
    params: [
      ['payment_id', 'string', true, 'The payment to refund.'], ['amount', 'integer', true, 'Minor units, up to what has not been refunded.'],
      ['method', 'string', false, '`direct` or `claimable`. `direct` if left out.'], ['customer_email', 'string', false, 'Who to tell.'],
      ['reason', 'string', false, 'Your reason.'],
    ],
    body: { payment_id: 'pi_a1b2c3', amount: 250, method: 'claimable', customer_email: 'customer@example.com', reason: 'Order canceled' },
  },
  ...read('refunds', 'refund', 'refunds'),
  act('refunds', 'cancel', 'refund', 'Cancel a refund that has not been signed.'),
  {
    id: 'create-transfers', method: 'POST', path: '/transfers', summary: 'Prepare a transfer out for your signature.', returns: 'transfer',
    params: [
      pAmount, pCurrency, ['network', 'string', true, 'The network to send on.'], ['to', 'string', true, 'The receiving wallet, on that network.'],
      ['label', 'string', false, 'Who it is for.'], ['memo', 'string', false, 'Your own note.'],
    ],
    body: { amount: 10000, currency: 'USDC', network: 'base', to: WALLET, label: 'Studio rent' },
  },
  ...read('transfers', 'transfer', 'transfers'),
  act('transfers', 'cancel', 'transfer', 'Cancel a transfer that has not been signed.'),
  {
    id: 'create-payouts', method: 'POST', path: '/payouts', summary: 'Prepare a seller’s share of a payment for your signature.', returns: 'transfer',
    params: [
      ['payment_id', 'string', true, 'The payment being shared.'], ['account_id', 'string', true, 'The seller, from Connect in the dashboard.'], pAmount,
      ['memo', 'string', false, 'Your own note.'],
    ],
    body: { payment_id: 'pi_a1b2c3', account_id: 'acct_b1c2d3', amount: 200 },
  },
  ...read('payouts', 'transfer', 'payouts'),
  act('payouts', 'cancel', 'transfer', 'Cancel a payout that has not been signed.'),
  {
    id: 'create-plans', method: 'POST', path: '/plans', summary: 'Create a plan.', returns: 'plan',
    params: [
      ['name', 'string', true, 'Up to 80 characters.'], pAmount, pCurrency, ['interval', 'string', true, '`week`, `month` or `year`.'],
      ['trial_days', 'integer', false, '0 to 365. No trial if left out.'],
    ],
    body: { name: 'Pro', amount: 2900, currency: 'USDC', interval: 'month', trial_days: 14 },
  },
  ...read('plans', 'plan', 'plans'),
  {
    id: 'create-subscriptions', method: 'POST', path: '/subscriptions', summary: 'Subscribe a customer to a plan.', returns: 'subscription',
    params: [['plan_id', 'string', true, 'An active plan.'], ['customer_email', 'string', true, 'Who to bill.']],
    body: { plan_id: 'plan_p7q8r9', customer_email: 'customer@example.com' },
  },
  ...read('subscriptions', 'subscription', 'subscriptions'),
  act('subscriptions', 'pause', 'subscription', 'Stop billing for now.'),
  act('subscriptions', 'resume', 'subscription', 'Bill again from the next period. Paused time is not billed.'),
  act('subscriptions', 'cancel', 'subscription', 'Stop billing for good. Invoices already issued stay payable.'),
  {
    id: 'create-holds', method: 'POST', path: '/holds', summary: 'Ask a customer to deposit money you may capture later.', returns: 'hold',
    params: [
      pAmount, pCurrency, ['network', 'string', true, 'Any network with that currency, except `solana`.'],
      ['duration', 'integer', true, 'Seconds you have to capture: 3600 to 2592000 (30 days).'],
      ['customer_email', 'string', false, 'The customer.'], ['memo', 'string', false, 'What it is for.'],
    ],
    body: { amount: 20000, currency: 'USDC', network: 'base', duration: 86400, memo: 'Camera rental' },
  },
  ...read('holds', 'hold', 'holds'),
  act('holds', 'cancel', 'hold', 'Cancel a hold nobody has deposited for.'),
  ...read('events', 'event', 'events'),
];

export const endpointsOf = (resource: string) =>
  API_ENDPOINTS.filter(e => e.path.split('/')[1] === resource);

const ME = {
  id: 'usr_c4d5e6', name: 'My server', business: 'Your business', type: 'api_key', access: 'full', permissions: null, environment: 'testnet',
};

export function exampleAnswer(e: ApiEndpoint): unknown {
  if (e.returns === 'me') return ME;
  const list = e.returns.startsWith('list:');
  const object = getObject(e.returns.replace('list:', '')).example;
  const shown = e.path.startsWith('/payouts') ? { ...object, object: 'payout', id: 'tr_e7f8g9', label: 'Seller', payment_id: 'pi_a1b2c3', account_id: 'acct_b1c2d3' } : object;
  return list ? { data: [shown], has_more: false } : shown;
}

/** The same request in three languages. `{{base}}` becomes the site's own address when shown. */
export function codeSamples(e: Pick<ApiEndpoint, 'method' | 'path' | 'body'>) {
  const url = `{{base}}/api/v1${e.path.replace('{id}', 'ID')}`;
  const pretty = e.body && JSON.stringify(e.body, null, 2);
  const indent = (s: string, by: string) => s.replace(/\n/g, `\n${by}`);
  const python = pretty?.replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False').replace(/\bnull\b/g, 'None');
  const post = e.method === 'POST';
  return [
    { id: 'curl', label: 'curl', source: [
      `curl ${post ? '-X POST ' : ''}${url}`, '  -H "Authorization: Bearer $CHAIN_PAYMENTS_KEY"',
      ...(pretty ? ['  -H "Content-Type: application/json"', '  -H "Idempotency-Key: order-1042"', `  -d '${indent(pretty, '  ')}'`] : []),
    ].join(' \\\n') },
    { id: 'node', label: 'Node.js', source: `const response = await fetch('${url}', {${post ? "\n  method: 'POST'," : ''}
  headers: {
    Authorization: \`Bearer \${process.env.CHAIN_PAYMENTS_KEY}\`,${pretty ? "\n    'Content-Type': 'application/json',\n    'Idempotency-Key': 'order-1042'," : ''}
  },${pretty ? `\n  body: JSON.stringify(${indent(pretty, '  ')}),` : ''}
});
const result = await response.json();
if (!response.ok) throw new Error(result.error);` },
    { id: 'python', label: 'Python', source: `import os, requests

response = requests.${post ? 'post' : 'get'}(
    "${url}",
    headers={
        "Authorization": f"Bearer {os.environ['CHAIN_PAYMENTS_KEY']}",${pretty ? '\n        "Idempotency-Key": "order-1042",' : ''}
    },${pretty ? `\n    json=${indent(python!, '    ')},` : ''}
)
result = response.json()
if not response.ok:
    raise Exception(result["error"])` },
  ];
}
