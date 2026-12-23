'use client';
import { useLinkStatus } from 'next/link';

// Put inside a <Link>: marks that link as loading while its page loads (styled in globals.css).
export default function LinkPending() {
  const { pending } = useLinkStatus();
  return pending ? <span className="link-pending" role="status" aria-label="Loading" /> : null;
}
