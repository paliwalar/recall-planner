// Plain data the scheduler works with. Nothing in src/scheduler/ reads the
// clock or the database: "today" and all data are passed in as arguments.

export type SchedulerExam = {
  id: number;
  name: string;
  date: string; // YYYY-MM-DD
};

export type SchedulerObjective = {
  id: number;
  text: string;
  rating: number; // 0 = not yet reviewed, 1–4 = self-graded
  lastReviewed: string | null; // YYYY-MM-DD
  nextDue: string | null; // YYYY-MM-DD; null while rating is 0
  createdAt: string;
  sourcePage: number | null;
  examIds: number[]; // exams this objective is linked to
};

/** A review that already happened today (so the plan doesn't count it twice). */
export type ReviewedToday = {
  objectiveId: number;
  previousRating: number; // the rating before that review; 0 = it was new
};

export type PlanItem = {
  objective: SchedulerObjective;
  exam: SchedulerExam; // the exam this objective is currently being prepared for
  minutes: number;
  isNew: boolean;
};

export type ExamGroup = {
  exam: SchedulerExam;
  daysLeft: number;
  items: PlanItem[];
};

export type BehindWarning = {
  exam: SchedulerExam;
  minutesNeeded: number;
  minutesAvailable: number;
};

/** Extra work pulled forward from a later day ("Review more"). */
export type AheadPlan = {
  fromDate: string; // the day this work was originally planned for
  plan: Plan;
};

/** One day of the week-ahead estimate. */
export type ForecastDay = {
  date: string;
  items: PlanItem[];
  totalMinutes: number;
  examsToday: SchedulerExam[];
};

export type Plan = {
  /** Today's objectives grouped by exam, exams sorted by date. */
  groups: ExamGroup[];
  /** The same objectives as one list, in the order they should be reviewed. */
  items: PlanItem[];
  totalMinutes: number;
  /** Exams happening today (their objectives are left out of the plan). */
  examsToday: SchedulerExam[];
  warnings: BehindWarning[];
};
