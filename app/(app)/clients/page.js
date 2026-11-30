import Link from 'next/link';
import { requireFirm } from '@/lib/firm';
import { QBO_ENV } from '@/lib/config';

const MESSAGES = {
  qbo_error: { type: 'error', text: 'QuickBooks connection failed. Please try again.' },
  qbo_state: { type: 'error', text: 'QuickBooks connection expired. Please try again.' },
  deleted: { type: 'ok', text: 'Client deleted.' },
};

export default async function ClientsPage({ searchParams }) {
  const { supabase, firm } = await requireFirm();
  const sp = await searchParams;
  const msg = MESSAGES[sp?.msg];

  const { data: clients } = await supabase
    .from('clients')
    .select('id, name, qbo_realm_id, qbo_company_name, mailboxes(id, provider, email)')
    .eq('firm_id', firm.id)
    .order('name');

  return (
    <>
      <div className="header">
        <div>
          <h1>Clients</h1>
          <p className="muted">
            Click a client to manage its QuickBooks and email accounts.
            {QBO_ENV === 'sandbox' && ' (QuickBooks: sandbox mode)'}
          </p>
        </div>
        <a className="btn" href="/api/qbo/connect">+ Add client from QuickBooks</a>
      </div>

      {msg && <div className={`notice ${msg.type === 'error' ? 'error' : ''}`} style={{ marginBottom: 14 }}>{msg.text}</div>}

      <div className="card" style={{ padding: 0 }}>
        {!clients?.length ? (
          <div className="empty">
            <p style={{ fontSize: 28, margin: 0 }}>🏢</p>
            <p>No clients yet. Click <strong>Add client from QuickBooks</strong> and pick a company.</p>
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Client</th>
                <th>QuickBooks</th>
                <th>Email accounts</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {clients.map((c) => (
                <tr key={c.id}>
                  <td><Link href={`/clients/${c.id}`}><strong>{c.name}</strong></Link></td>
                  <td>
                    {c.qbo_realm_id ? <span className="pill ok">✓ Connected</span> : <span className="pill off">Not connected</span>}
                  </td>
                  <td>{c.mailboxes?.length ? `${c.mailboxes.length} connected` : <span className="muted">None</span>}</td>
                  <td style={{ textAlign: 'right' }}>
                    <Link className="btn secondary small" href={`/clients/${c.id}`}>Open →</Link>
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
