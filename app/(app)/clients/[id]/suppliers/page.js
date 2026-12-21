import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireFirm } from '@/lib/firm';
import { EXPENSE_TYPES } from '@/lib/qboSync';
import { saveSupplierRule, syncQboNow } from '../../../actions';
import Icon from '../../../../Icon';

const TABS = [
  ['suppliers', 'Suppliers'],
  ['accounts', 'Categories'],
  ['vat', 'VAT codes'],
  ['activity', 'Activity'],
];

const when = (d) => (d ? new Date(d).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const ACTIONS = {
  'invoices.fetched': 'Fetched invoices',
  'qbo.lists_synced': 'Synced from QuickBooks',
  'qbo.vendor_created': 'Created supplier in QuickBooks',
  'qbo.vendor_linked': 'Linked existing supplier',
  'supplier.rule_saved': 'Saved supplier defaults',
  'mailbox.auto_fetch': 'Changed auto-fetch',
  'mailbox.removed': 'Removed email account',
};

export default async function ClientListsPage({ params, searchParams }) {
  const { id } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([t]) => t === sp?.tab) ? sp.tab : 'suppliers';
  const q = String(sp?.q || '').trim().toLowerCase();
  const { supabase } = await requireFirm();

  const { data: client } = await supabase.from('clients').select('id, name, qbo_realm_id, qbo_synced_at').eq('id', id).maybeSingle();
  if (!client) notFound();

  const [{ data: vendors }, { data: accounts }, { data: taxCodes }, { data: rules }] = await Promise.all([
    supabase.from('qbo_vendors').select('qbo_id, name, email, active').eq('client_id', id).order('name'),
    supabase.from('qbo_accounts').select('qbo_id, name, account_type, sub_type, acct_num, active').eq('client_id', id).order('name'),
    supabase.from('qbo_tax_codes').select('qbo_id, name, is_purchase, active').eq('client_id', id).order('name'),
    supabase.from('supplier_rules').select('supplier_qbo_id, supplier_name, account_qbo_id, tax_code_qbo_id').eq('client_id', id),
  ]);

  // Invoice counts per supplier
  const { data: inv } = await supabase.from('invoices').select('supplier_qbo_id').eq('client_id', id).not('supplier_qbo_id', 'is', null);
  const invCount = {};
  (inv || []).forEach((r) => (invCount[r.supplier_qbo_id] = (invCount[r.supplier_qbo_id] || 0) + 1));

  const ruleFor = (v) => (rules || []).find((r) => r.supplier_qbo_id === v.qbo_id) || (rules || []).find((r) => r.supplier_name === v.name);
  const expenseAccounts = (accounts || []).filter((a) => a.active && EXPENSE_TYPES.has(a.account_type));
  const purchaseCodes = (taxCodes || []).filter((t) => t.active && t.is_purchase);
  const accName = Object.fromEntries((accounts || []).map((a) => [a.qbo_id, a.name]));
  const taxName = Object.fromEntries((taxCodes || []).map((t) => [t.qbo_id, t.name]));

  const match = (s) => !q || String(s || '').toLowerCase().includes(q);
  const vList = (vendors || []).filter((v) => v.active && (match(v.name) || match(v.email)));
  const aList = (accounts || []).filter((a) => a.active && (match(a.name) || match(a.account_type) || match(a.acct_num)));
  const tList = (taxCodes || []).filter((t) => t.active && match(t.name));
  const nRules = (rules || []).length;

  let activity = [];
  if (tab === 'activity') {
    const { data } = await supabase
      .from('audit_log')
      .select('id, action, details, created_at, entity_id')
      .or(`entity_id.eq.${id},details->>clientId.eq.${id}`)
      .order('created_at', { ascending: false })
      .limit(100);
    activity = data || [];
  }

  const msg = sp?.err ? ['error', sp.err] : sp?.msg === 'rule_saved' ? ['ok', 'Supplier defaults saved — used on the next invoices read.'] : sp?.msg === 'qbo_synced' ? ['ok', 'Synced from QuickBooks.'] : null;
  const here = `/clients/${id}/suppliers?${new URLSearchParams({ tab, ...(q ? { q } : {}) })}`;
  const tabLink = (t) => `/clients/${id}/suppliers?${new URLSearchParams({ tab: t, ...(q ? { q } : {}) })}`;

  return (
    <div className="stack">
      <div className="header" style={{ marginBottom: 0 }}>
        <div>
          <Link href={`/clients/${id}`} className="back"><Icon name="arrowLeft" size={14} />{client.name}</Link>
          <h1>Suppliers &amp; lists</h1>
          <p className="muted">
            From QuickBooks · last synced {when(client.qbo_synced_at)}
          </p>
        </div>
        {client.qbo_realm_id && (
          <form action={syncQboNow}>
            <input type="hidden" name="client" value={id} />
            <input type="hidden" name="back" value={here} />
            <button className="btn secondary"><Icon name="refresh" />Sync from QuickBooks</button>
          </form>
        )}
      </div>

      {msg && (
        <div className={`notice ${msg[0] === 'error' ? 'error' : ''}`}>
          <Icon name={msg[0] === 'error' ? 'alert' : 'check'} style={{ marginTop: 2 }} />
          <span>{msg[1]}</span>
        </div>
      )}

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div className="tabs" style={{ margin: 0 }}>
          {TABS.map(([t, label]) => (
            <Link key={t} href={tabLink(t)} className={tab === t ? 'active' : ''}>
              {label}
              {t === 'suppliers' && <span className="count">{(vendors || []).filter((v) => v.active).length}</span>}
              {t === 'accounts' && <span className="count">{(accounts || []).filter((a) => a.active).length}</span>}
              {t === 'vat' && <span className="count">{(taxCodes || []).filter((x) => x.active).length}</span>}
            </Link>
          ))}
        </div>
        {tab !== 'activity' && (
          <form className="row" action={`/clients/${id}/suppliers`}>
            <input type="hidden" name="tab" value={tab} />
            <input name="q" defaultValue={sp?.q || ''} placeholder="Search…" style={{ width: 220 }} />
            <button className="btn secondary"><Icon name="search" />Search</button>
          </form>
        )}
      </div>

      {!client.qbo_realm_id && <div className="notice error">Connect QuickBooks on the client page first.</div>}

      {tab === 'suppliers' && (
        <div className="card flush table-wrap">
          <p className="muted" style={{ padding: '12px 16px', fontSize: 13, borderBottom: '1px solid var(--border)' }}>
            Set a default category and VAT code per supplier. New invoices from that supplier use these instead of the AI guess.
            {nRules > 0 && ` ${nRules} supplier${nRules === 1 ? ' has' : 's have'} defaults.`}
          </p>
          {!vList.length ? (
            <div className="empty">{q ? 'No suppliers match.' : 'No suppliers yet. Sync from QuickBooks.'}</div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th className="num">Invoices</th>
                  <th>Default category</th>
                  <th>Default VAT</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {vList.map((v) => {
                  const r = ruleFor(v);
                  const f = `rule-${v.qbo_id}`;
                  return (
                    <tr key={v.qbo_id}>
                      <td>
                        <strong>{v.name}</strong>
                        {v.email && <div className="muted" style={{ fontSize: 12 }}>{v.email}</div>}
                      </td>
                      <td className="num">
                        {invCount[v.qbo_id] ? <Link href={`/invoices?client=${id}`}>{invCount[v.qbo_id]}</Link> : <span className="muted">0</span>}
                      </td>
                      <td>
                        <select form={f} name="account" defaultValue={r?.account_qbo_id || ''} style={{ maxWidth: 260 }}>
                          <option value="">— AI decides —</option>
                          {expenseAccounts.map((a) => (
                            <option key={a.qbo_id} value={a.qbo_id}>{a.acct_num ? `${a.acct_num} · ` : ''}{a.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select form={f} name="tax_code" defaultValue={r?.tax_code_qbo_id || ''} style={{ maxWidth: 200 }}>
                          <option value="">— AI decides —</option>
                          {purchaseCodes.map((t) => (
                            <option key={t.qbo_id} value={t.qbo_id}>{t.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <form id={f} action={saveSupplierRule}>
                          <input type="hidden" name="client" value={id} />
                          <input type="hidden" name="vendor" value={v.qbo_id} />
                          <input type="hidden" name="back" value={here} />
                          <button className="btn small secondary">Save</button>
                        </form>
                        {r && (
                          <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>
                            ✓ {[accName[r.account_qbo_id], taxName[r.tax_code_qbo_id]].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'accounts' && (
        <div className="card flush">
          {!aList.length ? (
            <div className="empty">No categories.</div>
          ) : (
            <table>
              <thead>
                <tr><th>No.</th><th>Name</th><th>Type</th><th>Detail type</th><th>Used for bills</th></tr>
              </thead>
              <tbody>
                {aList.map((a) => (
                  <tr key={a.qbo_id}>
                    <td className="muted">{a.acct_num || '—'}</td>
                    <td>{a.name}</td>
                    <td>{a.account_type}</td>
                    <td className="muted">{a.sub_type || '—'}</td>
                    <td>{EXPENSE_TYPES.has(a.account_type) ? <span className="pill ok plain">Yes</span> : <span className="muted">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'vat' && (
        <div className="card flush">
          {!tList.length ? (
            <div className="empty">No VAT codes.</div>
          ) : (
            <table>
              <thead>
                <tr><th>Name</th><th>Used on purchases</th></tr>
              </thead>
              <tbody>
                {tList.map((t) => (
                  <tr key={t.qbo_id}>
                    <td>{t.name}</td>
                    <td>{t.is_purchase ? <span className="pill ok plain">Yes</span> : <span className="muted">Sales only</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'activity' && (
        <div className="card flush">
          {!activity.length ? (
            <div className="empty">No activity yet.</div>
          ) : (
            <table>
              <thead>
                <tr><th>When</th><th>What</th><th>Details</th></tr>
              </thead>
              <tbody>
                {activity.map((a) => (
                  <tr key={a.id}>
                    <td className="muted">{when(a.created_at)}</td>
                    <td>{ACTIONS[a.action] || a.action}</td>
                    <td className="muted" style={{ whiteSpace: 'normal', fontSize: 12 }}>{describe(a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}

function describe(a) {
  const d = a.details || {};
  switch (a.action) {
    case 'invoices.fetched':
      return `${d.from || ''} → ${d.to || ''}: ${d.added ?? 0} new, ${d.duplicates ?? 0} duplicates${d.errors ? `, ${d.errors} errors` : ''}`;
    case 'qbo.lists_synced':
      return `${d.vendors ?? 0} suppliers, ${d.accounts ?? 0} accounts, ${d.taxCodes ?? 0} VAT codes`;
    case 'qbo.vendor_created':
    case 'qbo.vendor_linked':
      return `${d.name || ''} (${d.invoices ?? 1} invoice${d.invoices === 1 ? '' : 's'})`;
    case 'supplier.rule_saved':
      return d.supplier || '';
    case 'mailbox.auto_fetch':
      return `${d.email || ''}: ${d.value || ''}`;
    case 'mailbox.removed':
      return d.email || '';
    default:
      return '';
  }
}
