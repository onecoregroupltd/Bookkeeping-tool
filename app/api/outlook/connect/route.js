import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { outlookAuthorizeUrl } from '@/lib/outlook';

export async function GET(request) {
  const url = new URL(request.url);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', url.origin));

  const { data: client } = await supabase
    .from('clients')
    .select('id')
    .eq('id', url.searchParams.get('client'))
    .maybeSingle();
  if (!client) return NextResponse.redirect(new URL('/clients?msg=ol_error', url.origin));

  const state = `${crypto.randomBytes(16).toString('hex')}.${client.id}`;
  let authUrl;
  try {
    authUrl = outlookAuthorizeUrl(state);
  } catch {
    return NextResponse.redirect(new URL('/clients?msg=ol_setup', url.origin));
  }
  const res = NextResponse.redirect(authUrl);
  res.cookies.set('ol_state', state, { httpOnly: true, secure: true, sameSite: 'lax', path: '/api/outlook', maxAge: 600 });
  return res;
}
