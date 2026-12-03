import 'server-only';
import { getAccessToken, qboFetch } from '@/lib/qbo';

const EXPENSE_TYPES = new Set([
  'Expense',
  'Other Expense',
  'Cost of Goods Sold',
  'Fixed Asset',
  'Other Current Asset',
  'Other Asset',
]);

async function query(token, realm, q) {
  const json = await qboFetch(token, realm, `query?query=${encodeURIComponent(q)}`);
  return json.QueryResponse || {};
}

// Loads what the AI needs to make suggestions for one QBO company.
export async function getQboContext(clientId, realmId) {
  const token = await getAccessToken(clientId);
  const [acc, tax, ven] = await Promise.all([
    query(token, realmId, 'select * from Account where Active = true maxresults 1000'),
    query(token, realmId, 'select * from TaxCode where Active = true maxresults 200'),
    query(token, realmId, 'select * from Vendor where Active = true maxresults 1000'),
  ]);
  const accounts = (acc.Account || [])
    .filter((a) => EXPENSE_TYPES.has(a.AccountType))
    .map((a) => ({ id: a.Id, name: a.FullyQualifiedName || a.Name, type: a.AccountType }));
  const taxCodes = (tax.TaxCode || [])
    .filter((t) => t.PurchaseTaxRateList?.TaxRateDetail?.length || /no vat|exempt|out of scope/i.test(t.Name))
    .map((t) => ({ id: t.Id, name: t.Name }));
  const vendors = (ven.Vendor || []).map((v) => ({ id: v.Id, name: v.DisplayName }));
  return { accounts, taxCodes, vendors };
}

const STOP = /\b(ltd|limited|plc|llp|llc|inc|uk|co|company|the|group|services|t\/a)\b/g;
export const normName = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(STOP, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Exact, then fuzzy supplier match against QBO vendors.
export function matchVendor(name, vendors) {
  if (!name || !vendors?.length) return null;
  const lower = name.trim().toLowerCase();
  const exact = vendors.find((v) => v.name.trim().toLowerCase() === lower);
  if (exact) return { ...exact, match: 'exact' };
  const n = normName(name);
  if (!n) return null;
  const same = vendors.find((v) => normName(v.name) === n);
  if (same) return { ...same, match: 'fuzzy' };
  if (n.length >= 5) {
    const part = vendors.find((v) => {
      const vn = normName(v.name);
      return vn.length >= 5 && (vn.includes(n) || n.includes(vn));
    });
    if (part) return { ...part, match: 'fuzzy' };
  }
  return null;
}
