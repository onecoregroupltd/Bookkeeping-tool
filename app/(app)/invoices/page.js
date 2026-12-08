import Link from 'next/link';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { fetchForMailboxes } from '@/lib/mail';
import { readPendingInvoices } from '@/lib/reader';
import { audit } from '@/lib/audit';
import { createSupplierFromInvoice } from '../actions';
import ConfirmSubmit from '../ConfirmSubmit';

export const maxDuration = 300;

const qs = (o) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');

async function fetchInvoices(formData) {
  'use server';
  const { supabase, firm, user } = await requireFirm();
  const clientId = String(formData.get('client') || '');
  const from = String(formData.get('from') || '');
  const to = String(formData.get('to') || '');
  if (!from || !to) redirect('/invoices?msg=missing');

  let q = supabase.from('mailboxes').select('id, firm_id, client_id, provider, email').eq('firm_id', firm.id).eq('active', true);
  if (clientId) q = q.eq('client_id', clientId);
  const { data: mailboxes } = await q;
  if (!mailboxes?.length) redirect('/invoices?msg=nomailbox');

  const t = await fetchForMailboxes(mailboxes, { from, to });
  let r = { read: 0, ready: 0, review: 0, errors: 0, lastError: null };
  try {
    r = await readPendingInvoices({ firmId: firm.id, clientId: clientId || null });
  } catch (e) {
    r.lastError = e.message;
  }
  await audit({ firmId: firm.id, userId: user.id, action: 'invoices.fetched', details: { clientId, from, to, ...t, read: r.read } });
  revalidatePath('/invoices');
  redirect(
    `/invoices?${qs({
      client: clientId,
      done: 'fetch',
      added: t.added,
      dupes: t.duplicates,
      read: r.read,
      ready: r.ready,
      review: r.review,
      errors: t.errors + r.errors,
      err: r.lastError || t.lastError,
    })}`
  );
}

async function readNow(formData) {
  'use server';
  const { firm, user } = await requireFirm();
  const clientId = String(formData.get('client') || '') || null;
  const retry = formData.get('retry') === '1';
  if (retry) {
    const { supabase } = await requireFirm();
    let q = supabase.from('invoices').update({ status: 'new', error: null }).eq('firm_id', firm.id).eq('status', 'error');
    if (clientId) q = q.eq('client_id', clientId);
    await q;
  }
  let r;
  try {
    r = await readPendingInvoices({ firmId: firm.id, clientId });
  } catch (e) {
    redirect(`/invoices?${qs({ client: clientId, err: e.message })}`);
  }
  await audit({ firmId: firm.id, userId: user.id, action: 'invoices.read', details: { clientId, ...r } });
  revalidatePath('/invoices');
  redirect(
    `/invoices?${qs({ client: clientId, done: 'read', read: r.read, ready: r.ready, review: r.review, errors: r.errors, err: r.lastError })}`
  );
}

const STATUSES = [
  ['all', 'All'],
  ['ready', 'Ready'],
  ['needs_review', 'Needs review'],
  ['new', 'Not read'],
  ['posted', 'Posted'],
  ['duplicate', 'Duplicate'],
  ['rejected', 'Rejected'],
  ['error', 'Error'],
];

const FLAG_LABELS = {
  vat_mismatch: 'Net + VAT ≠ total',
  no_total: 'No total',
  no_invoice_number: 'No invoice no.',
  foreign_currency: 'Foreign currency',
  reverse_charge: 'Reverse charge',
  new_supplier: 'New supplier',
  supplier_fuzzy_match: 'Supplier: check match',
  no_coding: 'No account/VAT',
  credit_note: 'Credit note',
  not_invoice: 'Not an invoice?',
  qbo_not_connected: 'QBO not connected',
  qbo_lookup_failed: 'QBO lookup failed',
};

const STATUS_LABELS = { new: 'not read', needs_review: 'needs review' };

const money = (n, cur = 'GBP') =>
  n == null ? '—' : Number(n).toLocaleString('en-GB', { style: 'currency', currency: cur || 'GBP' });
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');

export default async function InvoicesPage({ searchParams }) {
  const { supabase, firm } = await requireFirm();
  const sp = await searchParams;
  const status = sp?.status || 'all';
  const clientId = sp?.client || '';

  const { data: clients } = await supabase.from('clients').select('id, name').eq('firm_id', firm.id).order('name');

  let q = supabase
    .from('invoices')
    .select(
      'id, supplier_name, invoice_number, invoice_date, currency, net_amount, vat_amount, total_amount, status, confidence, flags, extracted, error, file_name, clients(name)'
    )
    .eq('firm_id', firm.id)
    .order('created_at', { ascending: false })
    .limit(200);
  if (status !== 'all') q = q.eq('status', status);
  if (clientId) q = q.eq('client_id', clientId);
  const { data: invoices, error } = await q;

  let cq = supabase.from('invoices').select('status').eq('firm_id', firm.id);
  if (clientId) cq = cq.eq('client_id', clientId);
  const { data: allStatuses } = await cq;
  const counts = {};
  (allStatuses || []).forEach((r) => (counts[r.status] = (counts[r.status] || 0) + 1));

  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);

  let msg = null;
  if (sp?.done === 'fetch')
    msg = [
      Number(sp.errors) ? 'error' : 'ok',
      `Fetched ${sp.added} new (${sp.dupes} duplicates skipped). Read ${sp.read}: ${sp.ready} ready, ${sp.review} need review.${
        Number(sp.errors) ? ` ${sp.errors} errors.` : ''
      }${sp.err ? ` ${sp.err}` : ''}`,
    ];
  else if (sp?.done === 'read')
    msg = [
      Number(sp.errors) ? 'error' : 'ok',
      `Read ${sp.read}: ${sp.ready} ready, ${sp.review} need review.${Number(sp.errors) ? ` ${sp.errors} errors.` : ''}${sp.err ? ` ${sp.err}` : ''}`,
    ];
  else if (sp?.err) msg = ['error', sp.err];
  else if (sp?.msg === 'supplier_created') msg = ['ok', `Supplier created in QuickBooks ✓ and linked to ${sp.n || 1} invoice(s).`];
  else if (sp?.msg === 'supplier_linked') msg = ['ok', `Supplier already existed in QuickBooks, linked to ${sp.n || 1} invoice(s) ✓`];
  else if (sp?.msg === 'missing') msg = ['error', 'Please pick both dates.'];
  else if (sp?.msg === 'nomailbox') msg = ['error', 'No email account connected for that client yet. Add one on the client page.'];

  const link = (s) => `/invoices?${qs({ status: s, client: clientId })}`;

  return (
    <>
      <div className="header">
        <div>
          <h1>Invoices</h1>
          <p className="muted">Supplier invoices collected from client emails.</p>
        </div>
        <form className="row" action="/invoices">
          <input type="hidden" name="status" value={status} />
          <select name="client" defaultValue={clientId}>
            <option value="">All clients</option>
            {clients?.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <button className="btn secondary">Filter</button>
        </form>
      </div>

      <div className="row" style={{ marginBottom: 14, alignItems: 'stretch' }}>
        <form action={fetchInvoices} className="card row" style={{ flex: 1 }}>
          <strong>Fetch from email</strong>
          <select name="client" defaultValue={clientId}>
            <option value="">All clients</option>
            {clients?.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <input type="date" name="from" defaultValue={weekAgo} />
          <span className="muted">to</span>
          <input type="date" name="to" defaultValue={today} />
          <button className="btn">Fetch &amp; read</button>
        </form>
        {(counts.new > 0 || counts.error > 0) && (
          <div className="card row">
            {counts.new > 0 && (
              <form action={readNow}>
                <input type="hidden" name="client" value={clientId} />
                <button className="btn secondary">🤖 Read {counts.new} unread</button>
              </form>
            )}
            {counts.error > 0 && (
              <form action={readNow}>
                <input type="hidden" name="client" value={clientId} />
                <input type="hidden" name="retry" value="1" />
                <button className="btn secondary">↻ Retry {counts.error} errors</button>
              </form>
            )}
          </div>
        )}
      </div>

      {msg && <div className={`notice ${msg[0] === 'error' ? 'error' : ''}`} style={{ marginBottom: 14 }}>{msg[1]}</div>}
      {error && <div className="notice error">{error.message}</div>}

      <div className="tabs">
        {STATUSES.map(([key, label]) => {
          const n = key === 'all' ? (allStatuses || []).length : counts[key] || 0;
          return (
            <Link key={key} href={link(key)} className={status === key ? 'active' : ''}>
              {label} {n ? <span className="muted">({n})</span> : null}
            </Link>
          );
        })}
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        {!invoices?.length ? (
          <div className="empty">
            <p style={{ fontSize: 28, margin: 0 }}>📭</p>
            <p>No invoices here.</p>
            {!clients?.length && (
              <p>
                Start by <Link href="/clients">adding a client</Link>.
              </p>
            )}
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Client</th>
                <th>Supplier</th>
                <th>Invoice no.</th>
                <th>Date</th>
                <th className="num">Net</th>
                <th className="num">VAT</th>
                <th className="num">Total</th>
                <th>Account / VAT code</th>
                <th>Status</th>
                <th>File</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td>{i.clients?.name}</td>
                  <td>
                    {i.supplier_name || <span className="muted">—</span>}
                    {i.extracted?.supplier_name_on_invoice &&
                      i.extracted.supplier_name_on_invoice !== i.supplier_name && (
                        <div className="muted" style={{ fontSize: 12 }}>on invoice: {i.extracted.supplier_name_on_invoice}</div>
                      )}
                    {i.flags?.includes('new_supplier') && i.supplier_name && (
                      <div style={{ marginTop: 4 }}>
                        <ConfirmSubmit
                          action={createSupplierFromInvoice}
                          fields={{ id: i.id, back: `/invoices?${qs({ status, client: clientId })}` }}
                          label="+ Create supplier"
                          confirmText={`Create "${i.extracted?.supplier_name_on_invoice || i.supplier_name}" as a new supplier in ${i.clients?.name || 'QuickBooks'}?\n\nIf a supplier with this exact name already exists, it will be linked instead.`}
                        />
                      </div>
                    )}
                  </td>
                  <td>{i.invoice_number || '—'}</td>
                  <td>{date(i.invoice_date)}</td>
                  <td className="num">{money(i.net_amount, i.currency)}</td>
                  <td className="num">{money(i.vat_amount, i.currency)}</td>
                  <td className="num"><strong>{money(i.total_amount, i.currency)}</strong></td>
                  <td style={{ fontSize: 12 }}>
                    {i.extracted?.account_name || <span className="muted">—</span>}
                    <div className="muted">{i.extracted?.tax_code_name || ''}</div>
                  </td>
                  <td style={{ whiteSpace: 'normal', minWidth: 140 }}>
                    <span className={`pill ${i.status}`}>{STATUS_LABELS[i.status] || i.status}</span>
                    {i.confidence != null && i.status !== 'new' && (
                      <span className="muted" style={{ fontSize: 12, marginLeft: 6 }}>{Math.round(i.confidence * 100)}%</span>
                    )}
                    {!!i.flags?.length && (
                      <div style={{ marginTop: 4, display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        {i.flags.map((f) => (
                          <span key={f} className="pill needs_review" style={{ fontSize: 11, fontWeight: 500 }}>
                            {FLAG_LABELS[f] || f}
                          </span>
                        ))}
                      </div>
                    )}
                    {i.status === 'error' && i.error && (
                      <div className="muted" style={{ fontSize: 11, marginTop: 4, maxWidth: 220 }}>{i.error.slice(0, 120)}</div>
                    )}
                  </td>
                  <td>
                    <a href={`/api/invoices/${i.id}/file`} target="_blank" rel="noreferrer">📄 {i.file_name || 'View'}</a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
