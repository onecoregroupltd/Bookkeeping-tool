import Link from 'next/link';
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
                  <td className="muted">{i.file_name || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
