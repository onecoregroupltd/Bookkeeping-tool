import Link from 'next/link';
import Icon from '../Icon';

export const metadata = { title: 'QuickBooks disconnected · Bookkeeping Inbox' };

// Public page. Intuit sends people here after they disconnect the app inside QuickBooks.
export default function Disconnected() {
  return (
    <div className="auth-wrap">
      <div className="card auth-card stack">
        <div>
          <div className="auth-brand">
            <div className="brand-mark"><Icon name="inbox" size={17} /></div>
            <span className="brand-name">Bookkeeping Inbox</span>
          </div>
          <h1 style={{ marginTop: 18 }}>QuickBooks disconnected</h1>
          <p className="muted" style={{ marginTop: 4 }}>
            Bookkeeping Inbox can no longer access this QuickBooks company. Nothing in QuickBooks was deleted.
          </p>
        </div>
        <p>To connect again, open the client in Bookkeeping Inbox and click <strong>Reconnect</strong>.</p>
        <Link className="btn block" href="/clients">Go to clients</Link>
      </div>
    </div>
  );
}
