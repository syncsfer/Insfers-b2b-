import { NextResponse } from 'next/server';
import { isEmail, problem, readJson, withAccount } from '@/lib/server/http';
import { invite, listTeam, outranks, readRole } from '@/lib/server/team';
import { text } from '@/lib/server/validate';

export const GET = () => withAccount('read', async a => NextResponse.json({ data: await listTeam(a.id) }));

/** Invites someone, or sends their invitation again. */
export const POST = (request: Request) => withAccount('team', async account => {
  const body = await readJson(request);
  const role = readRole(body?.role);
  if (!isEmail(body?.email)) return problem(400, 'Enter a valid email address');
  if (!role) return problem(400, 'Choose a role');
  if (!outranks(account, role)) return problem(403, 'You can only invite people below your own role');
  const email = body.email.toLowerCase();
  const result = await invite(account, { email, name: text(body.name, 80) ?? email.split('@')[0], role });
  return typeof result === 'string' ? problem(409, result) : NextResponse.json(result, { status: 201 });
});
