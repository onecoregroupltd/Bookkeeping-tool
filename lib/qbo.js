import 'server-only';
import { APP_URL, QBO_API_BASE } from '@/lib/config';
import { createAdminClient } from '@/lib/supabase/admin';
import { encrypt, decrypt } from '@/lib/crypto';

const AUTH_URL = 'https://appcenter.intuit.com/connect/oauth2';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
export const QBO_REDIRECT_URI = `${APP_URL}/api/qbo/callback`;
const MINOR_VERSION = 75;

function creds() {
  const id = process.env.QBO_CLIENT_ID;
  const secret = process.env.QBO_CLIENT_SECRET;
  if (!id || !secret) throw new Error('QBO_CLIENT_ID / QBO_CLIENT_SECRET not set in Vercel');
  return { id, secret, basic: Buffer.from(`${id}:${secret}`).toString('base64') };
}

export function qboAuthorizeUrl(state) {
  const p = new URLSearchParams({
    client_id: creds().id,
    response_type: 'code',
    scope: 'com.intuit.quickbooks.accounting',
    redirect_uri: QBO_REDIRECT_URI,
    state,
  });
  return `${AUTH_URL}?${p}`;
}

async function tokenRequest(body) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${creds().basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: new URLSearchParams(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`QBO token error ${res.status}: ${json.error || ''}`);
  return json;
}

export const exchangeCode = (code) =>
  tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: QBO_REDIRECT_URI });

export async function saveTokens({ firmId, clientId, tokens }) {
  const admin = createAdminClient();
  const now = Date.now();
  await admin.from('oauth_tokens').delete().eq('client_id', clientId).eq('provider', 'qbo').is('mailbox_id', null);
  const { error } = await admin.from('oauth_tokens').insert({
    firm_id: firmId,
    client_id: clientId,
    provider: 'qbo',
    access_token_enc: encrypt(tokens.access_token),
    refresh_token_enc: encrypt(tokens.refresh_token),
    expires_at: new Date(now + tokens.expires_in * 1000).toISOString(),
    refresh_expires_at: tokens.x_refresh_token_expires_in
      ? new Date(now + tokens.x_refresh_token_expires_in * 1000).toISOString()
      : null,
  });
  if (error) throw new Error(error.message);
}

// Returns a valid access token for a client, refreshing if needed.
export async function getAccessToken(clientId) {
  const admin = createAdminClient();
  const { data: row } = await admin
    .from('oauth_tokens')
    .select('*')
    .eq('client_id', clientId)
    .eq('provider', 'qbo')
    .is('mailbox_id', null)
    .maybeSingle();
  if (!row) throw new Error('QuickBooks not connected for this client');

  if (new Date(row.expires_at).getTime() - Date.now() > 120_000) return decrypt(row.access_token_enc);

  const tokens = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(row.refresh_token_enc) });
  await saveTokens({ firmId: row.firm_id, clientId, tokens });
  return tokens.access_token;
}

export async function qboFetch(accessToken, realmId, path, init = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`${QBO_API_BASE}/v3/company/${realmId}/${path}${sep}minorversion=${MINOR_VERSION}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = json?.Fault?.Error?.[0]?.Detail || json?.Fault?.Error?.[0]?.Message || res.statusText;
    throw new Error(`QBO ${res.status}: ${detail}`);
  }
  return json;
}
