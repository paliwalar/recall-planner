import { addDays, daysBetween } from './dates';
import { examFor, nextDueAfterReview } from './review';
import type {
  AheadPlan,
  BehindWarning,
  ExamGroup,
  ForecastDay,
  Plan,
  PlanItem,
  ReviewedToday,
  SchedulerExam,
  SchedulerObjective,
} from './types';

/** Estimated minutes to review one objective, by its current rating (0 = new). */
const MINUTES_BY_RATING = [6, 5, 4, 3, 2];

export function estimateMinutes(rating: number): number {
  return MINUTES_BY_RATING[rating];
}

/**
 * How many new (unrated) objectives to introduce per day for one exam, so
 * that all of them have been seen at least two days before it.
 */
export function newPerDay(unratedCount: number, daysLeft: number): number {
  return Math.ceil(unratedCount / Math.max(1, daysLeft - 2));
}

function byExamDate(a: SchedulerExam, b: SchedulerExam): number {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id;
}

/** Stable order for introducing new objectives: keeps the order of the notes. */
function byIntroductionOrder(a: SchedulerObjective, b: SchedulerObjective): number {
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  const pageA = a.sourcePage ?? 0;
  const pageB = b.sourcePage ?? 0;
  if (pageA !== pageB) return pageA - pageB;
  return a.id - b.id;
}

type Candidate = PlanItem & { daysLeft: number };

/**
 * Most urgent first. Priority = (5 − rating) × 1 / (daysLeft + 1).
 * The two fractions are compared by cross-multiplying, which avoids
 * decimal rounding and keeps the order fully deterministic.
 */
function byPriority(a: Candidate, b: Candidate): number {
  const left = (5 - a.objective.rating) * (b.daysLeft + 1);
  const right = (5 - b.objective.rating) * (a.daysLeft + 1);
  if (left !== right) return right - left; // higher priority first
  if (a.exam.date !== b.exam.date) return a.exam.date < b.exam.date ? -1 : 1;
  if (a.objective.rating !== b.objective.rating) return a.objective.rating - b.objective.rating;
  // Longest-unreviewed first. Without this, when more is due than fits in a
  // day, the same low-id objectives would win every day and the rest would
  // never get their final review before the exam.
  const lastA = a.objective.lastReviewed ?? '';
  const lastB = b.objective.lastReviewed ?? '';
  if (lastA !== lastB) return lastA < lastB ? -1 : 1;
  return a.objective.id - b.objective.id;
}

export type PlanInput = {
  today: string;
  exams: SchedulerExam[];
  objectives: SchedulerObjective[];
  dailyMinutesCap: number;
  /**
   * Reviews already done today. With these, building the plan again later in
   * the day gives "what's left for today" instead of a brand-new full plan.
   * Leave empty when planning a future day.
   */
  reviewedToday?: ReviewedToday[];
};

export function buildPlan(input: PlanInput): Plan {
  const { today, exams, objectives, dailyMinutesCap } = input;
  const reviewedToday = input.reviewedToday ?? [];
  const examsById = new Map(exams.map((exam) => [exam.id, exam]));

  // Which exam each objective is currently aimed at (objectives with no
  // upcoming exam are left out of everything below).
  const target = new Map<number, SchedulerExam>();
  for (const objective of objectives) {
    const exam = examFor(objective, examsById, today);
    if (exam) target.set(objective.id, exam);
  }

  // What has already been done today.
  let minutesDoneToday = 0;
  const introducedToday = new Map<number, number>(); // exam id → new objectives started today
  for (const review of reviewedToday) {
    minutesDoneToday += estimateMinutes(review.previousRating);
    const exam = target.get(review.objectiveId);
    if (review.previousRating === 0 && exam) {
      introducedToday.set(exam.id, (introducedToday.get(exam.id) ?? 0) + 1);
    }
  }

  // ---- Step 1: candidates ----
  const candidates: Candidate[] = [];
  const unratedByExam = new Map<number, SchedulerObjective[]>();

  for (const objective of objectives) {
    const exam = target.get(objective.id);
    if (!exam || exam.date === today) continue; // exam day: left out of the plan
    if (objective.rating === 0) {
      const list = unratedByExam.get(exam.id) ?? [];
      list.push(objective);
      unratedByExam.set(exam.id, list);
    } else if (objective.nextDue === null || objective.nextDue <= today) {
      candidates.push({
        objective,
        exam,
        daysLeft: daysBetween(today, exam.date),
        minutes: estimateMinutes(objective.rating),
        isNew: false,
      });
    }
  }

  // Each exam's daily quota of new objectives, minus any already started today.
  for (const [examId, unrated] of unratedByExam) {
    const exam = examsById.get(examId)!;
    const daysLeft = daysBetween(today, exam.date);
    const alreadyIntroduced = introducedToday.get(examId) ?? 0;
    const quota = newPerDay(unrated.length + alreadyIntroduced, daysLeft) - alreadyIntroduced;
    unrated.sort(byIntroductionOrder);
    for (const objective of unrated.slice(0, Math.max(0, quota))) {
      candidates.push({ objective, exam, daysLeft, minutes: estimateMinutes(0), isNew: true });
    }
  }

  // ---- Steps 2–5: sort by priority, then take items until the cap is reached ----
  candidates.sort(byPriority);
  const budget = dailyMinutesCap - minutesDoneToday;
  const chosen: Candidate[] = [];
  let totalMinutes = 0;
  for (const candidate of candidates) {
    if (totalMinutes + candidate.minutes > budget) {
      // Always include at least one item per day, even with a tiny cap.
      const nothingYetToday = chosen.length === 0 && minutesDoneToday === 0;
      if (nothingYetToday) {
        chosen.push(candidate);
        totalMinutes += candidate.minutes;
      }
      break; // everything else rolls over to tomorrow (nothing is written)
    }
    chosen.push(candidate);
    totalMinutes += candidate.minutes;
  }

  // ---- Step 7: group by exam, exams sorted by date ----
  const groupsByExam = new Map<number, ExamGroup>();
  for (const { daysLeft, ...item } of chosen) {
    let group = groupsByExam.get(item.exam.id);
    if (!group) {
      group = { exam: item.exam, daysLeft, items: [] };
      groupsByExam.set(item.exam.id, group);
    }
    group.items.push(item);
  }
  const groups = [...groupsByExam.values()].sort((a, b) => byExamDate(a.exam, b.exam));

  return {
    groups,
    items: groups.flatMap((group) => group.items),
    totalMinutes,
    examsToday: exams.filter((exam) => exam.date === today).sort(byExamDate),
    warnings: behindScheduleWarnings(today, exams, objectives, target, dailyMinutesCap),
  };
}

/**
 * For each upcoming exam: is there more work left than there are minutes?
 * Work for earlier exams is counted too, because exams close together have
 * to share the same daily minutes.
 */
function behindScheduleWarnings(
  today: string,
  exams: SchedulerExam[],
  objectives: SchedulerObjective[],
  target: Map<number, SchedulerExam>,
  dailyMinutesCap: number
): BehindWarning[] {
  const workByExam = new Map<number, number>();
  for (const objective of objectives) {
    const exam = target.get(objective.id);
    if (!exam || exam.date === today) continue;
    const reviewsNeeded = objective.rating <= 2 ? 2 : 1;
    const work = estimateMinutes(objective.rating) * reviewsNeeded;
    workByExam.set(exam.id, (workByExam.get(exam.id) ?? 0) + work);
  }

  const warnings: BehindWarning[] = [];
  let minutesNeeded = 0; // running total: this exam plus all earlier ones
  for (const exam of exams.filter((e) => e.date > today).sort(byExamDate)) {
    minutesNeeded += workByExam.get(exam.id) ?? 0;
    const minutesAvailable = daysBetween(today, exam.date) * dailyMinutesCap;
    if (minutesNeeded > minutesAvailable) warnings.push({ exam, minutesNeeded, minutesAvailable });
  }
  return warnings;
}

/**
 * "Review more": extra work to offer once today's plan is finished. It is
 * simply the plan of the next day that has anything in it, done early.
 * Objectives already reviewed today are never offered again.
 * Returns null if there is nothing coming up in the next `maxDaysAhead` days.
 */
export function buildAheadPlan(input: PlanInput, maxDaysAhead = 14): AheadPlan | null {
  const reviewedIds = new Set((input.reviewedToday ?? []).map((review) => review.objectiveId));
  const objectives = input.objectives.filter((objective) => !reviewedIds.has(objective.id));
  for (let offset = 1; offset <= maxDaysAhead; offset++) {
    const fromDate = addDays(input.today, offset);
    const plan = buildPlan({ ...input, today: fromDate, objectives, reviewedToday: [] });
    if (plan.items.length > 0) return { fromDate, plan };
  }
  return null;
}

/** In a forecast, a new objective is assumed to be rated this the first time. */
const ASSUMED_FIRST_RATING = 3;

/**
 * An estimate of the coming days, starting with today. It assumes each day's
 * plan gets finished, that already-rated objectives keep their current
 * rating, and that new ones are rated 3. Nothing is saved: it works on copies.
 */
export function forecastDays(input: PlanInput, days: number): ForecastDay[] {
  const objectives = input.objectives.map((objective) => ({ ...objective }));
  const forecast: ForecastDay[] = [];

  for (let offset = 0; offset < days; offset++) {
    const date = addDays(input.today, offset);
    const plan = buildPlan({
      ...input,
      today: date,
      objectives,
      reviewedToday: offset === 0 ? input.reviewedToday : [],
    });
    forecast.push({
      date,
      // Copies, because the objectives are changed below to pretend the day happened.
      items: plan.items.map((item) => ({ ...item, objective: { ...item.objective } })),
      totalMinutes: plan.totalMinutes,
      examsToday: plan.examsToday,
    });
    for (const { objective, exam } of plan.items) {
      const rating = objective.rating === 0 ? ASSUMED_FIRST_RATING : objective.rating;
      // Worked out first, because it needs the rating and date from before this review.
      objective.nextDue = nextDueAfterReview(rating, date, exam.date, objective);
      objective.rating = rating;
      objective.lastReviewed = date;
    }
  }
  return forecast;
}

/**
 * Percentage (0–100) of the objectives linked to an exam that are rated 3 or 4.
 * Unrated counts as not ready. Null if the exam has no objectives.
 */
export function examReadiness(examId: number, objectives: SchedulerObjective[]): number | null {
  const linked = objectives.filter((objective) => objective.examIds.includes(examId));
  if (linked.length === 0) return null;
  const ready = linked.filter((objective) => objective.rating >= 3).length;
  return Math.round((ready / linked.length) * 100);
}
