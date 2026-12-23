'use client';
import { useFormStatus } from 'react-dom';

// A <select> that submits its form as soon as it changes.
export default function AutoSubmitSelect({ children, ...props }) {
  const { pending } = useFormStatus();
  return (
    <>
      {pending && <span className="spinner muted" role="status" aria-label="Loading" />}
      <select {...props} disabled={pending} onChange={(e) => e.target.form.requestSubmit()}>
        {children}
      </select>
    </>
  );
}
