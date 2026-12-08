'use client';

// Small form with hidden fields and a confirm() before submitting.
export default function ConfirmSubmit({ action, fields = {}, label, confirmText, className = 'btn secondary small' }) {
  return (
    <form
      action={action}
      style={{ display: 'inline' }}
      onSubmit={(e) => {
        if (confirmText && !confirm(confirmText)) e.preventDefault();
      }}
    >
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v ?? ''} />
      ))}
      <button className={className}>{label}</button>
    </form>
  );
}
