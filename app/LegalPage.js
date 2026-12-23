import Link from 'next/link';
import Icon from './Icon';

export const COMPANY = 'Onecore Group LTD';
const UPDATED = '23 December 2026';

// Public contact address. Set CONTACT_EMAIL in Vercel, then redeploy.
export function Mail() {
  const email = process.env.CONTACT_EMAIL;
  return email ? <a href={`mailto:${email}`}>{email}</a> : <span>our contact email</span>;
}

// Shared layout for the public legal pages.
export default function LegalPage({ title, children }) {
  return (
    <main className="legal">
      <Link href="/login" className="auth-brand" style={{ color: 'inherit' }}>
        <span className="brand-mark"><Icon name="inbox" size={17} /></span>
        <span className="brand-name">Bookkeeping Inbox</span>
      </Link>
      <article className="card">
        <h1>{title}</h1>
        <p className="muted">{COMPANY} · Last updated {UPDATED}</p>
        {children}
      </article>
      <p className="muted small-text">
        <Link href="/privacy">Privacy policy</Link> · <Link href="/terms">Licence agreement</Link>
      </p>
    </main>
  );
}
