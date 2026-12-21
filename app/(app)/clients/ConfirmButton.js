'use client';

export default function ConfirmButton({ action, id, label, confirmText, small }) {
  return (
    <form
      action={action}
      style={{ display: 'inline' }}
      onSubmit={(e) => {
        if (!confirm(confirmText)) e.preventDefault();
      }}
    >
      <input type="hidden" name="id" value={id} />
      <button className={`btn secondary danger ${small ? 'small' : ''}`}>{label}</button>
    </form>
  );
}
