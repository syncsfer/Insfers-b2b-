import { NextResponse } from 'next/server';
import { listRequests } from '@/lib/server/api-keys';
import { withAccount } from '@/lib/server/http';

export const GET = () => withAccount('developer', async a => NextResponse.json({ data: await listRequests(a.id) }));
