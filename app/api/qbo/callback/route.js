import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { exchangeCode, saveTokens, qboFetch } from '@/lib/qbo';
import { audit } from '@/lib/audit';
import { syncQboLists } from '@/lib/qboSync';

export async function GET(request) {
  const url = new URL(request.url);
  const back = (msg, clientId) => {
    const res = NextResponse.redirect(new URL(clientId ? `/clients/${clientId}?msg=${msg}` : `/clients?msg=${msg}`, url.origin));
    res.cookies.delete({ name: 'qbo_state', path: '/api/qbo' });
    return res;
  };

  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const realmId = url.searchParams.get('realmId');
  const saved = request.cookies.get('qbo_state')?.value;

  if (!code || !realmId || !state || state !== saved) return back('qbo_state');
  const target = state.split('.')[1]; // 'new' or a client id

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', url.origin));

  const { data: member } = await supabase
    .from('firm_members')
    .select('firm_id')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();
  if (!member) return NextResponse.redirect(new URL('/onboarding', url.origin));
  const firmId = member.firm_id;

  try {
    const tokens = await exchangeCode(code);

    let companyName = null;
    try {
      const info = await qboFetch(tokens.access_token, realmId, `companyinfo/${realmId}`);
      companyName = info?.CompanyInfo?.CompanyName || null;
    } catch (e) {
      console.error('companyinfo failed', e);
    }

    const admin = createAdminClient();
    let clientId;
    let created = false;

    if (target === 'new') {
      // Same QuickBooks company already added? Reuse it.
      const { data: existing } = await admin
        .from('clients')
        .select('id')
        .eq('firm_id', firmId)
        .eq('qbo_realm_id', realmId)
        .maybeSingle();
      if (existing) {
        clientId = existing.id;
      } else {
        const { data: inserted, error } = await admin
          .from('clients')
          .insert({ firm_id: firmId, name: companyName || `QuickBooks ${realmId}` })
          .select('id')
          .single();
        if (error) throw new Error(error.message);
        clientId = inserted.id;
        created = true;
      }
    } else {
      const { data: client } = await supabase.from('clients').select('id').eq('id', target).maybeSingle();
      if (!client) return back('qbo_error');
      clientId = client.id;
    }

    await saveTokens({ firmId, clientId, tokens });
    await admin
      .from('clients')
      .update({ qbo_realm_id: realmId, qbo_company_name: companyName, qbo_connected_at: new Date().toISOString() })
      .eq('id', clientId);

    // Pull suppliers, accounts and VAT codes straight away.
    try {
      await syncQboLists(clientId);
    } catch (e) {
      console.error('QBO list sync failed', e);
    }

    await audit({
      firmId,
      userId: user.id,
      action: created ? 'client.created_from_qbo' : 'qbo.connected',
      entity: 'client',
      entityId: clientId,
      details: { realmId, companyName },
    });
    return back(created ? 'qbo_added' : 'qbo_connected', clientId);
  } catch (e) {
    console.error('QBO callback failed', e);
    return back('qbo_error');
  }
}
