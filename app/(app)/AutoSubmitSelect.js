'use client';

// A <select> that submits its form as soon as it changes.
export default function AutoSubmitSelect({ children, ...props }) {
  return (
    <select {...props} onChange={(e) => e.target.form.requestSubmit()}>
      {children}
    </select>
  );
}
