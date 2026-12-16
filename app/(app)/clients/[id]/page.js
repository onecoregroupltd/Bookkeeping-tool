import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { audit } from '@/lib/audit';
import { fetchForMailboxes } from '@/lib/mail';
import { readPendingInvoices } from '@/lib/reader';
import ConfirmButton from '../ConfirmButton';
import AutoFetchSelect from '../../AutoFetchSelect';
import { setAutoFetch, syncQboNow } from '../../actions';

export const maxDuration = 300;

const MESSAGES = {
  qbo_added: ['ok', 'Client added from QuickBooks ✓'],
  qbo_connected: ['ok', 'QuickBooks connected ✓'],
  gmail_connected: ['ok', 'Gmail connected ✓'],
  outlook_connected: ['ok', 'Outlook connected ✓'],
  gmail_error: ['error', 'Gmail connection failed. Please try again.'],
  outlook_error: ['error', 'Outlook connection failed. Please try again.'],
  gmail_setup: ['error', 'Google keys missing in Vercel (BKI_GOOGLE_CLIENT_ID / BKI_GOOGLE_CLIENT_SECRET).'],
  outlook_setup: ['error', 'Microsoft keys missing in Vercel (BKI_MS_CLIENT_ID / BKI_MS_CLIENT_SECRET).'],
  expired: ['error', 'Connection expired. Please try again.'],
  removed: ['ok', 'Email account removed.'],
  missing: ['error', 'Please pick both dates.'],
  nomailbox: ['error', 'Connect an email account first.'],
  qbo_synced: ['ok', 'Suppliers, accounts and VAT codes synced from QuickBooks ✓'],
  auto_saved: ['ok', 'Auto-fetch setting saved ✓'],
};

async function removeMailbox(formData) {
  'use server';
  const { supabase, firm, user } = await requireFirm();
  const id = String(formData.get('id'));
  const { data: m } = await supabase.from('mailboxes').select('id, client_id, email').eq('id', id).maybeSingle();
  if (!m) return;
  await supabase.from('mailboxes').delete().eq('id', m.id);
  await audit({ firmId: firm.id, userId: user.id, action: 'mailbox.removed', entity: 'mailbox', entityId: m.id, details: { email: m.email } });
  redirect(`/clients/${m.client_id}?msg=removed`);
}

async function deleteClient(formData) {
  'use server';
  const { supabase, firm, user } = await requireFirm();
  const id = String(formData.get('id'));
  const { data: c } = await supabase.from('clients').select('id, name').eq('id', id).maybeSingle();
  if (!c) return;
  const { error } = await supabase.from('clients').delete().eq('id', c.id);
  if (error) throw new Error(error.message);
  await audit({ firmId: firm.id, userId: user.id, action: 'client.deleted', entity: 'client', entityId: c.id, details: { name: c.name } });
  redirect('/clients?msg=deleted');
}

async function fetchNow(formData) {
  'use server';
  const { supabase, firm, user } = await requireFirm();
  const clientId = String(formData.get('client'));
  const from = String(formData.get('from') || '');
  const to = String(formData.get('to') || '');
  if (!from || !to) redirect(`/clients/${clientId}?msg=missing`);

  const { data: mailboxes } = await supabase
    .from('mailboxes')
    .select('id, firm_id, client_id, provider, email')
    .eq('client_id', clientId)
    .eq('active', true);
  if (!mailboxes?.length) redirect(`/clients/${clientId}?msg=nomailbox`);

  const t = await fetchForMailboxes(mailboxes, { from, to });
  let r = { read: 0, ready: 0, review: 0, errors: 0, lastError: null };
  try {
    r = await readPendingInvoices({ firmId: firm.id, clientId });
  } catch (e) {
    r.lastError = e.message;
  }
  t.errors += r.errors;
  if (r.lastError) t.lastError = r.lastError;
  await audit({ firmId: firm.id, userId: user.id, action: 'invoices.fetched', details: { clientId, from, to, ...t } });
  revalidatePath(`/clients/${clientId}`);
  redirect(`/clients/${clientId}?fetched=1&added=${t.added}&dupes=${t.duplicates}&read=${r.read}&ready=${r.ready}&errors=${t.errors}${t.lastError ? `&err=${encodeURIComponent(t.lastError)}` : ''}`);
}

const gbp = (n) => (n == null ? '—' : Number(n).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' }));
const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'Never');

export default async function ClientPage({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireFirm();

  const { data: client } = await supabase
    .from('clients')
    .select('id, name, qbo_realm_id, qbo_company_name, qbo_connected_at, qbo_synced_at, qbo_sync_error, mailboxes(id, provider, email, last_synced_at, auto_fetch, last_auto_error)')
    .eq('id', id)
    .maybeSingle();
  if (!client) notFound();

  const { data: invoices } = await supabase
    .from('invoices')
    .select('id, supplier_name, invoice_number, total_amount, status, file_name, email_received_at')
    .eq('client_id', id)
    .order('created_at', { ascending: false })
    .limit(10);

  const count = (table) =>
    supabase.from(table).select('qbo_id', { count: 'exact', head: true }).eq('client_id', id).eq('active', true);
  const [{ count: nVendors }, { count: nAccounts }, { count: nTax }] = client.qbo_realm_id
    ? await Promise.all([count('qbo_vendors'), count('qbo_accounts'), count('qbo_tax_codes')])
    : [{}, {}, {}];

  const m = sp?.err ? ['error', sp.err] : MESSAGES[sp?.msg];
  const msg = sp?.fetched
    ? [Number(sp.errors) ? 'error' : 'ok', `Fetched ${sp.added} new, ${sp.dupes} duplicates skipped. Read ${sp.read || 0} (${sp.ready || 0} ready)${Number(sp.errors) ? `, ${sp.errors} errors` : ''}.${sp.err ? ` Error: ${sp.err}` : ''}`]
    : m;

  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);

  return (
    <div className="stack">
      <div className="header" style={{ marginBottom: 0 }}>
        <div>
          <Link href="/clients" className="muted">← Clients</Link>
          <h1 style={{ marginTop: 6 }}>{client.name}</h1>
        </div>
        <ConfirmButton
          action={deleteClient}
          id={client.id}
          label="Delete client"
          confirmText={`Delete "${client.name}"?\n\nThis removes the client, its connections and its invoices from this app. Nothing is deleted in QuickBooks.`}
        />
      </div>

      {msg && <div className={`notice ${msg[0] === 'error' ? 'error' : ''}`}>{msg[1]}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 14 }}>
        {/* QuickBooks */}
        <div className="card stack">
          <h3 style={{ margin: 0 }}>QuickBooks</h3>
          {client.qbo_realm_id ? (
            <div>
              <span className="pill ok">✓ Connected</span>
              <p style={{ margin: '8px 0 0' }}>{client.qbo_company_name}</p>
              <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>Since {when(client.qbo_connected_at)}</p>
              <p style={{ margin: '10px 0 0', fontSize: 13 }}>
                <Link href={`/clients/${client.id}/suppliers`}>{nVendors || 0} suppliers</Link> ·{' '}
                <Link href={`/clients/${client.id}/suppliers?tab=accounts`}>{nAccounts || 0} accounts</Link> ·{' '}
                <Link href={`/clients/${client.id}/suppliers?tab=vat`}>{nTax || 0} VAT codes</Link>
              </p>
              <p className="muted" style={{ margin: '2px 0 0', fontSize: 12 }}>
                Last synced: {when(client.qbo_synced_at)} (auto every 12h)
              </p>
              {client.qbo_sync_error && (
                <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--bad)' }}>Last sync error: {client.qbo_sync_error}</p>
              )}
            </div>
          ) : (
            <span className="pill off">Not connected</span>
          )}
          <div className="row">
            {client.qbo_realm_id && (
              <form action={syncQboNow}>
                <input type="hidden" name="client" value={client.id} />
                <button className="btn small">↻ Sync from QuickBooks</button>
              </form>
            )}
            {client.qbo_realm_id && (
              <Link className="btn secondary small" href={`/clients/${client.id}/suppliers`}>Suppliers &amp; VAT defaults</Link>
            )}
            <a className="btn secondary small" href={`/api/qbo/connect?client=${client.id}`}>
              {client.qbo_realm_id ? 'Reconnect' : 'Connect QuickBooks'}
            </a>
          </div>
        </div>

        {/* Email accounts */}
        <div className="card stack">
          <h3 style={{ margin: 0 }}>Email accounts</h3>
          {!client.mailboxes?.length && <p className="muted" style={{ margin: 0 }}>None yet. Connect one or more below.</p>}
          {client.mailboxes?.map((mb) => (
            <div key={mb.id} className="row" style={{ justifyContent: 'space-between', borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
              <div>
                <strong>{mb.provider === 'gmail' ? '📧 Gmail' : '📨 Outlook'}</strong> · {mb.email}
                <div className="muted" style={{ fontSize: 12 }}>Last fetched: {when(mb.last_synced_at)}</div>
                {mb.last_auto_error && (
                  <div style={{ fontSize: 12, color: 'var(--bad)' }}>Auto-fetch error: {mb.last_auto_error}</div>
                )}
                <div style={{ marginTop: 6 }}>
                  <AutoFetchSelect action={setAutoFetch} id={mb.id} value={mb.auto_fetch} back={`/clients/${client.id}`} />
                </div>
              </div>
              <ConfirmButton action={removeMailbox} id={mb.id} label="Remove" small confirmText={`Remove ${mb.email}? Invoices already fetched stay.`} />
            </div>
          ))}
          <div className="row">
            <a className="btn secondary small" href={`/api/gmail/connect?client=${client.id}`}>+ Gmail</a>
            <a className="btn secondary small" href={`/api/outlook/connect?client=${client.id}`}>+ Outlook</a>
          </div>
        </div>
      </div>

      {/* Fetch */}
      <form action={fetchNow} className="card row">
        <input type="hidden" name="client" value={client.id} />
        <strong>Fetch invoices from email</strong>
        <input type="date" name="from" defaultValue={weekAgo} />
        <span className="muted">to</span>
        <input type="date" name="to" defaultValue={today} />
        <button className="btn">Fetch &amp; read</button>
      </form>

      {/* Recent invoices */}
      <div className="card" style={{ padding: 0 }}>
        <div className="row" style={{ justifyContent: 'space-between', padding: '14px 16px 0' }}>
          <h3 style={{ margin: 0 }}>Recent invoices</h3>
          <div className="row">
            <Link href={`/clients/${client.id}/suppliers?tab=activity`}>Activity</Link>
            <Link href={`/invoices?client=${client.id}`}>See all →</Link>
          </div>
        </div>
        {!invoices?.length ? (
          <div className="empty">No invoices yet.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Received</th>
                <th>Supplier</th>
                <th>Invoice no.</th>
                <th className="num">Total</th>
                <th>Status</th>
                <th>File</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td>{i.email_received_at ? new Date(i.email_received_at).toLocaleDateString('en-GB') : '—'}</td>
                  <td>{i.supplier_name || <span className="muted">Not read yet</span>}</td>
                  <td>{i.invoice_number || '—'}</td>
                  <td className="num">{gbp(i.total_amount)}</td>
                  <td><span className={`pill ${i.status}`}>{i.status === 'new' ? 'not read' : i.status.replace('_', ' ')}</span></td>
                  <td><a href={`/api/invoices/${i.id}/file`} target="_blank" rel="noreferrer">📄 {i.file_name || 'View'}</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
