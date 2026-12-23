import 'server-only';
import { APP_URL } from '@/lib/config';
import { getMailboxAccessToken, storePdf, markSynced, seenMessageIds, markMessageProcessed } from '@/lib/ingest';
import { mapPool } from '@/lib/pool';

const AUTH_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize';
const TOKEN_URL = 'https://login.microsoftonline.com/common/oauth2/v2.0/token';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const SCOPE = 'offline_access Mail.Read User.Read';
export const OUTLOOK_REDIRECT_URI = `${APP_URL}/api/outlook/callback`;

function creds() {
  const id = process.env.BKI_MS_CLIENT_ID || process.env.MS_CLIENT_ID;
  const secret = process.env.BKI_MS_CLIENT_SECRET || process.env.MS_CLIENT_SECRET;
  if (!id || !secret) throw new Error('BKI_MS_CLIENT_ID / BKI_MS_CLIENT_SECRET not set in Vercel');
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

const refresh = (refresh_token) => tokenRequest({ grant_type: 'refresh_token', refresh_token });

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

export async function syncOutlook(mailbox, { from, to, maxMessages = 150 }) {
  const token = await getMailboxAccessToken(mailbox, refresh);
  const result = { messages: 0, added: 0, duplicates: 0, seen: 0, errors: 0 };

  // Graph rule: the $orderby field must come first in $filter.
  const filter = [
    `receivedDateTime ge ${new Date(from).toISOString()}`,
    `receivedDateTime le ${new Date(to).toISOString()}`,
    'hasAttachments eq true',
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
    const seen = await seenMessageIds(mailbox.id, (page.value || []).map((m) => m.id));
    const unseen = (page.value || []).filter((msg) => !seen.has(msg.id));
    result.seen += (page.value || []).length - unseen.length;
    const todo = unseen.slice(0, maxMessages - result.messages);
    result.messages += todo.length;
    await mapPool(todo, 4, async (msg) => {
      try {
        const atts = await graph(token, `/me/messages/${msg.id}/attachments`);
        const pdfs = (atts.value || []).filter(isPdf);
        for (const a of pdfs) {
          const r = await storePdf({
            mailbox,
            bytes: Buffer.from(a.contentBytes, 'base64'),
            fileName: a.name,
            messageId: msg.id,
            from: msg.from?.emailAddress?.address,
            subject: msg.subject,
            receivedAt: msg.receivedDateTime,
          });
          r === 'added' ? result.added++ : result.duplicates++;
        }
        await markMessageProcessed(mailbox, msg.id, pdfs.length);
      } catch (e) {
        console.error('outlook message failed', msg.id, e);
        result.lastError = e.message;
        result.errors++;
      }
    });
  }
  await markSynced(mailbox.id);
  return result;
}
