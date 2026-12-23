'use client';

// Dropdown built in the browser, so a long list is sent once instead of once per table row.
export default function OptionSelect({ options, empty, ...props }) {
  return (
    <select {...props}>
      <option value="">{empty}</option>
      {options.map(([value, label]) => (
        <option key={value} value={value}>{label}</option>
      ))}
    </select>
  );
}
