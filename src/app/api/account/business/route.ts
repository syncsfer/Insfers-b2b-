import { NextResponse } from 'next/server';
import { businessesOf, switchBusiness } from '@/lib/server/auth';
import { problem, readJson, withAccount } from '@/lib/server/http';

/** Works on another business this person belongs to. */
export const POST = (request: Request) => withAccount('read', async ({ person }) => {
  const id = (await readJson(request))?.id;
  const found = (await businessesOf(person.id)).find(b => b.id === id);
  if (!found) return problem(404, 'Not found');
  await switchBusiness(found.id);
  return NextResponse.json({ ok: true });
});
