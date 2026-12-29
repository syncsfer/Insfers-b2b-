/** Every event the platform sends. The dashboard, the docs and the sender all read this list. */
export const WEBHOOK_EVENTS = [
  { type: 'payment.succeeded', object: 'payment', description: 'A customer’s payment was verified on-chain.' },
  { type: 'payment_link.created', object: 'payment_link', description: 'A payment link was created.' },
  { type: 'invoice.created', object: 'invoice', description: 'An invoice was issued. Drafts are not announced until they are.' },
  { type: 'invoice.paid', object: 'invoice', description: 'A payment covered an invoice in full.' },
  { type: 'refund.created', object: 'refund', description: 'A refund was created and is waiting for a claim or your signature.' },
  { type: 'refund.claimed', object: 'refund', description: 'The customer chose the wallet for a claimable refund. It now needs your signature.' },
  { type: 'refund.completed', object: 'refund', description: 'A refund was confirmed on-chain.' },
  { type: 'transfer.created', object: 'transfer', description: 'A transfer out was prepared and is waiting for your signature.' },
  { type: 'transfer.completed', object: 'transfer', description: 'A transfer out was confirmed on-chain.' },
  { type: 'payout.created', object: 'payout', description: 'A marketplace payout was prepared and is waiting for your signature.' },
  { type: 'payout.completed', object: 'payout', description: 'A marketplace payout was confirmed on-chain.' },
  { type: 'subscription.created', object: 'subscription', description: 'A customer was subscribed to a plan.' },
  { type: 'subscription.updated', object: 'subscription', description: 'A subscription was paused, resumed or canceled.' },
  { type: 'hold.funded', object: 'hold', description: 'A customer deposited the money for a hold.' },
  { type: 'hold.captured', object: 'hold', description: 'You captured some or all of a hold.' },
  { type: 'hold.released', object: 'hold', description: 'Money in a hold went back to the customer.' },
] as const;

export type EventType = (typeof WEBHOOK_EVENTS)[number]['type'];

/** Minutes to wait after each failed attempt. One more attempt than there are waits. */
export const RETRY_MINUTES = [1, 5, 30, 120, 360, 720, 1440];
