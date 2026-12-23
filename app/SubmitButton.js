'use client';
import { useFormStatus } from 'react-dom';

// Submit button that reacts straight away: spinner + disabled until the form is done.
export default function SubmitButton({ children, icon, pendingLabel, className = 'btn', ...props }) {
  const { pending } = useFormStatus();
  return (
    <button {...props} className={className} disabled={pending} aria-busy={pending}>
      {pending ? <span className="spinner" /> : icon}
      {pending && pendingLabel ? pendingLabel : children}
    </button>
  );
}
