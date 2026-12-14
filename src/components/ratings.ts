/** The four self-grades, shown on the Review screen and in lists. */
export const RATINGS = [
  { value: 1, label: "Couldn't recall", color: '#c62828' },
  { value: 2, label: 'Shaky', color: '#e07b00' },
  { value: 3, label: 'Mostly solid', color: '#2e7d32' },
  { value: 4, label: 'Could teach it', color: '#0a66d8' },
];

/** "Not reviewed yet" or e.g. "Rated 3 · Mostly solid". */
export function describeRating(rating: number): string {
  const match = RATINGS.find((r) => r.value === rating);
  return match ? `Rated ${match.value} · ${match.label}` : 'Not reviewed yet';
}
