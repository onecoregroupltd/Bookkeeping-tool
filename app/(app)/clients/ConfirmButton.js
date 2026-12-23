'use client';
import SubmitButton from '../../SubmitButton';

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
      <SubmitButton className={`btn secondary danger ${small ? 'small' : ''}`}>{label}</SubmitButton>
    </form>
  );
}
