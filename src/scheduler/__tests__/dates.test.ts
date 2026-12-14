import {
  addDays,
  daysBetween,
  formatDateForDisplay,
  fromDayNumber,
  isValidDate,
  localDateString,
  toDayNumber,
} from '../dates';

describe('day numbers', () => {
  it('round-trips dates', () => {
    expect(toDayNumber('1970-01-01')).toBe(0);
    expect(fromDayNumber(0)).toBe('1970-01-01');
    for (const date of ['2026-12-14', '2024-02-29', '2027-01-01', '2026-03-08']) {
      expect(fromDayNumber(toDayNumber(date))).toBe(date);
    }
  });
});

describe('addDays', () => {
  it('crosses month and year boundaries', () => {
    expect(addDays('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
  });

  it('handles leap years', () => {
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
  });

  it('is not thrown off by daylight-saving changes', () => {
    // US clocks go forward on 2026-03-08 and back on 2026-11-01;
    // EU clocks change on 2026-03-29 and 2026-10-25.
    expect(addDays('2026-03-07', 1)).toBe('2026-03-08');
    expect(addDays('2026-03-08', 1)).toBe('2026-03-09');
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-11-01', 1)).toBe('2026-11-02');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26');
  });
});

describe('daysBetween', () => {
  it('counts whole days, including across DST and year boundaries', () => {
    expect(daysBetween('2026-12-14', '2026-12-14')).toBe(0);
    expect(daysBetween('2026-12-14', '2026-12-18')).toBe(4);
    expect(daysBetween('2026-12-18', '2026-12-14')).toBe(-4);
    expect(daysBetween('2026-03-01', '2026-03-31')).toBe(30);
    expect(daysBetween('2026-10-20', '2026-11-05')).toBe(16);
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysBetween('2024-01-01', '2025-01-01')).toBe(366);
  });
});

describe('isValidDate', () => {
  it('accepts real dates', () => {
    expect(isValidDate('2026-12-18')).toBe(true);
    expect(isValidDate('2024-02-29')).toBe(true);
  });

  it('rejects impossible or badly formatted dates', () => {
    expect(isValidDate('2026-02-30')).toBe(false);
    expect(isValidDate('2026-02-29')).toBe(false);
    expect(isValidDate('2026-13-01')).toBe(false);
    expect(isValidDate('2026-00-10')).toBe(false);
    expect(isValidDate('2026-12-00')).toBe(false);
    expect(isValidDate('2026-1-5')).toBe(false);
    expect(isValidDate('18/12/2026')).toBe(false);
    expect(isValidDate('')).toBe(false);
  });
});

describe('localDateString', () => {
  it('uses the local calendar date, even late in the evening', () => {
    expect(localDateString(new Date(2026, 11, 14, 23, 59))).toBe('2026-12-14');
    expect(localDateString(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
  });
});

describe('formatDateForDisplay', () => {
  it('shows weekday, day, month and year', () => {
    expect(formatDateForDisplay('2026-12-14')).toBe('Mon 14 Dec 2026');
    expect(formatDateForDisplay('2026-12-18')).toBe('Fri 18 Dec 2026');
    expect(formatDateForDisplay('1970-01-01')).toBe('Thu 1 Jan 1970');
  });
});
