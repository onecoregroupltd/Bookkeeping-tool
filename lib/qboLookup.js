import 'server-only';
export { getQboContext } from '@/lib/qboSync';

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
