import 'server-only';
import crypto from 'node:crypto';
import { APP_URL } from '@/lib/config';
import { createAdminClient } from '@/lib/supabase/admin';
import { encrypt, decrypt } from '@/lib/crypto';

const AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'offline_access Mail.Read User.Read';
export const OUTLOOK_REDIRECT_URI = `${APP_URL}/api/outlook/callback`;

function creds() {
  const id = process.env.BKI_MS_CLIENT_ID || process.env.MS_CLIENT_ID;
  const secret = process.env.BKI_MS_CLIENT_SECRET || process.env.MS_CLIENT_SECRET;
  if (!id || !secret) throw new Error('MS_CLIENT_ID / MS_CLIENT_SECRET not set in Vercel');
  return { id, secret };
}

export function outlookAuthorizeUrl(state) {
  const p = new URLSearchParams({
    client_id: creds().id,
    response_type: 'code',
    redirect_uri: OUTLOOK_REDIRECT_URI,
    response_mode: 'query',
    scope: SCOPE,
    state,
    prompt: 'select_account',
  });
  return `${AUTH_URL}?${p}`;
}

async function tokenRequest(body) {
  const { id, secret } = creds();
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, scope: SCOPE, ...body }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Microsoft token error ${res.status}: ${json.error_description || json.error || ''}`);
  return json;
}

export const exchangeOutlookCode = (code) =>
  tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: OUTLOOK_REDIRECT_URI });

export async function saveOutlookTokens({ firmId, clientId, mailboxId, tokens }) {
  const admin = createAdminClient();
  await admin.from('oauth_tokens').delete().eq('mailbox_id', mailboxId);
  const { error } = await admin.from('oauth_tokens').insert({
    firm_id: firmId,
    client_id: clientId,
    mailbox_id: mailboxId,
    provider: 'outlook',
    access_token_enc: encrypt(tokens.access_token),
    refresh_token_enc: encrypt(tokens.refresh_token),
    expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
  });
  if (error) throw new Error(error.message);
}

async function getAccessToken(mailbox) {
  const admin = createAdminClient();
  const { data: row } = await admin.from('oauth_tokens').select('*').eq('mailbox_id', mailbox.id).maybeSingle();
  if (!row) throw new Error(`Outlook not connected for ${mailbox.email}`);
  if (new Date(row.expires_at).getTime() - Date.now() > 120_000) return decrypt(row.access_token_enc);

  const tokens = await tokenRequest({ grant_type: 'refresh_token', refresh_token: decrypt(row.refresh_token_enc) });
  if (!tokens.refresh_token) tokens.refresh_token = decrypt(row.refresh_token_enc);
  await saveOutlookTokens({ firmId: row.firm_id, clientId: row.client_id, mailboxId: mailbox.id, tokens });
  return tokens.access_token;
}

export async function graph(accessToken, pathOrUrl) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${GRAPH}${pathOrUrl}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Graph ${res.status}: ${json?.error?.message || res.statusText}`);
  return json;
}

const isPdf = (a) =>
  a['@odata.type'] === '#microsoft.graph.fileAttachment' &&
  !a.isInline &&
  (a.contentType === 'application/pdf' || /\.pdf$/i.test(a.name || ''));

// Pull PDF attachments from a mailbox between two dates. Returns counts.
export async function syncMailbox(mailbox, { from, to, maxMessages = 150 }) {
  const admin = createAdminClient();
  const token = await getAccessToken(mailbox);
  const result = { messages: 0, added: 0, duplicates: 0, errors: 0 };

  const filter = [
    'hasAttachments eq true',
    `receivedDateTime ge ${new Date(from).toISOString()}`,
    `receivedDateTime le ${new Date(to).toISOString()}`,
  ].join(' and ');
  let next = `/me/messages?${new URLSearchParams({
    $filter: filter,
    $select: 'id,subject,from,receivedDateTime',
    $orderby: 'receivedDateTime desc',
    $top: '50',
  })}`;

  while (next && result.messages < maxMessages) {
    const page = await graph(token, next);
    next = page['@odata.nextLink'] || null;

    for (const msg of page.value || []) {
      if (result.messages >= maxMessages) break;
      result.messages++;
      try {
        const atts = await graph(token, `/me/messages/${msg.id}/attachments`);
        for (const a of (atts.value || []).filter(isPdf)) {
          const bytes = Buffer.from(a.contentBytes, 'base64');
          const hash = crypto.createHash('sha256').update(bytes).digest('hex');

          const { data: dupe } = await admin
            .from('invoices')
            .select('id')
            .eq('client_id', mailbox.client_id)
            .eq('file_hash', hash)
            .maybeSingle();
          if (dupe) {
            result.duplicates++;
            continue;
          }

          const path = `${mailbox.firm_id}/${mailbox.client_id}/${hash}.pdf`;
          const up = await admin.storage.from('invoices').upload(path, bytes, {
            contentType: 'application/pdf',
            upsert: true,
          });
          if (up.error) throw new Error(up.error.message);

          const { error } = await admin.from('invoices').insert({
            firm_id: mailbox.firm_id,
            client_id: mailbox.client_id,
            mailbox_id: mailbox.id,
            source: 'email',
            email_message_id: msg.id,
            email_from: msg.from?.emailAddress?.address || null,
            email_subject: msg.subject || null,
            email_received_at: msg.receivedDateTime,
            file_path: path,
            file_name: a.name,
            file_hash: hash,
            status: 'new',
          });
          if (error) {
            if (error.code === '23505') result.duplicates++;
            else throw new Error(error.message);
          } else result.added++;
        }
      } catch (e) {
        console.error('message sync failed', msg.id, e);
        result.errors++;
      }
    }
  }

  await admin.from('mailboxes').update({ last_synced_at: new Date().toISOString() }).eq('id', mailbox.id);
  return result;
}
