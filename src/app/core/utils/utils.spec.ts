import { csvCell, toCsv } from './csv';
import { addDays, localDateStr, monthEnd, monthStart } from './date';

describe('csv helpers', () => {
  it('quotes commas, quotes and new lines', () => {
    expect(csvCell('Tea, hot')).toBe('"Tea, hot"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('a\nb')).toBe('"a\nb"');
  });

  it('stops spreadsheet formulas in text but keeps negative numbers', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell(-12.5)).toBe('-12.5');
  });

  it('builds rows with CRLF line ends', () => {
    expect(toCsv(['A', 'B'], [[1, null], [true, 'x']])).toBe('A,B\r\n1,\r\nYes,x');
  });
});

describe('date helpers', () => {
  it('uses the local calendar date', () => {
    expect(localDateStr(new Date(2026, 0, 5, 1, 30))).toBe('2026-01-05');
  });

  it('adds days across months and years', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('finds month starts and ends', () => {
    expect(monthStart('2026-12-20')).toBe('2026-12-01');
    expect(monthStart('2026-01-15', -1)).toBe('2025-12-01');
    expect(monthEnd('2026-12-20', -10)).toBe('2026-02-28');
    expect(monthEnd('2024-02-10')).toBe('2024-02-29');
  });
});
