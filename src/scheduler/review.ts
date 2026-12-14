import { addDays, daysBetween } from './dates';
import type { SchedulerExam, SchedulerObjective } from './types';

/** Days until the next review, by rating, before any exam-related capping. */
const BASE_INTERVAL_DAYS: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 7 };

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
 */
export function nextDueAfterReview(rating: number, today: string, examDate: string | null): string {
  const base = BASE_INTERVAL_DAYS[rating];
  if (base === undefined) throw new Error(`Rating must be 1-4, got ${rating}`);

  // No upcoming exam: nothing to aim for, so just use the plain interval.
  if (examDate === null) return addDays(today, base);

  const daysLeft = daysBetween(today, examDate);
  const dayBeforeExam = addDays(examDate, -1);

  // Already the day before the exam (or later): no more reviews before this
  // exam. The day after it, the objective comes back for a later linked exam
  // if there is one; otherwise it drops out of the plans.
  if (today >= dayBeforeExam) return addDays(examDate, 1);

  // Shorten the interval as the exam approaches...
  const interval = Math.min(base, Math.max(1, Math.floor(daysLeft / 2)));
  const due = addDays(today, interval);

  // ...and guarantee one final review on the day before the exam.
  return due > dayBeforeExam ? dayBeforeExam : due;
}
