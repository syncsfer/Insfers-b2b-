import { NextResponse } from 'next/server';
import { createEndpoint, listEndpoints, MAX_ENDPOINTS, readEvents, urlProblem } from '@/lib/server/events';
import { problem, readJson, withAccount } from '@/lib/server/http';
import { text } from '@/lib/server/validate';

export const GET = () => withAccount('developer', async a => NextResponse.json({ data: await listEndpoints(a.id) }));

export const POST = (request: Request) => withAccount('developer', async account => {
  const body = await readJson(request);
  const wrong = urlProblem(body?.url);
  if (!body || wrong) return problem(400, wrong ?? 'Invalid request');
  const events = readEvents(body.events);
  if (!events) return problem(400, 'Choose at least one event');
  const made = await createEndpoint(account.id, String(body.url), events, text(body.description, 120));
  return made ? NextResponse.json(made, { status: 201 }) : problem(409, `You have reached the limit of ${MAX_ENDPOINTS} endpoints`);
});
