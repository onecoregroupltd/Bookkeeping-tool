import { redirect } from 'next/navigation';
import { requireFirm } from '@/lib/firm';
import { createClient } from '@/lib/supabase/server';
import Icon from '../Icon';
import SubmitButton from '../SubmitButton';
import NavLinks from './NavLinks';

async function logout() {
  'use server';
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}

export default async function AppLayout({ children }) {
  const { firm, user } = await requireFirm();
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><Icon name="inbox" size={17} /></div>
          <div style={{ minWidth: 0 }}>
            <div className="brand-name">Bookkeeping Inbox</div>
            <div className="brand-firm">{firm.name}</div>
          </div>
        </div>
        <div className="nav-label">Workspace</div>
        <NavLinks />
        <div className="spacer" />
        <div className="user-box">
          <div className="avatar">{(user.email || '?').slice(0, 1).toUpperCase()}</div>
          <div className="user-email" title={user.email}>{user.email}</div>
          <form action={logout}>
            <SubmitButton className="icon-btn" title="Log out" style={{ background: 'none', cursor: 'pointer' }} icon={<Icon name="logout" />} />
          </form>
        </div>
      </aside>
      <main className="main">
        <div className="container">{children}</div>
      </main>
    </div>
  );
}
