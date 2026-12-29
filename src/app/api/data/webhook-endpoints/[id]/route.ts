import { NextResponse } from 'next/server';
import { deleteEndpoint, pingEndpoint, readEvents, updateEndpoint, urlProblem } from '@/lib/server/events';
import { problem, readJson, withAccount } from '@/lib/server/http';

type Context = { params: Promise<{ id: string }> };

export const PATCH = (request: Request, { params }: Context) => withAccount('developer', async account => {
  const body = await readJson(request);
  if (!body) return problem(400, 'Invalid request');
  const wrong = body.url === undefined ? null : urlProblem(body.url);
  if (wrong) return problem(400, wrong);
  const events = body.events === undefined ? undefined : readEvents(body.events);
  if (events === null) return problem(400, 'Choose at least one event');
  const done = await updateEndpoint(account.id, (await params).id, {
    url: body.url === undefined ? undefined : String(body.url), events, active: typeof body.active === 'boolean' ? body.active : undefined,
  });
  return done ? NextResponse.json({ ok: true }) : problem(404, 'Not found');
});

/** Sends a test event. The delivery list shows how it went. */
export const POST = (request: Request, { params }: Context) => withAccount('developer', async account => {
  if (!await readJson(request)) return problem(400, 'Invalid request');
  await pingEndpoint(account.id, (await params).id);
  return NextResponse.json({ ok: true });
});

export const DELETE = (_: Request, { params }: Context) => withAccount('developer', async account =>
  await deleteEndpoint(account.id, (await params).id) ? NextResponse.json({ ok: true }) : problem(404, 'Not found'));
