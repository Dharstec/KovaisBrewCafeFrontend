export type CsvCell = string | number | boolean | null | undefined;

/**
 * One CSV cell. Text that starts with = + - @ (or a tab / CR) is prefixed with '
 * so a spreadsheet never runs a customer name or a reason as a formula.
 */
export function csvCell(v: CsvCell): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(header: string[], rows: CsvCell[][]): string {
  return [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n');
}

/**
 * Save rows as a .csv file. Starts with a byte-order mark so Excel reads ₹
 * and Tamil names correctly. Does nothing during server-side rendering.
 */
export function downloadCsv(filename: string, header: string[], rows: CsvCell[][]): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob(['\ufeff' + toCsv(header, rows)], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
