import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import Icon from '../Icon';
import SubmitButton from '../SubmitButton';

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
          <div className="auth-brand">
            <div className="brand-mark"><Icon name="inbox" size={17} /></div>
            <span className="brand-name">Bookkeeping Inbox</span>
          </div>
          <h1 style={{ marginTop: 18 }}>Set up your firm</h1>
          <p className="muted" style={{ marginTop: 4 }}>What's your firm called?</p>
        </div>
        <label>
          Firm name
          <input name="name" required placeholder="e.g. One Core Bookkeeping" />
        </label>
        <SubmitButton className="btn block">Continue</SubmitButton>
      </form>
    </div>
  );
}
