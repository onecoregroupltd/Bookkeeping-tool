import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { audit } from '@/lib/audit';
import { fetchForMailboxes } from '@/lib/mail';
import { readPendingInvoices } from '@/lib/reader';
import ConfirmButton from '../ConfirmButton';
import Icon from '../../../Icon';
import SubmitButton from '../../../SubmitButton';
import LinkPending from '../../../LinkPending';
import ConnectLink from '../../../ConnectLink';
import AutoFetchSelect from '../../AutoFetchSelect';
import { setAutoFetch, syncQboNow } from '../../actions';

export const maxDuration = 300;

const MESSAGES = {
  qbo_added: ['ok', 'Client added from QuickBooks'],
  qbo_connected: ['ok', 'QuickBooks connected'],
  gmail_connected: ['ok', 'Gmail connected'],
  outlook_connected: ['ok', 'Outlook connected'],
  gmail_error: ['error', 'Gmail connection failed. Please try again.'],
  outlook_error: ['error', 'Outlook connection failed. Please try again.'],
  gmail_setup: ['error', 'Google keys missing in Vercel (BKI_GOOGLE_CLIENT_ID / BKI_GOOGLE_CLIENT_SECRET).'],
  outlook_setup: ['error', 'Microsoft keys missing in Vercel (BKI_MS_CLIENT_ID / BKI_MS_CLIENT_SECRET).'],
  expired: ['error', 'Connection expired. Please try again.'],
  removed: ['ok', 'Email account removed.'],
  missing: ['error', 'Please pick both dates.'],
  nomailbox: ['error', 'Connect an email account first.'],
  qbo_synced: ['ok', 'Suppliers, accounts and VAT codes synced from QuickBooks'],
  auto_saved: ['ok', 'Auto-fetch setting saved'],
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

  const count = (table) =>
    supabase.from(table).select('qbo_id', { count: 'exact', head: true }).eq('client_id', id).eq('active', true);

  const [{ data: client }, { data: invoices }, { count: nVendors }, { count: nAccounts }, { count: nTax }] = await Promise.all([
    supabase
      .from('clients')
      .select('id, name, qbo_realm_id, qbo_company_name, qbo_connected_at, qbo_synced_at, qbo_sync_error, mailboxes(id, provider, email, last_synced_at, auto_fetch, last_auto_error)')
      .eq('id', id)
      .maybeSingle(),
    supabase
      .from('invoices')
      .select('id, supplier_name, invoice_number, total_amount, status, file_name, email_received_at')
      .eq('client_id', id)
      .order('created_at', { ascending: false })
      .limit(10),
    count('qbo_vendors'),
    count('qbo_accounts'),
    count('qbo_tax_codes'),
  ]);
  if (!client) notFound();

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
          <Link href="/clients" className="back"><Icon name="arrowLeft" size={14} />Clients</Link>
          <h1>{client.name}</h1>
        </div>
        <div className="row">
          <Link className="btn secondary" href={`/invoices?client=${client.id}`}><Icon name="inbox" />Invoices<LinkPending /></Link>
          <ConfirmButton
            action={deleteClient}
            id={client.id}
            label="Delete client"
            confirmText={`Delete "${client.name}"?\n\nThis removes the client, its connections and its invoices from this app. Nothing is deleted in QuickBooks.`}
          />
        </div>
      </div>

      {msg && (
        <div className={`notice ${msg[0] === 'error' ? 'error' : ''}`}>
          <Icon name={msg[0] === 'error' ? 'alert' : 'check'} style={{ marginTop: 2 }} />
          <span>{msg[1]}</span>
        </div>
      )}

      <div className="grid-2">
        {/* QuickBooks */}
        <div className="card flush">
          <div className="card-head">
            <div className="row" style={{ gap: 10 }}>
              <div className="item-icon"><Icon name="book" /></div>
              <div>
                <h2>QuickBooks</h2>
                <p className="muted small-text">{client.qbo_realm_id ? client.qbo_company_name : 'Not connected yet'}</p>
              </div>
            </div>
            {client.qbo_realm_id ? <span className="pill ok">Connected</span> : <span className="pill off">Not connected</span>}
          </div>
          <div className="card-body stack">
            {client.qbo_realm_id && (
              <>
                <div className="stats" style={{ marginBottom: 0, gridTemplateColumns: 'repeat(3, 1fr)' }}>
                  <Link className="stat" href={`/clients/${client.id}/suppliers`}>
                    <div className="stat-label">Suppliers<LinkPending /></div>
                    <div className="stat-value" style={{ fontSize: 20 }}>{nVendors || 0}</div>
                  </Link>
                  <Link className="stat" href={`/clients/${client.id}/suppliers?tab=accounts`}>
                    <div className="stat-label">Accounts<LinkPending /></div>
                    <div className="stat-value" style={{ fontSize: 20 }}>{nAccounts || 0}</div>
                  </Link>
                  <Link className="stat" href={`/clients/${client.id}/suppliers?tab=vat`}>
                    <div className="stat-label">VAT codes<LinkPending /></div>
                    <div className="stat-value" style={{ fontSize: 20 }}>{nTax || 0}</div>
                  </Link>
                </div>
                <dl className="kv" style={{ margin: 0 }}>
                  <dt>Connected</dt><dd>{when(client.qbo_connected_at)}</dd>
                  <dt>Last synced</dt><dd>{when(client.qbo_synced_at)} <span className="muted">· auto every 12h</span></dd>
                </dl>
                {client.qbo_sync_error && (
                  <p className="small-text text-bad">Last sync error: {client.qbo_sync_error}</p>
                )}
              </>
            )}
            <div className="row">
              {client.qbo_realm_id && (
                <form action={syncQboNow}>
                  <input type="hidden" name="client" value={client.id} />
                  <SubmitButton className="btn small" icon={<Icon name="refresh" size={14} />} pendingLabel="Syncing…">Sync now</SubmitButton>
                </form>
              )}
              {client.qbo_realm_id && (
                <Link className="btn secondary small" href={`/clients/${client.id}/suppliers`}>Supplier defaults<LinkPending /></Link>
              )}
              <ConnectLink className={`btn small ${client.qbo_realm_id ? 'ghost' : ''}`} href={`/api/qbo/connect?client=${client.id}`} icon={<Icon name="link" size={14} />}>
                {client.qbo_realm_id ? 'Reconnect' : 'Connect QuickBooks'}
              </ConnectLink>
            </div>
          </div>
        </div>

        {/* Email accounts */}
        <div className="card flush">
          <div className="card-head">
            <div className="row" style={{ gap: 10 }}>
              <div className="item-icon"><Icon name="mail" /></div>
              <div>
                <h2>Email accounts</h2>
                <p className="muted small-text">Invoices are collected from these inboxes</p>
              </div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <ConnectLink className="btn secondary small" href={`/api/gmail/connect?client=${client.id}`} icon={<Icon name="plus" size={14} />}>Gmail</ConnectLink>
              <ConnectLink className="btn secondary small" href={`/api/outlook/connect?client=${client.id}`} icon={<Icon name="plus" size={14} />}>Outlook</ConnectLink>
            </div>
          </div>
          <div className="card-body">
            {!client.mailboxes?.length && <p className="muted">None yet. Connect Gmail or Outlook above.</p>}
            {client.mailboxes?.map((mb) => (
              <div key={mb.id} className="list-item">
                <div className="row" style={{ alignItems: 'flex-start', gap: 10, flexWrap: 'nowrap', minWidth: 0 }}>
                  <div style={{ minWidth: 0 }}>
                    <div className="cell-main">{mb.email}</div>
                    <div className="cell-sub">{mb.provider === 'gmail' ? 'Gmail' : 'Outlook'} · last fetched {when(mb.last_synced_at)}</div>
                    {mb.last_auto_error && <div className="cell-sub text-bad">Auto-fetch error: {mb.last_auto_error}</div>}
                    <div style={{ marginTop: 8 }}>
                      <AutoFetchSelect action={setAutoFetch} id={mb.id} value={mb.auto_fetch} back={`/clients/${client.id}`} />
                    </div>
                  </div>
                </div>
                <ConfirmButton action={removeMailbox} id={mb.id} label="Remove" small confirmText={`Remove ${mb.email}? Invoices already fetched stay.`} />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Fetch */}
      <form action={fetchNow} className="toolbar" style={{ marginBottom: 0, justifyContent: 'flex-start' }}>
        <input type="hidden" name="client" value={client.id} />
        <span className="toolbar-title"><Icon name="mail" />Fetch invoices from email</span>
        <input type="date" name="from" defaultValue={weekAgo} aria-label="From" />
        <span className="muted">to</span>
        <input type="date" name="to" defaultValue={today} aria-label="To" />
        <SubmitButton icon={<Icon name="download" />} pendingLabel="Fetching…">Fetch &amp; read</SubmitButton>
      </form>

      {/* Recent invoices */}
      <div className="card flush">
        <div className="card-head">
          <h2>Recent invoices</h2>
          <div className="row" style={{ gap: 4 }}>
            <Link className="btn ghost small" href={`/clients/${client.id}/suppliers?tab=activity`}><Icon name="activity" size={14} />Activity<LinkPending /></Link>
            <Link className="btn ghost small" href={`/invoices?client=${client.id}`}>See all<Icon name="chevronRight" size={14} /><LinkPending /></Link>
          </div>
        </div>
        {!invoices?.length ? (
          <div className="empty">
            <div className="empty-icon"><Icon name="inbox" size={20} /></div>
            <p className="empty-title">No invoices yet</p>
            <p>Connect an email account and fetch.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Received</th>
                  <th>Supplier</th>
                  <th className="num">Total</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => (
                  <tr key={i.id}>
                    <td className="muted">{i.email_received_at ? new Date(i.email_received_at).toLocaleDateString('en-GB') : '—'}</td>
                    <td>
                      <div className="cell-main">{i.supplier_name || <span className="muted">Not read yet</span>}</div>
                      {i.invoice_number && <div className="cell-sub">#{i.invoice_number}</div>}
                    </td>
                    <td className="num strong">{gbp(i.total_amount)}</td>
                    <td><span className={`pill ${i.status}`}>{i.status === 'new' ? 'not read' : i.status.replace('_', ' ')}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      <a className="icon-btn" href={`/api/invoices/${i.id}/file`} target="_blank" rel="noreferrer" title={i.file_name || 'View file'}>
                        <Icon name="file" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
