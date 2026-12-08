import 'server-only';
import crypto from 'node:crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { encrypt, decrypt } from '@/lib/crypto';

// ---- Mailbox tokens (shared by Gmail and Outlook) ----
export async function saveMailboxTokens({ firmId, clientId, mailboxId, provider, tokens, keepRefresh }) {
  const admin = createAdminClient();
  const refresh = tokens.refresh_token || keepRefresh;
  if (!refresh) throw new Error('No refresh token returned. Please remove and reconnect the email account.');
  await admin.from('oauth_tokens').delete().eq('mailbox_id', mailboxId);
  const { error } = await admin.from('oauth_tokens').insert({
    firm_id: firmId,
    client_id: clientId,
    mailbox_id: mailboxId,
    provider,
    access_token_enc: encrypt(tokens.access_token),
    refresh_token_enc: encrypt(refresh),
    expires_at: new Date(Date.now() + tokens.expires_in * 1000).toISOString(),
  });
  if (error) throw new Error(error.message);
}

// Returns a valid access token, calling refreshFn(refreshToken) when expired.
export async function getMailboxAccessToken(mailbox, refreshFn) {
  const admin = createAdminClient();
  const { data: row } = await admin.from('oauth_tokens').select('*').eq('mailbox_id', mailbox.id).maybeSingle();
  if (!row) throw new Error(`Email not connected for ${mailbox.email}`);
  if (new Date(row.expires_at).getTime() - Date.now() > 120_000) return decrypt(row.access_token_enc);

  const oldRefresh = decrypt(row.refresh_token_enc);
  const tokens = await refreshFn(oldRefresh);
  await saveMailboxTokens({
    firmId: row.firm_id,
    clientId: row.client_id,
    mailboxId: mailbox.id,
    provider: row.provider,
    tokens,
    keepRefresh: oldRefresh,
  });
  return tokens.access_token;
}

// ---- Store one PDF as a new invoice. Returns 'added' or 'duplicate'. ----
export async function storePdf({ mailbox, bytes, fileName, messageId, from, subject, receivedAt }) {
  const admin = createAdminClient();
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');

  const { data: dupe } = await admin
    .from('invoices')
    .select('id')
    .eq('client_id', mailbox.client_id)
    .eq('file_hash', hash)
    .maybeSingle();
  if (dupe) return 'duplicate';

  const path = `${mailbox.firm_id}/${mailbox.client_id}/${hash}.pdf`;
  const up = await admin.storage.from('invoices').upload(path, bytes, { contentType: 'application/pdf', upsert: true });
  if (up.error) throw new Error(up.error.message);

  const { error } = await admin.from('invoices').insert({
    firm_id: mailbox.firm_id,
    client_id: mailbox.client_id,
    mailbox_id: mailbox.id,
    source: 'email',
    email_message_id: messageId,
    email_from: from || null,
    email_subject: subject || null,
    email_received_at: receivedAt || null,
    file_path: path,
    file_name: fileName || null,
    file_hash: hash,
    status: 'new',
  });
  if (error) {
    if (error.code === '23505') return 'duplicate';
    throw new Error(error.message);
  }
  return 'added';
}

export async function markSynced(mailboxId) {
  await createAdminClient().from('mailboxes').update({ last_synced_at: new Date().toISOString() }).eq('id', mailboxId);
}

// ---- Email IDs we've already processed (Gmail/Outlook give each email a permanent ID) ----
export async function seenMessageIds(mailboxId, ids) {
  if (!ids.length) return new Set();
  const { data } = await createAdminClient()
    .from('processed_messages')
    .select('message_id')
    .eq('mailbox_id', mailboxId)
    .in('message_id', ids);
  return new Set((data || []).map((r) => r.message_id));
}

export async function markMessageProcessed(mailbox, messageId, pdfs) {
  await createAdminClient()
    .from('processed_messages')
    .upsert({ mailbox_id: mailbox.id, message_id: messageId, firm_id: mailbox.firm_id, pdfs }, { onConflict: 'mailbox_id,message_id' });
}
