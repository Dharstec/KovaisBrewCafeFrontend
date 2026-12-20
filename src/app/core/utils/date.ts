/**
 * Calendar dates as YYYY-MM-DD in the device's own time zone.
 * (toISOString() is UTC: in India it still says "yesterday" until 5:30 am.)
 */
export function localDateStr(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** The YYYY-MM-DD date n days after (or before, if negative) the given one. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return localDateStr(new Date(y, m - 1, d + n));
}

/** First day of the month of the given date, or of an offset month. */
export function monthStart(date: string, monthOffset = 0): string {
  const [y, m] = date.split('-').map(Number);
  return localDateStr(new Date(y, m - 1 + monthOffset, 1));
}

/** Last day of the month of the given date, or of an offset month. */
export function monthEnd(date: string, monthOffset = 0): string {
  const [y, m] = date.split('-').map(Number);
  return localDateStr(new Date(y, m + monthOffset, 0));
}
