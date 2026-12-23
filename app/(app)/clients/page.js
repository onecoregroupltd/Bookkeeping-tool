import Link from 'next/link';
import { requireFirm } from '@/lib/firm';
import { QBO_ENV } from '@/lib/config';
import Icon from '../../Icon';
import LinkPending from '../../LinkPending';
import ConnectLink from '../../ConnectLink';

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
            Each client links one QuickBooks company and its email accounts.
            {QBO_ENV === 'sandbox' && ' QuickBooks is in sandbox mode.'}
          </p>
        </div>
        <ConnectLink href="/api/qbo/connect" icon={<Icon name="plus" />}>Add client from QuickBooks</ConnectLink>
      </div>

      {msg && (
        <div className={`notice ${msg.type === 'error' ? 'error' : ''}`}>
          <Icon name={msg.type === 'error' ? 'alert' : 'check'} style={{ marginTop: 2 }} />
          <span>{msg.text}</span>
        </div>
      )}

      <div className="card flush">
        {!clients?.length ? (
          <div className="empty">
            <div className="empty-icon"><Icon name="building" size={20} /></div>
            <p className="empty-title">No clients yet</p>
            <p>Click <strong>Add client from QuickBooks</strong> and pick a company.</p>
          </div>
        ) : (
          <div className="table-wrap">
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
                    <td>
                      <Link href={`/clients/${c.id}`} className="row" style={{ gap: 10, flexWrap: 'nowrap' }}>
                        <span className="avatar">{c.name.slice(0, 1).toUpperCase()}</span>
                        <span>
                          <span className="cell-main" style={{ display: 'block' }}>{c.name}</span>
                          {c.qbo_company_name && c.qbo_company_name !== c.name && (
                            <span className="cell-sub" style={{ display: 'block' }}>{c.qbo_company_name}</span>
                          )}
                        </span>
                        <LinkPending />
                      </Link>
                    </td>
                    <td>
                      {c.qbo_realm_id ? <span className="pill ok">Connected</span> : <span className="pill off">Not connected</span>}
                    </td>
                    <td className="muted">
                      {c.mailboxes?.length
                        ? c.mailboxes.length === 1
                          ? c.mailboxes[0].email
                          : `${c.mailboxes[0].email} +${c.mailboxes.length - 1}`
                        : 'None'}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <Link className="icon-btn" href={`/clients/${c.id}`} title="Open"><Icon name="chevronRight" /><LinkPending /></Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
