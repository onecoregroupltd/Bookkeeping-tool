import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { audit } from '@/lib/audit';
import { QBO_ENV } from '@/lib/config';

async function addClient(formData) {
  'use server';
  const name = String(formData.get('name') || '').trim();
  if (!name) return;
  const { supabase, firm, user } = await requireFirm();
  const { data, error } = await supabase
    .from('clients')
    .insert({ firm_id: firm.id, name })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  await audit({ firmId: firm.id, userId: user.id, action: 'client.created', entity: 'client', entityId: data.id, details: { name } });
  revalidatePath('/clients');
}

const MESSAGES = {
  qbo_connected: { type: 'ok', text: 'QuickBooks connected ✓' },
  qbo_error: { type: 'error', text: 'QuickBooks connection failed. Please try again.' },
  qbo_state: { type: 'error', text: 'QuickBooks connection expired. Please try again.' },
};

export default async function ClientsPage({ searchParams }) {
  const { supabase, firm } = await requireFirm();
  const sp = await searchParams;
  const msg = MESSAGES[sp?.msg];

  const { data: clients } = await supabase
    .from('clients')
    .select('id, name, qbo_realm_id, qbo_company_name, qbo_connected_at, mailboxes(id, email)')
    .eq('firm_id', firm.id)
    .order('name');

  return (
    <>
      <div className="header">
        <div>
          <h1>Clients</h1>
          <p className="muted">
            Each client has its own QuickBooks company and email accounts.
            {QBO_ENV === 'sandbox' && ' (QuickBooks: sandbox mode)'}
          </p>
        </div>
        <form action={addClient} className="row">
          <input name="name" placeholder="New client name" required />
          <button className="btn">Add client</button>
        </form>
      </div>

      {msg && <div className={`notice ${msg.type === 'error' ? 'error' : ''}`} style={{ marginBottom: 14 }}>{msg.text}</div>}

      <div className="card" style={{ padding: 0 }}>
        {!clients?.length ? (
          <div className="empty">
            <p style={{ fontSize: 28, margin: 0 }}>🏢</p>
            <p>No clients yet. Add your first one above.</p>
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
                  <td><strong>{c.name}</strong></td>
                  <td>
                    {c.qbo_realm_id ? (
                      <span className="pill ok">✓ {c.qbo_company_name || 'Connected'}</span>
                    ) : (
                      <span className="pill off">Not connected</span>
                    )}
                  </td>
                  <td>
                    {c.mailboxes?.length ? (
                      c.mailboxes.map((m) => m.email).join(', ')
                    ) : (
                      <span className="muted">None yet (Outlook coming next)</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <a className="btn secondary small" href={`/api/qbo/connect?client=${c.id}`}>
                      {c.qbo_realm_id ? 'Reconnect QuickBooks' : 'Connect QuickBooks'}
                    </a>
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
