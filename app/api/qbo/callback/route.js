import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { exchangeCode, saveTokens, qboFetch } from '@/lib/qbo';
import { audit } from '@/lib/audit';

export async function GET(request) {
  const url = new URL(request.url);
  const back = (msg) => {
    const res = NextResponse.redirect(new URL(`/clients?msg=${msg}`, url.origin));
    res.cookies.delete({ name: 'qbo_state', path: '/api/qbo' });
    return res;
  };

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const realmId = url.searchParams.get('realmId');
  const saved = request.cookies.get('qbo_state')?.value;

  if (!code || !realmId || !state || state !== saved) return back('qbo_state');
  const clientId = state.split('.')[1];

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', url.origin));

  const { data: client } = await supabase.from('clients').select('id, firm_id').eq('id', clientId).maybeSingle();
  if (!client) return back('qbo_error');

  try {
    const tokens = await exchangeCode(code);
    await saveTokens({ firmId: client.firm_id, clientId: client.id, tokens });

    let companyName = null;
    try {
      const info = await qboFetch(tokens.access_token, realmId, `companyinfo/${realmId}`);
      companyName = info?.CompanyInfo?.CompanyName || null;
    } catch (e) {
      console.error('companyinfo failed', e);
    }

    await createAdminClient()
      .from('clients')
      .update({ qbo_realm_id: realmId, qbo_company_name: companyName, qbo_connected_at: new Date().toISOString() })
      .eq('id', client.id);

    await audit({
      firmId: client.firm_id,
      userId: user.id,
      action: 'qbo.connected',
      entity: 'client',
      entityId: client.id,
      details: { realmId, companyName },
    });
    return back('qbo_connected');
  } catch (e) {
    console.error('QBO callback failed', e);
    return back('qbo_error');
  }
}
