import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { exchangeOutlookCode, saveOutlookTokens, graph } from '@/lib/outlook';
import { audit } from '@/lib/audit';

export async function GET(request) {
  const url = new URL(request.url);
  const back = (msg) => {
    const res = NextResponse.redirect(new URL(`/clients?msg=${msg}`, url.origin));
    res.cookies.delete({ name: 'ol_state', path: '/api/outlook' });
    return res;
  };

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  if (!code || !state || state !== request.cookies.get('ol_state')?.value) {
    if (url.searchParams.get('error')) console.error('Outlook auth error', url.searchParams.get('error_description'));
    return back(url.searchParams.get('error') ? 'ol_error' : 'qbo_state');
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', url.origin));

  const { data: client } = await supabase
    .from('clients')
    .select('id, firm_id')
    .eq('id', state.split('.')[1])
    .maybeSingle();
  if (!client) return back('ol_error');

  try {
    const tokens = await exchangeOutlookCode(code);
    const me = await graph(tokens.access_token, '/me?$select=mail,userPrincipalName');
    const email = (me.mail || me.userPrincipalName || '').toLowerCase();
    if (!email) throw new Error('No email on Microsoft account');

    const admin = createAdminClient();
    const { data: mailbox, error } = await admin
      .from('mailboxes')
      .upsert(
        { firm_id: client.firm_id, client_id: client.id, provider: 'outlook', email, active: true },
        { onConflict: 'client_id,provider,email' }
      )
      .select('id')
      .single();
    if (error) throw new Error(error.message);

    await saveOutlookTokens({ firmId: client.firm_id, clientId: client.id, mailboxId: mailbox.id, tokens });
    await audit({ firmId: client.firm_id, userId: user.id, action: 'outlook.connected', entity: 'mailbox', entityId: mailbox.id, details: { email } });
    return back('ol_connected');
  } catch (e) {
    console.error('Outlook callback failed', e);
    return back('ol_error');
  }
}
