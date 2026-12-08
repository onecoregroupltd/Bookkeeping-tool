import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { runAutoFetch } from '@/lib/autoFetch';

export const maxDuration = 300;
export const dynamic = 'force-dynamic';

// The secret lives in the database (app_secrets), so the Supabase scheduler and this route share it.
async function authorised(request) {
  const got = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (!got) return false;
  const { data } = await createAdminClient().from('app_secrets').select('value').eq('name', 'cron_secret').maybeSingle();
  const want = data?.value || process.env.CRON_SECRET;
  if (!want || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}

async function handle(request) {
  if (!(await authorised(request))) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  try {
    return NextResponse.json(await runAutoFetch());
  } catch (e) {
    console.error('auto fetch failed', e);
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export const GET = handle;
export const POST = handle;
