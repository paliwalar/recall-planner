import { addDays, daysBetween } from './dates';
import type { SchedulerExam, SchedulerObjective } from './types';

/** Days until the next review, by rating, before any exam-related capping. */
const BASE_INTERVAL_DAYS: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 7 };

/** Longest gap that repeated 4s can grow to. */
const MAX_INTERVAL_DAYS = 28;

/** A gap is never more than this fraction (one third) of the days left before the exam. */
const EXAM_FRACTION = 3;

/** What an objective looked like just before the review being saved. */
export type PreviousReview = Pick<SchedulerObjective, 'rating' | 'lastReviewed'>;

/**
 * Days until the next review, before the exam is taken into account.
 * A 4 following a 4 doubles the gap that was just remembered: 7, 14, 28 days
 * when reviews are on time. It uses the real gap rather than counting 4s, so
 * several 4s on neighbouring days don't add up to a long gap.
 */
function plainInterval(rating: number, today: string, previous: PreviousReview | null): number {
  const base = BASE_INTERVAL_DAYS[rating];
  if (base === undefined) throw new Error(`Rating must be 1-4, got ${rating}`);
  if (rating !== 4 || previous?.rating !== 4 || previous.lastReviewed === null) return base;

  const rememberedFor = daysBetween(previous.lastReviewed, today);
  return Math.min(MAX_INTERVAL_DAYS, Math.max(base, rememberedFor * 2));
}

/**
 * The exam an objective is currently being prepared for: its nearest linked
 * exam that hasn't happened yet (an exam today still counts). Null if none.
 */
export function examFor(
  objective: Pick<SchedulerObjective, 'examIds'>,
  examsById: Map<number, SchedulerExam>,
  today: string
): SchedulerExam | null {
  let nearest: SchedulerExam | null = null;
  for (const examId of objective.examIds) {
    const exam = examsById.get(examId);
    if (!exam || exam.date < today) continue; // "YYYY-MM-DD" strings compare correctly as text
    const isNearer =
      nearest === null || exam.date < nearest.date || (exam.date === nearest.date && exam.id < nearest.id);
    if (isNearer) nearest = exam;
  }
  return nearest;
}

/**
 * When an objective should come back after being rated 1–4 today.
 * `examDate` is the date of examFor(objective), or null if it has none.
 * `previous` is the objective as it was before this review (null if it was new).
 */
export function nextDueAfterReview(
  rating: number,
  today: string,
  examDate: string | null,
  previous: PreviousReview | null = null
): string {
  const base = plainInterval(rating, today, previous);

  // No upcoming exam: nothing to aim for, so just use the plain interval.
  if (examDate === null) return addDays(today, base);

  const daysLeft = daysBetween(today, examDate);
  const dayBeforeExam = addDays(examDate, -1);

  // Already the day before the exam (or later): no more reviews before this
  // exam. The day after it, the objective comes back for a later linked exam
  // if there is one; otherwise it drops out of the plans.
  if (today >= dayBeforeExam) return addDays(examDate, 1);

  // Shorten the interval as the exam approaches...
  const interval = Math.min(base, Math.max(1, Math.floor(daysLeft / EXAM_FRACTION)));
  const due = addDays(today, interval);

  // ...and guarantee one final review on the day before the exam.
  return due > dayBeforeExam ? dayBeforeExam : due;
}
