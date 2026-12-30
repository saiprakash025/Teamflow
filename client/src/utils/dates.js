// Due dates are calendar days stored as UTC midnight. Read the day from the string so
// that no time zone can shift it.
export const dayKey = (iso) => (iso ? iso.slice(0, 10) : '');

export function formatDay(iso) {
  if (!iso) return '';
  const [y, m, d] = dayKey(iso).split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString();
}

// The viewer's own calendar date as YYYY-MM-DD.
export function localDay(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
