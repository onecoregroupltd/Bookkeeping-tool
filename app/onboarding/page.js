import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';

async function createFirm(formData) {
  'use server';
  const name = String(formData.get('name') || '').trim();
  if (!name) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc('create_firm', { firm_name: name });
  if (error) throw new Error(error.message);
  redirect('/clients');
}

export default async function Onboarding() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: member } = await supabase
    .from('firm_members')
    .select('firm_id')
    .eq('user_id', user.id)
    .limit(1)
    .maybeSingle();
  if (member) redirect('/invoices');

  return (
    <div className="auth-wrap">
      <form action={createFirm} className="card auth-card stack">
        <div>
          <h1>Welcome 👋</h1>
          <p className="muted">What's your firm called?</p>
        </div>
        <label>
          Firm name
          <input name="name" required placeholder="e.g. One Core Bookkeeping" />
        </label>
        <button className="btn">Continue</button>
      </form>
    </div>
  );
}
