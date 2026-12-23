import 'server-only';
import { cache } from 'react';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

// Returns { supabase, user, firm } or redirects to login / onboarding.
// cache(): the layout and the page share one lookup per request.
export const requireFirm = cache(async () => {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims) redirect('/login');
  const user = { id: auth.claims.sub, email: auth.claims.email };

  const { data } = await supabase
    .from('firm_members')
    .select('role, firms(id, name)')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();

  if (!data?.firms) redirect('/onboarding');
  return { supabase, user, firm: data.firms, role: data.role };
});
