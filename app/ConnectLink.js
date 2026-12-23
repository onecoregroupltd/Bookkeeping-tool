'use client';
import { useEffect, useState } from 'react';

// Link that leaves the app (QuickBooks / Gmail / Outlook sign-in). Shows a spinner until the browser moves on.
export default function ConnectLink({ href, className = 'btn', icon, children }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Coming back with the browser's Back button restores the old page: clear the spinner.
    const reset = () => setBusy(false);
    window.addEventListener('pageshow', reset);
    return () => window.removeEventListener('pageshow', reset);
  }, []);
  return (
    <a
      href={href}
      className={className}
      aria-busy={busy}
      onClick={(e) => {
        if (busy) e.preventDefault();
        else if (!e.metaKey && !e.ctrlKey && !e.shiftKey) setBusy(true);
      }}
    >
      {busy ? <span className="spinner" /> : icon}
      {children}
    </a>
  );
}
