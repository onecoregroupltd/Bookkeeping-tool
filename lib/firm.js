import 'server-only';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

// Returns { supabase, user, firm } or redirects to login / onboarding.
export async function requireFirm() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data } = await supabase
    .from('firm_members')
    .select('role, firms(id, name)')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();

  if (!data?.firms) redirect('/onboarding');
  return { supabase, user, firm: data.firms, role: data.role };
}
