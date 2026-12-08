import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { syncMailbox } from '@/lib/mail';
import { readPendingInvoices } from '@/lib/reader';

export const AUTO_FETCH_OPTIONS = [
  ['off', 'Off (manual only)'],
  ['15min', 'Every 15 minutes'],
  ['hourly', 'Every hour'],
];

// Slightly under the interval so a run a few seconds early still counts.
const INTERVAL_MS = { '15min': 14 * 60_000, hourly: 59 * 60_000 };
const FIRST_RUN_DAYS = 7; // first automatic run looks back a week
const OVERLAP_MS = 24 * 60 * 60_000; // look back a day before last fetch; seen emails are skipped by ID
const TIME_BUDGET_MS = 240_000;

// Called by the scheduler every 15 minutes. Fetches mailboxes that are due, then reads new invoices.
export async function runAutoFetch() {
  const started = Date.now();
  const admin = createAdminClient();
  const { data: mailboxes, error } = await admin
    .from('mailboxes')
    .select('id, firm_id, client_id, provider, email, auto_fetch, last_synced_at')
    .eq('active', true)
    .neq('auto_fetch', 'off');
  if (error) throw new Error(error.message);

  const now = Date.now();
  const due = (mailboxes || []).filter(
    (m) => !m.last_synced_at || now - new Date(m.last_synced_at).getTime() >= INTERVAL_MS[m.auto_fetch]
  );

  const summary = { due: due.length, fetched: 0, added: 0, read: 0, errors: 0 };
  const touched = new Map(); // firm -> Set(client)

  for (const m of due) {
    if (Date.now() - started > TIME_BUDGET_MS) break;
    const from = m.last_synced_at
      ? new Date(new Date(m.last_synced_at).getTime() - OVERLAP_MS)
      : new Date(now - FIRST_RUN_DAYS * 864e5);
    try {
      const r = await syncMailbox(m, { from: from.toISOString(), to: new Date().toISOString() });
      summary.fetched++;
      summary.added += r.added;
      await admin.from('mailboxes').update({ last_auto_error: r.lastError ? r.lastError.slice(0, 300) : null }).eq('id', m.id);
      if (r.added) {
        if (!touched.has(m.firm_id)) touched.set(m.firm_id, new Set());
        touched.get(m.firm_id).add(m.client_id);
      }
    } catch (e) {
      summary.errors++;
      await admin.from('mailboxes').update({ last_auto_error: e.message.slice(0, 300) }).eq('id', m.id);
    }
  }

  // Read what came in (AI), per client.
  for (const [firmId, clients] of touched) {
    for (const clientId of clients) {
      if (Date.now() - started > TIME_BUDGET_MS) break;
      try {
        const r = await readPendingInvoices({ firmId, clientId });
        summary.read += r.read;
      } catch (e) {
        summary.errors++;
      }
    }
  }
  return summary;
}
