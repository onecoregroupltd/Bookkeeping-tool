import 'server-only';
import { syncGmail } from '@/lib/gmail';
import { syncOutlook } from '@/lib/outlook';
import { mapPool } from '@/lib/pool';

export function syncMailbox(mailbox, opts) {
  if (mailbox.provider === 'gmail') return syncGmail(mailbox, opts);
  if (mailbox.provider === 'outlook') return syncOutlook(mailbox, opts);
  throw new Error(`Unknown provider ${mailbox.provider}`);
}

// Fetch for a list of mailboxes; returns totals.
export async function fetchForMailboxes(mailboxes, { from, to }) {
  const total = { added: 0, duplicates: 0, errors: 0, lastError: null };
  await mapPool(mailboxes, 3, async (m) => {
    try {
      const r = await syncMailbox(m, { from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` });
      total.added += r.added;
      total.duplicates += r.duplicates + (r.seen || 0);
      total.errors += r.errors;
      if (r.lastError) total.lastError = `${m.email}: ${r.lastError}`.slice(0, 200);
    } catch (e) {
      console.error('sync failed', m.email, e);
      total.errors++;
      total.lastError = `${m.email}: ${e.message}`.slice(0, 200);
    }
  });
  return total;
}
