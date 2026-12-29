import { NextResponse } from 'next/server';
import { createKey, listKeys } from '@/lib/server/api-keys';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { text } from '@/lib/server/validate';

export const GET = () => withAccount('developer', async a => NextResponse.json({ data: await listKeys(a.id) }));

/** The key is in this reply and nowhere else. */
export const POST = (request: Request) => withAccount('developer', async account => {
  const body = await readJson(request);
  const name = text(body?.name, 60);
  if (!body || !name) return problem(400, 'Enter a name for the key');
  const access = body.access === 'read' ? 'read' : 'full';
  // A full key can prepare refunds and transfers, which a developer cannot do by hand.
  if (access === 'full' && account.role === 'developer') return problem(403, 'Ask the owner or an admin for a full key. You can create read-only ones');
  const made = await createKey(account.id, name, access, account.person.name ?? account.person.email);
  return made ? NextResponse.json(made, { status: 201 }) : problem(409, 'You have reached the limit of 20 keys. Delete one first');
});
