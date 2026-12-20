import { change, dayShort, rupees, time12 } from './dashboard.page';

describe('Dashboard number formats', () => {

  it('writes money the Indian way, whole rupees unless asked for paise', () => {
    expect(rupees(123456.7)).toBe('₹1,23,457');
    expect(rupees(123456.7, true)).toBe('₹1,23,456.7');
    expect(rupees(-500)).toBe('−₹500');
    expect(rupees(undefined)).toBe('₹0');
  });

  it('gives the change against the day before, or nothing when there is nothing to compare', () => {
    expect(change(380, 300, 'yesterday')).toEqual(jasmine.objectContaining({ dir: 'up', text: '27%' }));
    expect(change(103, 100, 'yesterday')?.text).toBe('3%');
    expect(change(0, 40, 'yesterday')).toEqual(jasmine.objectContaining({ dir: 'down', text: '100%' }));
    expect(change(100.2, 100, 'yesterday')?.dir).toBe('same');
    expect(change(50, 0, 'yesterday')).toBeNull();
    expect(change(380, 300, 'yesterday by this time')?.title).toBe('27% more than yesterday by this time');
  });

  it('shows 12-hour times and short day names', () => {
    expect(time12('14:05')).toBe('2:05 pm');
    expect(time12('00:30')).toBe('12:30 am');
    expect(time12('12:00')).toBe('12:00 pm');
    expect(time12(null)).toBe('');
    expect(dayShort('2026-12-19')).toBe('Sat 19 Dec');
  });
});
