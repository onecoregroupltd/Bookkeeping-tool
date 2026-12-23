import 'server-only';
import { createAdminClient } from '@/lib/supabase/admin';
import { getAccessToken, qboFetch } from '@/lib/qbo';

// QuickBooks is the master copy. We keep a local copy of suppliers, accounts
// and VAT codes per client so pages and the reader don't hit QBO every time.

const STALE_MS = 12 * 60 * 60 * 1000; // re-sync automatically after 12 hours

export const EXPENSE_TYPES = new Set([
  'Expense',
  'Other Expense',
  'Cost of Goods Sold',
  'Fixed Asset',
  'Other Current Asset',
  'Other Asset',
]);

const qstr = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

// Pages through a QBO query (max 1000 per page).
async function queryAll(token, realm, entity, where = ' where Active in (true, false)') {
  const out = [];
  for (let start = 1; ; start += 1000) {
    const json = await qboFetch(
      token,
      realm,
      `query?query=${encodeURIComponent(`select * from ${entity}${where} startposition ${start} maxresults 1000`)}`
    );
    const rows = json.QueryResponse?.[entity] || [];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return out;
}

async function replaceRows(admin, table, clientId, rows) {
  const now = new Date().toISOString();
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await admin
      .from(table)
      .upsert(rows.slice(i, i + 500).map((r) => ({ ...r, synced_at: now })), { onConflict: 'client_id,qbo_id' });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  // Anything QBO no longer returns was deleted there: remove it here too.
  await admin.from(table).delete().eq('client_id', clientId).lt('synced_at', now);
}

// Pull suppliers, chart of accounts and VAT codes from QBO into our tables.
export async function syncQboLists(clientId) {
  const admin = createAdminClient();
  const { data: client } = await admin.from('clients').select('id, firm_id, qbo_realm_id').eq('id', clientId).single();
  if (!client?.qbo_realm_id) throw new Error('QuickBooks not connected for this client');
  const base = { client_id: client.id, firm_id: client.firm_id };

  try {
    const token = await getAccessToken(clientId);
    const realm = client.qbo_realm_id;
    const [vendors, accounts, taxCodes] = await Promise.all([
      queryAll(token, realm, 'Vendor'),
      queryAll(token, realm, 'Account'),
      queryAll(token, realm, 'TaxCode', ''),
    ]);

    await Promise.all([
      replaceRows(
        admin,
        'qbo_vendors',
        clientId,
        vendors.map((v) => ({
          ...base,
          qbo_id: v.Id,
          name: v.DisplayName,
          email: v.PrimaryEmailAddr?.Address || null,
          active: v.Active !== false,
        }))
      ),
      replaceRows(
        admin,
        'qbo_accounts',
        clientId,
        accounts.map((a) => ({
          ...base,
          qbo_id: a.Id,
          name: a.FullyQualifiedName || a.Name,
          account_type: a.AccountType,
          sub_type: a.AccountSubType || null,
          acct_num: a.AcctNum || null,
          active: a.Active !== false,
        }))
      ),
      replaceRows(
        admin,
        'qbo_tax_codes',
        clientId,
        taxCodes.map((t) => ({
          ...base,
          qbo_id: t.Id,
          name: t.Name,
          is_purchase: !!t.PurchaseTaxRateList?.TaxRateDetail?.length || /no vat|exempt|out of scope/i.test(t.Name),
          active: t.Active !== false,
        }))
      ),
    ]);

    await admin.from('clients').update({ qbo_synced_at: new Date().toISOString(), qbo_sync_error: null }).eq('id', clientId);
    return { vendors: vendors.length, accounts: accounts.length, taxCodes: taxCodes.length };
  } catch (e) {
    await admin.from('clients').update({ qbo_sync_error: e.message.slice(0, 300) }).eq('id', clientId);
    throw e;
  }
}

// What the reader needs: from our copy, syncing first if it is old.
export async function getQboContext(clientId) {
  const admin = createAdminClient();
  const { data: client } = await admin.from('clients').select('qbo_synced_at').eq('id', clientId).single();
  let syncError = null;
  if (!client?.qbo_synced_at || Date.now() - new Date(client.qbo_synced_at).getTime() > STALE_MS) {
    try {
      await syncQboLists(clientId);
    } catch (e) {
      syncError = e.message;
    }
  }
  const [{ data: acc }, { data: tax }, { data: ven }] = await Promise.all([
    admin.from('qbo_accounts').select('qbo_id, name, account_type').eq('client_id', clientId).eq('active', true),
    admin.from('qbo_tax_codes').select('qbo_id, name').eq('client_id', clientId).eq('active', true).eq('is_purchase', true),
    admin.from('qbo_vendors').select('qbo_id, name').eq('client_id', clientId).eq('active', true),
  ]);
  const accounts = (acc || [])
    .filter((a) => EXPENSE_TYPES.has(a.account_type))
    .map((a) => ({ id: a.qbo_id, name: a.name, type: a.account_type }));
  const taxCodes = (tax || []).map((t) => ({ id: t.qbo_id, name: t.name }));
  const vendors = (ven || []).map((v) => ({ id: v.qbo_id, name: v.name }));
  // Only treat as failed if we have nothing to work with.
  if (syncError && !accounts.length && !vendors.length) throw new Error(syncError);
  return { accounts, taxCodes, vendors };
}

// Create a supplier in QuickBooks (or reuse one with the same name). Returns { id, name, created }.
export async function createVendor(clientId, { name, email }) {
  const clean = String(name || '').trim().slice(0, 100);
  if (!clean) throw new Error('Supplier name is empty');
  const admin = createAdminClient();
  const { data: client } = await admin.from('clients').select('id, firm_id, qbo_realm_id').eq('id', clientId).single();
  if (!client?.qbo_realm_id) throw new Error('QuickBooks not connected for this client');
  const token = await getAccessToken(clientId);

  // Never create a second copy: check QBO for the exact name first.
  const found = await qboFetch(
    token,
    client.qbo_realm_id,
    `query?query=${encodeURIComponent(`select * from Vendor where DisplayName = '${qstr(clean)}'`)}`
  );
  let vendor = found.QueryResponse?.Vendor?.[0];
  let created = false;
  if (!vendor) {
    const body = { DisplayName: clean, CompanyName: clean };
    if (email) body.PrimaryEmailAddr = { Address: email };
    const res = await qboFetch(token, client.qbo_realm_id, 'vendor', { method: 'POST', body: JSON.stringify(body) });
    vendor = res.Vendor;
    created = true;
  }

  await admin.from('qbo_vendors').upsert(
    {
      client_id: client.id,
      firm_id: client.firm_id,
      qbo_id: vendor.Id,
      name: vendor.DisplayName,
      email: vendor.PrimaryEmailAddr?.Address || null,
      active: vendor.Active !== false,
      synced_at: new Date().toISOString(),
    },
    { onConflict: 'client_id,qbo_id' }
  );
  return { id: vendor.Id, name: vendor.DisplayName, created };
}
