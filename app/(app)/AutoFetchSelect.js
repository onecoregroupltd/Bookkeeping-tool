'use client';

// Auto-fetch dropdown that saves as soon as it changes.
export default function AutoFetchSelect({ action, id, value, back }) {
  return (
    <form action={action} style={{ display: 'inline' }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <select name="auto_fetch" defaultValue={value} onChange={(e) => e.target.form.requestSubmit()} style={{ padding: '4px 8px' }}>
        <option value="off">Auto-fetch: off</option>
        <option value="15min">Auto-fetch: every 15 min</option>
        <option value="hourly">Auto-fetch: hourly</option>
      </select>
    </form>
  );
}
