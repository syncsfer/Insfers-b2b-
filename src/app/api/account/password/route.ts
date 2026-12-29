import { NextResponse } from 'next/server';
import { checkPassword, endOtherSessions, hashPassword, throttled } from '@/lib/server/auth';
import { query } from '@/lib/server/db';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { isPassword, PASSWORD_RULE } from '@/lib/server/validate';

/** Changes the signed-in person's password and signs them out everywhere else. */
export const POST = (request: Request) => withAccount('read', async ({ person }) => {
  const body = await readJson(request);
  if (!isPassword(body?.next)) return problem(400, PASSWORD_RULE);
  if (await throttled(`password:${person.id}`, 10, 15)) return problem(429, 'Too many attempts. Wait 15 minutes and try again');
  const [user] = await query<{ password_hash: string }>('select password_hash from users where id = $1', [person.id]);
  if (!await checkPassword(String(body!.current ?? '').slice(0, 200), user.password_hash)) return problem(400, 'Your current password is not right');
  await query('update users set password_hash = $2 where id = $1', [person.id, await hashPassword(body!.next as string)]);
  await endOtherSessions(person.id);
  return NextResponse.json({ ok: true });
});
