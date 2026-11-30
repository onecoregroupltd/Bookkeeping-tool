import 'server-only';
import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { saveMailboxTokens } from '@/lib/ingest';
import { audit } from '@/lib/audit';

// Shared start/finish of the email OAuth flow for Gmail and Outlook.
// cfg: { provider, cookie, cookiePath, authorizeUrl(state), exchange(code), getEmail(accessToken) }

export async function startConnect(request, cfg) {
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
  if (!client) return NextResponse.redirect(new URL('/clients', url.origin));

  const state = `${crypto.randomBytes(16).toString('hex')}.${client.id}`;
  let authUrl;
  try {
    authUrl = cfg.authorizeUrl(state);
  } catch {
    return NextResponse.redirect(new URL(`/clients/${client.id}?msg=${cfg.provider}_setup`, url.origin));
  }
  const res = NextResponse.redirect(authUrl);
  res.cookies.set(cfg.cookie, state, { httpOnly: true, secure: true, sameSite: 'lax', path: cfg.cookiePath, maxAge: 600 });
  return res;
}

export async function finishConnect(request, cfg) {
  const url = new URL(request.url);
  const state = url.searchParams.get('state') || '';
  const clientId = state.split('.')[1];
  const back = (msg) => {
    const res = NextResponse.redirect(new URL(clientId ? `/clients/${clientId}?msg=${msg}` : '/clients', url.origin));
    res.cookies.delete({ name: cfg.cookie, path: cfg.cookiePath });
    return res;
  };

  const code = url.searchParams.get('code');
  if (url.searchParams.get('error')) {
    console.error(`${cfg.provider} auth error`, url.searchParams.get('error'), url.searchParams.get('error_description'));
    return back(`${cfg.provider}_error`);
  }
  if (!code || !state || state !== request.cookies.get(cfg.cookie)?.value) return back('expired');

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', url.origin));

  const { data: client } = await supabase.from('clients').select('id, firm_id').eq('id', clientId).maybeSingle();
  if (!client) return back(`${cfg.provider}_error`);

  try {
    const tokens = await cfg.exchange(code);
    const email = await cfg.getEmail(tokens.access_token);
    if (!email) throw new Error('No email address on account');

    const admin = createAdminClient();
    const { data: mailbox, error } = await admin
      .from('mailboxes')
      .upsert(
        { firm_id: client.firm_id, client_id: client.id, provider: cfg.provider, email, active: true },
        { onConflict: 'client_id,provider,email' }
      )
      .select('id')
      .single();
    if (error) throw new Error(error.message);

    await saveMailboxTokens({ firmId: client.firm_id, clientId: client.id, mailboxId: mailbox.id, provider: cfg.provider, tokens });
    await audit({ firmId: client.firm_id, userId: user.id, action: `${cfg.provider}.connected`, entity: 'mailbox', entityId: mailbox.id, details: { email } });
    return back(`${cfg.provider}_connected`);
  } catch (e) {
    console.error(`${cfg.provider} callback failed`, e);
    return back(`${cfg.provider}_error`);
  }
}
