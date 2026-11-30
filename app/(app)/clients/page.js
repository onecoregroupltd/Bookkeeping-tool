import { revalidatePath } from 'next/cache';
import { requireFirm } from '@/lib/firm';
import { audit } from '@/lib/audit';
import DeleteClientButton from './DeleteClientButton';
import { QBO_ENV } from '@/lib/config';

async function deleteClient(formData) {
  'use server';
  const id = String(formData.get('id') || '');
  const { supabase, firm, user } = await requireFirm();
  // RLS limits this to the user's own firm.
  const { data: client } = await supabase.from('clients').select('id, name').eq('id', id).maybeSingle();
  if (!client) return;
  const { error } = await supabase.from('clients').delete().eq('id', client.id);
  if (error) throw new Error(error.message);
  await audit({ firmId: firm.id, userId: user.id, action: 'client.deleted', entity: 'client', entityId: client.id, details: { name: client.name } });
  revalidatePath('/clients');
}

const MESSAGES = {
  qbo_added: { type: 'ok', text: 'Client added from QuickBooks ✓' },
  qbo_connected: { type: 'ok', text: 'QuickBooks connected ✓' },
  qbo_error: { type: 'error', text: 'QuickBooks connection failed. Please try again.' },
  ol_connected: { type: 'ok', text: 'Outlook connected ✓' },
  ol_error: { type: 'error', text: 'Outlook connection failed. Please try again.' },
  ol_setup: { type: 'error', text: 'Microsoft keys are missing in Vercel (MS_CLIENT_ID / MS_CLIENT_SECRET).' },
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
                  <td><strong>{c.name}</strong></td>
                  <td>
                    {c.qbo_realm_id ? (
                      <span className="pill ok">✓ {c.qbo_company_name || 'Connected'}</span>
                    ) : (
                      <span className="pill off">Not connected</span>
                    )}
                  </td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      {c.mailboxes?.map((m) => (
                        <span key={m.id} className="pill ok">✉ {m.email}</span>
                      ))}
                      <a className="btn secondary small" href={`/api/outlook/connect?client=${c.id}`}>+ Outlook</a>
                    </div>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <a className="btn secondary small" href={`/api/qbo/connect?client=${c.id}`}>
                      {c.qbo_realm_id ? 'Reconnect' : 'Connect QuickBooks'}
                    </a>
                    <DeleteClientButton id={c.id} name={c.name} action={deleteClient} />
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
