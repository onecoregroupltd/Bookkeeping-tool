import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL } from '@/lib/config';

// Server-only client that bypasses RLS. Only use after checking the user's firm.
export function createAdminClient() {
  // Own name, so it never picks up another project's shared Supabase key.
  const key = process.env.BKI_SUPABASE_SERVICE_KEY;
  if (!key) throw new Error('BKI_SUPABASE_SERVICE_KEY is not set in Vercel');
  return createClient(SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
