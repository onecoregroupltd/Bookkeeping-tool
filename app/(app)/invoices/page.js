import Link from 'next/link';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { syncMailbox } from '@/lib/outlook';
import { audit } from '@/lib/audit';

export const maxDuration = 300;

async function fetchInvoices(formData) {
  'use server';
  const { supabase, firm, user } = await requireFirm();
  const clientId = String(formData.get('client') || '');
  const from = String(formData.get('from') || '');
  const to = String(formData.get('to') || '');
  if (!from || !to) redirect('/invoices?fetch=missing');

  let q = supabase.from('mailboxes').select('id, firm_id, client_id, email').eq('firm_id', firm.id).eq('active', true);
  if (clientId) q = q.eq('client_id', clientId);
  const { data: mailboxes } = await q;
  if (!mailboxes?.length) redirect('/invoices?fetch=nomailbox');

  const total = { added: 0, duplicates: 0, errors: 0 };
  for (const m of mailboxes) {
    try {
      const r = await syncMailbox(m, { from: `${from}T00:00:00Z`, to: `${to}T23:59:59Z` });
      total.added += r.added;
      total.duplicates += r.duplicates;
      total.errors += r.errors;
    } catch (e) {
      console.error('sync failed', m.email, e);
      total.errors++;
    }
  }
  await audit({ firmId: firm.id, userId: user.id, action: 'invoices.fetched', details: { clientId, from, to, ...total } });
  revalidatePath('/invoices');
  redirect(`/invoices?fetch=done&added=${total.added}&dupes=${total.duplicates}&errors=${total.errors}`);
}
import { requireFirm } from '@/lib/firm';

const STATUSES = [
  ['all', 'All'],
  ['new', 'New'],
  ['needs_review', 'Needs review'],
  ['approved', 'Approved'],
  ['posted', 'Posted'],
  ['duplicate', 'Duplicate'],
  ['rejected', 'Rejected'],
  ['error', 'Error'],
];

const gbp = (n) =>
  n == null ? '—' : Number(n).toLocaleString('en-GB', { style: 'currency', currency: 'GBP' });
const date = (d) => (d ? new Date(d).toLocaleDateString('en-GB') : '—');

export default async function InvoicesPage({ searchParams }) {
  const { supabase, firm } = await requireFirm();
  const sp = await searchParams;
  const status = sp?.status || 'all';
  const clientId = sp?.client || '';

  const { data: clients } = await supabase
    .from('clients')
    .select('id, name')
    .eq('firm_id', firm.id)
    .order('name');

  let q = supabase
    .from('invoices')
    .select('id, supplier_name, invoice_number, invoice_date, net_amount, vat_amount, total_amount, status, confidence, file_name, clients(name)')
    .eq('firm_id', firm.id)
    .order('created_at', { ascending: false })
    .limit(200);
  if (status !== 'all') q = q.eq('status', status);
  if (clientId) q = q.eq('client_id', clientId);
  const { data: invoices, error } = await q;

  const today = new Date().toISOString().slice(0, 10);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const fetchMsg =
    sp?.fetch === 'done'
      ? { type: Number(sp.errors) ? 'error' : 'ok', text: `Fetched: ${sp.added} new, ${sp.dupes} duplicates skipped${Number(sp.errors) ? `, ${sp.errors} errors` : ''}.` }
      : sp?.fetch === 'nomailbox'
      ? { type: 'error', text: 'No Outlook account connected for that client yet. Add one on the Clients page.' }
      : sp?.fetch === 'missing'
      ? { type: 'error', text: 'Please pick both dates.' }
      : null;

  const link = (s) => `/invoices?status=${s}${clientId ? `&client=${clientId}` : ''}`;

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

      <form action={fetchInvoices} className="card row" style={{ marginBottom: 14 }}>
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
        <button className="btn">Fetch</button>
      </form>

      {fetchMsg && <div className={`notice ${fetchMsg.type === 'error' ? 'error' : ''}`} style={{ marginBottom: 14 }}>{fetchMsg.text}</div>}

      <div className="tabs">
        {STATUSES.map(([key, label]) => (
          <Link key={key} href={link(key)} className={status === key ? 'active' : ''}>
            {label}
          </Link>
        ))}
      </div>

      {error && <div className="notice error">{error.message}</div>}

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        {!invoices?.length ? (
          <div className="empty">
            <p style={{ fontSize: 28, margin: 0 }}>📭</p>
            <p>No invoices yet.</p>
            <p>
              {clients?.length ? (
                'Once an Outlook mailbox is connected, invoices will appear here.'
              ) : (
                <>Start by <Link href="/clients">adding a client</Link>.</>
              )}
            </p>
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
                <th>Status</th>
                <th>File</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((i) => (
                <tr key={i.id}>
                  <td>{i.clients?.name}</td>
                  <td>{i.supplier_name || <span className="muted">Unknown</span>}</td>
                  <td>{i.invoice_number || '—'}</td>
                  <td>{date(i.invoice_date)}</td>
                  <td className="num">{gbp(i.net_amount)}</td>
                  <td className="num">{gbp(i.vat_amount)}</td>
                  <td className="num"><strong>{gbp(i.total_amount)}</strong></td>
                  <td><span className={`pill ${i.status}`}>{i.status.replace('_', ' ')}</span></td>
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
