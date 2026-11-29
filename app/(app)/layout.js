import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireFirm } from '@/lib/firm';
import { createClient } from '@/lib/supabase/server';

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
          Bookkeeping Inbox
          <small>{firm.name}</small>
        </div>
        <nav className="nav">
          <Link href="/invoices">📥 Invoices</Link>
          <Link href="/clients">🏢 Clients</Link>
          <Link href="/settings">⚙️ Settings</Link>
        </nav>
        <div className="spacer" />
        <div className="muted" style={{ padding: '0 10px', fontSize: 12 }}>{user.email}</div>
        <form action={logout}>
          <button className="btn secondary small" style={{ width: '100%', marginTop: 8 }}>Log out</button>
        </form>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
