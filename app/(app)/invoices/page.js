import Link from 'next/link';
import Form from 'next/form';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { fetchForMailboxes } from '@/lib/mail';
import { readPendingInvoices } from '@/lib/reader';
import { audit } from '@/lib/audit';
import { createSupplierFromInvoice } from '../actions';
import ConfirmSubmit from '../ConfirmSubmit';
import AutoSubmitSelect from '../AutoSubmitSelect';
import Icon from '../../Icon';
import SubmitButton from '../../SubmitButton';
import LinkPending from '../../LinkPending';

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

  let cq = supabase.from('invoices').select('status').eq('firm_id', firm.id);
  if (clientId) cq = cq.eq('client_id', clientId);

  const [{ data: clients }, { data: invoices, error }, { data: allStatuses }] = await Promise.all([
    supabase.from('clients').select('id, name').eq('firm_id', firm.id).order('name'),
    q,
    cq,
  ]);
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
  else if (sp?.msg === 'supplier_created') msg = ['ok', `Supplier created in QuickBooks and linked to ${sp.n || 1} invoice(s).`];
  else if (sp?.msg === 'supplier_linked') msg = ['ok', `Supplier already existed in QuickBooks, linked to ${sp.n || 1} invoice(s).`];
  else if (sp?.msg === 'missing') msg = ['error', 'Please pick both dates.'];
  else if (sp?.msg === 'nomailbox') msg = ['error', 'No email account connected for that client yet. Add one on the client page.'];

  const link = (s) => `/invoices?${qs({ status: s, client: clientId })}`;
  const total = (allStatuses || []).length;
  const showClient = !clientId;
  const STATS = [
    ['ready', 'Ready to post', 'var(--ok)'],
    ['needs_review', 'Needs review', 'var(--warn)'],
    ['new', 'Not read yet', 'var(--accent)'],
    ['error', 'Errors', 'var(--bad)'],
  ];

  return (
    <>
      <div className="header">
        <div>
          <h1>Invoices</h1>
          <p className="muted">Supplier invoices collected from client emails.</p>
        </div>
        <Form className="row" action="/invoices">
          <input type="hidden" name="status" value={status} />
          <AutoSubmitSelect key={clientId} name="client" defaultValue={clientId} aria-label="Client">
            <option value="">All clients</option>
            {clients?.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </AutoSubmitSelect>
          <noscript><button className="btn secondary">Filter</button></noscript>
        </Form>
      </div>

      {msg && (
        <div className={`notice ${msg[0] === 'error' ? 'error' : ''}`}>
          <Icon name={msg[0] === 'error' ? 'alert' : 'check'} style={{ marginTop: 2 }} />
          <span>{msg[1]}</span>
        </div>
      )}
      {error && <div className="notice error"><Icon name="alert" style={{ marginTop: 2 }} />{error.message}</div>}

      <div className="stats">
        {STATS.map(([key, label, color]) => (
          <Link key={key} href={link(key)} className="stat" style={status === key ? { borderColor: color } : undefined}>
            <div className="stat-label"><span className="dot" style={{ background: color }} />{label}<LinkPending /></div>
            <div className="stat-value">{counts[key] || 0}</div>
          </Link>
        ))}
      </div>

      <div className="toolbar">
        <form action={fetchInvoices} className="row">
          <input type="hidden" name="client" value={clientId} />
          <span className="toolbar-title"><Icon name="mail" />Fetch from email</span>
          <input type="date" name="from" defaultValue={weekAgo} aria-label="From" />
          <span className="muted">to</span>
          <input type="date" name="to" defaultValue={today} aria-label="To" />
          <SubmitButton icon={<Icon name="download" />} pendingLabel="Fetching…">Fetch &amp; read</SubmitButton>
          <span className="muted small-text">
            {clientId ? `for ${clients?.find((c) => c.id === clientId)?.name || 'this client'}` : 'for all clients'}
          </span>
        </form>
        {(counts.new > 0 || counts.error > 0) && (
          <div className="row">
            {counts.new > 0 && (
              <form action={readNow}>
                <input type="hidden" name="client" value={clientId} />
                <SubmitButton className="btn secondary" icon={<Icon name="sparkles" />} pendingLabel="Reading…">Read {counts.new} unread</SubmitButton>
              </form>
            )}
            {counts.error > 0 && (
              <form action={readNow}>
                <input type="hidden" name="client" value={clientId} />
                <input type="hidden" name="retry" value="1" />
                <SubmitButton className="btn secondary" icon={<Icon name="refresh" />} pendingLabel="Retrying…">Retry {counts.error} failed</SubmitButton>
              </form>
            )}
          </div>
        )}
      </div>

      <div className="tabs">
        {STATUSES.map(([key, label]) => {
          const n = key === 'all' ? total : counts[key] || 0;
          return (
            <Link key={key} href={link(key)} className={status === key ? 'active' : ''}>
              {label}
              {n ? <span className="count">{n}</span> : null}
              <LinkPending />
            </Link>
          );
        })}
      </div>

      <div className="card flush">
        {!invoices?.length ? (
          <div className="empty">
            <div className="empty-icon"><Icon name="inbox" size={20} /></div>
            <p className="empty-title">No invoices here</p>
            {!clients?.length ? (
              <p>Start by <Link href="/clients">adding a client</Link>.</p>
            ) : (
              <p>Fetch from email above, or pick another tab.</p>
            )}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Supplier</th>
                  {showClient && <th>Client</th>}
                  <th>Date</th>
                  <th className="num">Net</th>
                  <th className="num">VAT</th>
                  <th className="num">Total</th>
                  <th>Account / VAT code</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((i) => {
                  const flags = i.flags || [];
                  return (
                    <tr key={i.id}>
                      <td className="wrap" style={{ minWidth: 200 }}>
                        <div className="cell-main">{i.supplier_name || <span className="muted">Unknown supplier</span>}</div>
                        <div className="cell-sub">
                          {i.invoice_number ? `#${i.invoice_number}` : 'No invoice no.'}
                          {i.extracted?.supplier_name_on_invoice &&
                            i.extracted.supplier_name_on_invoice !== i.supplier_name &&
                            ` · on invoice: ${i.extracted.supplier_name_on_invoice}`}
                        </div>
                        {flags.includes('new_supplier') && i.supplier_name && (
                          <div style={{ marginTop: 6 }}>
                            <ConfirmSubmit
                              action={createSupplierFromInvoice}
                              fields={{ id: i.id, back: `/invoices?${qs({ status, client: clientId })}` }}
                              label="+ Create supplier"
                              confirmText={`Create "${i.extracted?.supplier_name_on_invoice || i.supplier_name}" as a new supplier in ${i.clients?.name || 'QuickBooks'}?\n\nIf a supplier with this exact name already exists, it will be linked instead.`}
                            />
                          </div>
                        )}
                      </td>
                      {showClient && <td className="muted">{i.clients?.name}</td>}
                      <td className="muted">{date(i.invoice_date)}</td>
                      <td className="num muted">{money(i.net_amount, i.currency)}</td>
                      <td className="num muted">{money(i.vat_amount, i.currency)}</td>
                      <td className="num strong">{money(i.total_amount, i.currency)}</td>
                      <td className="wrap" style={{ minWidth: 150 }}>
                        <div>{i.extracted?.account_name || <span className="muted">—</span>}</div>
                        {i.extracted?.tax_code_name && <div className="cell-sub">{i.extracted.tax_code_name}</div>}
                      </td>
                      <td className="wrap" style={{ minWidth: 170 }}>
                        <div className="row" style={{ gap: 6 }}>
                          <span className={`pill ${i.status}`}>{STATUS_LABELS[i.status] || i.status}</span>
                          {i.confidence != null && i.status !== 'new' && (
                            <span className="muted small-text" title="AI confidence">{Math.round(i.confidence * 100)}%</span>
                          )}
                        </div>
                        {!!flags.length && (
                          <div className="flags">
                            {flags.slice(0, 2).map((f) => (
                              <span key={f} className="flag">{FLAG_LABELS[f] || f}</span>
                            ))}
                            {flags.length > 2 && (
                              <span className="flag more" title={flags.slice(2).map((f) => FLAG_LABELS[f] || f).join(', ')}>
                                +{flags.length - 2}
                              </span>
                            )}
                          </div>
                        )}
                        {i.status === 'error' && i.error && (
                          <div className="cell-sub text-bad" style={{ maxWidth: 240 }}>{i.error.slice(0, 120)}</div>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <a className="icon-btn" href={`/api/invoices/${i.id}/file`} target="_blank" rel="noreferrer" title={i.file_name || 'View file'}>
                          <Icon name="file" />
                        </a>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
