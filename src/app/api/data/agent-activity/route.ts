import { NextResponse } from 'next/server';
import { listActivity } from '@/lib/server/agents';
import { withAccount } from '@/lib/server/http';

export const GET = () => withAccount('read', async a => NextResponse.json({ data: await listActivity(a.id) }));
