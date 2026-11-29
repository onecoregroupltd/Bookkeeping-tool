import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { qboAuthorizeUrl } from '@/lib/qbo';

export async function GET(request) {
  const url = new URL(request.url);
  const clientId = url.searchParams.get('client');

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', url.origin));

  // RLS ensures the user can only see clients of their own firm.
  const { data: client } = await supabase.from('clients').select('id').eq('id', clientId).maybeSingle();
  if (!client) return NextResponse.redirect(new URL('/clients?msg=qbo_error', url.origin));

  const nonce = crypto.randomBytes(16).toString('hex');
  const state = `${nonce}.${client.id}`;
  const res = NextResponse.redirect(qboAuthorizeUrl(state));
  res.cookies.set('qbo_state', state, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/api/qbo',
    maxAge: 600,
  });
  return res;
}
