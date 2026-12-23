import 'server-only';
import { APP_URL } from '@/lib/config';
import { getMailboxAccessToken, storePdf, markSynced, seenMessageIds, markMessageProcessed } from '@/lib/ingest';
import { mapPool } from '@/lib/pool';

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const SCOPE = 'openid email https://www.googleapis.com/auth/gmail.readonly';
export const GMAIL_REDIRECT_URI = `${APP_URL}/api/gmail/callback`;

function creds() {
  const id = process.env.BKI_GOOGLE_CLIENT_ID;
  const secret = process.env.BKI_GOOGLE_CLIENT_SECRET;
  if (!id || !secret) throw new Error('BKI_GOOGLE_CLIENT_ID / BKI_GOOGLE_CLIENT_SECRET not set in Vercel');
  return { id, secret };
}

export function gmailAuthorizeUrl(state) {
  const p = new URLSearchParams({
    client_id: creds().id,
    response_type: 'code',
    redirect_uri: GMAIL_REDIRECT_URI,
    scope: SCOPE,
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
    state,
  });
  return `${AUTH_URL}?${p}`;
}

async function tokenRequest(body) {
  const { id, secret } = creds();
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: id, client_secret: secret, ...body }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google token error ${res.status}: ${json.error_description || json.error || ''}`);
  return json;
}

export const exchangeGmailCode = (code) =>
  tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: GMAIL_REDIRECT_URI });

const refresh = (refresh_token) => tokenRequest({ grant_type: 'refresh_token', refresh_token });

export async function gapi(token, path) {
  const res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gmail ${res.status}: ${json?.error?.message || res.statusText}`);
  return json;
}

export async function gmailUserEmail(token) {
  const info = await gapi(token, 'https://openidconnect.googleapis.com/v1/userinfo');
  return (info.email || '').toLowerCase();
}

function pdfParts(part, out = []) {
  if (!part) return out;
  if (part.filename && part.body?.attachmentId && (part.mimeType === 'application/pdf' || /\.pdf$/i.test(part.filename))) {
    out.push(part);
  }
  (part.parts || []).forEach((p) => pdfParts(p, out));
  return out;
}

const header = (msg, name) =>
  msg.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value || null;

const fromAddress = (v) => (v?.match(/<([^>]+)>/)?.[1] || v || '').trim().toLowerCase() || null;

export async function syncGmail(mailbox, { from, to, maxMessages = 150 }) {
  const token = await getMailboxAccessToken(mailbox, refresh);
  const result = { messages: 0, added: 0, duplicates: 0, seen: 0, errors: 0 };

  const after = Math.floor(new Date(from).getTime() / 1000);
  const before = Math.floor(new Date(to).getTime() / 1000) + 1;
  const q = `has:attachment filename:pdf after:${after} before:${before}`;

  let pageToken = null;
  do {
    const params = new URLSearchParams({ q, maxResults: '50' });
    if (pageToken) params.set('pageToken', pageToken);
    const list = await gapi(token, `/messages?${params}`);
    pageToken = list.nextPageToken || null;

    const ids = (list.messages || []).map((m) => m.id);
    const seen = await seenMessageIds(mailbox.id, ids);
    const unseen = ids.filter((id) => !seen.has(id));
    result.seen += ids.length - unseen.length;
    const todo = unseen.slice(0, maxMessages - result.messages);
    result.messages += todo.length;
    await mapPool(todo, 4, async (id) => {
      try {
        const msg = await gapi(token, `/messages/${id}?format=full`);
        const parts = pdfParts(msg.payload);
        for (const part of parts) {
          const att = await gapi(token, `/messages/${id}/attachments/${part.body.attachmentId}`);
          const r = await storePdf({
            mailbox,
            bytes: Buffer.from(att.data, 'base64url'),
            fileName: part.filename,
            messageId: id,
            from: fromAddress(header(msg, 'From')),
            subject: header(msg, 'Subject'),
            receivedAt: new Date(Number(msg.internalDate)).toISOString(),
          });
          r === 'added' ? result.added++ : result.duplicates++;
        }
        await markMessageProcessed(mailbox, id, parts.length);
      } catch (e) {
        console.error('gmail message failed', id, e);
        result.lastError = e.message;
        result.errors++;
      }
    });
  } while (pageToken && result.messages < maxMessages);

  await markSynced(mailbox.id);
  return result;
}
