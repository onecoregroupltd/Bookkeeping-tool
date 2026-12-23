'use client';
import AutoSubmitSelect from './AutoSubmitSelect';

// Auto-fetch dropdown that saves as soon as it changes.
export default function AutoFetchSelect({ action, id, value, back }) {
  return (
    <form action={action} style={{ display: 'inline' }}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="back" value={back} />
      <AutoSubmitSelect name="auto_fetch" defaultValue={value} className="compact">
        <option value="off">Auto-fetch: off</option>
        <option value="15min">Auto-fetch: every 15 min</option>
        <option value="hourly">Auto-fetch: hourly</option>
      </AutoSubmitSelect>
    </form>
  );
}
