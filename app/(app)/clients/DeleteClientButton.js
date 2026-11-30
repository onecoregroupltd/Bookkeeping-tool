'use client';

export default function DeleteClientButton({ id, name, action }) {
  return (
    <form
      action={action}
      style={{ display: 'inline' }}
      onSubmit={(e) => {
        if (!confirm(`Delete "${name}"?\n\nThis removes the client, its QuickBooks connection and its invoices from this app. Nothing is deleted in QuickBooks.`)) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button className="btn secondary small" style={{ color: 'var(--bad)', marginLeft: 6 }}>Delete</button>
    </form>
  );
}
