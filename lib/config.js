// Public values (safe to be in code). Secrets come from Vercel environment variables.
export const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://vslaugnsvvquuablhmzp.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'sb_publishable_VB7F-8POOa07C2YzE03cJg_Wjlnj1Dw';

export const APP_URL = (process.env.APP_URL || 'https://bookkeepingtool.vercel.app').replace(/\/$/, '');

export const QBO_ENV = process.env.QBO_ENVIRONMENT === 'production' ? 'production' : 'sandbox';
export const QBO_API_BASE =
  QBO_ENV === 'production'
    ? 'https://quickbooks.api.intuit.com'
    : 'https://sandbox-quickbooks.api.intuit.com';
