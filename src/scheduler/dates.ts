// Date helpers. Every date in the app is a local calendar date stored as a
// "YYYY-MM-DD" string. To do arithmetic we convert to a "day number" (days
// since 1970-01-01, counted in UTC). UTC has no daylight-saving time, so
// adding days can never be off by one when the clocks change.

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad(n: number, length: number): string {
  return String(n).padStart(length, '0');
}

/** "2026-12-14" → number of days since 1970-01-01. */
export function toDayNumber(date: string): number {
  const [year, month, day] = date.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / MS_PER_DAY);
}

/** Number of days since 1970-01-01 → "2026-12-14". */
export function fromDayNumber(dayNumber: number): string {
  const d = new Date(dayNumber * MS_PER_DAY);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`;
}

/** True only for a real calendar date written exactly as YYYY-MM-DD. */
export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  if (date < '1970-01-01') return false;
  // Converting there and back changes impossible dates (e.g. Feb 30 → Mar 2).
  return fromDayNumber(toDayNumber(date)) === date;
}

export function addDays(date: string, days: number): string {
  return fromDayNumber(toDayNumber(date) + days);
}

/** Days from `from` until `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return toDayNumber(to) - toDayNumber(from);
}

/** The device's local calendar date for a given moment. */
export function localDateString(now: Date): string {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1, 2)}-${pad(now.getDate(), 2)}`;
}

/** "2026-12-18" → "Fri 18 Dec 2026", for showing to the user. */
export function formatDateForDisplay(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  // 1970-01-01 (day number 0) was a Thursday, which is index 4.
  const weekday = WEEKDAYS[(((toDayNumber(date) + 4) % 7) + 7) % 7];
  return `${weekday} ${day} ${MONTHS[month - 1]} ${year}`;
}
