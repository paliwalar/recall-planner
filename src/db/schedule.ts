// The bridge between the database and the pure scheduler in src/scheduler/:
// loads plain data out of SQLite, hands it to the scheduler, saves the result.
import type { SQLiteDatabase } from 'expo-sqlite';

import { buildAheadPlan, buildPlan, forecastDays } from '@/scheduler/plan';
import { examFor, nextDueAfterReview, type PreviousReview } from '@/scheduler/review';
import type {
  AheadPlan,
  ForecastDay,
  Plan,
  ReviewedToday,
  SchedulerExam,
  SchedulerObjective,
} from '@/scheduler/types';

import { getDailyMinutesCap, getToday } from './settings';

export type SchedulerData = { exams: SchedulerExam[]; objectives: SchedulerObjective[] };

/** Every exam and objective in the app (all courses), in the scheduler's format. */
export async function loadSchedulerData(db: SQLiteDatabase): Promise<SchedulerData> {
  const exams = await db.getAllAsync<SchedulerExam>(
    // The course name is included so "Midterm" in two courses can be told apart.
    `SELECT e.id, c.name || ' – ' || e.name AS name, e.date
     FROM exams e JOIN courses c ON c.id = e.course_id`
  );
  const rows = await db.getAllAsync<{
    id: number;
    text: string;
    rating: number;
    last_reviewed: string | null;
    next_due: string | null;
    created_at: string;
    source_page: number | null;
  }>('SELECT id, text, rating, last_reviewed, next_due, created_at, source_page FROM objectives');
  const links = await db.getAllAsync<{ objective_id: number; exam_id: number }>(
    'SELECT objective_id, exam_id FROM objective_exams'
  );

  const examIdsByObjective = new Map<number, number[]>();
  for (const link of links) {
    const list = examIdsByObjective.get(link.objective_id) ?? [];
    list.push(link.exam_id);
    examIdsByObjective.set(link.objective_id, list);
  }

  const objectives = rows.map((row) => ({
    id: row.id,
    text: row.text,
    rating: row.rating,
    lastReviewed: row.last_reviewed,
    nextDue: row.next_due,
    createdAt: row.created_at,
    sourcePage: row.source_page,
    examIds: examIdsByObjective.get(row.id) ?? [],
  }));
  return { exams, objectives };
}

/** Reviews already saved today, each with the rating the objective had before it. */
async function loadReviewedToday(db: SQLiteDatabase, today: string): Promise<ReviewedToday[]> {
  return db.getAllAsync<ReviewedToday>(
    `SELECT r.objective_id AS objectiveId,
            COALESCE((SELECT earlier.rating FROM reviews earlier
                      WHERE earlier.objective_id = r.objective_id AND earlier.id < r.id
                      ORDER BY earlier.id DESC LIMIT 1), 0) AS previousRating
     FROM reviews r
     WHERE r.reviewed_on = ?`,
    today
  );
}

export type TodayPlan = {
  today: string;
  plan: Plan;
  /** Extra work to offer when today's plan is finished ("Review more"); null if there is none. */
  ahead: AheadPlan | null;
  /** Estimate for today and the next 7 days. */
  forecast: ForecastDay[];
  reviewedTodayCount: number;
  courseCount: number;
};

/** Everything the Today and Review screens need. */
export async function loadTodayPlan(db: SQLiteDatabase): Promise<TodayPlan> {
  const today = await getToday(db);
  const [data, dailyMinutesCap, reviewedToday, courses] = await Promise.all([
    loadSchedulerData(db),
    getDailyMinutesCap(db),
    loadReviewedToday(db, today),
    db.getFirstAsync<{ count: number }>('SELECT COUNT(*) AS count FROM courses'),
  ]);
  const input = { today, ...data, dailyMinutesCap, reviewedToday };
  return {
    today,
    plan: buildPlan(input),
    ahead: buildAheadPlan(input),
    forecast: forecastDays(input, 8),
    reviewedTodayCount: reviewedToday.length,
    courseCount: courses?.count ?? 0,
  };
}

/**
 * Saves one self-graded review (rating 1–4) straight away.
 * `recallNote` is the user's "what I missed" note; leave it out to keep the existing one.
 */
export async function recordReview(
  db: SQLiteDatabase,
  objectiveId: number,
  rating: number,
  today: string,
  recallNote?: string
): Promise<void> {
  // The exams this objective is linked to decide when it comes back.
  const exams = await db.getAllAsync<SchedulerExam>(
    `SELECT e.id, e.name, e.date FROM exams e
     JOIN objective_exams oe ON oe.exam_id = e.id
     WHERE oe.objective_id = ?`,
    objectiveId
  );
  const examsById = new Map(exams.map((exam) => [exam.id, exam]));
  const target = examFor({ examIds: exams.map((exam) => exam.id) }, examsById, today);
  // The rating and date before this review: repeated 4s earn longer gaps.
  const previous = await db.getFirstAsync<PreviousReview>(
    'SELECT rating, last_reviewed AS lastReviewed FROM objectives WHERE id = ?',
    objectiveId
  );
  const nextDue = nextDueAfterReview(rating, today, target?.date ?? null, previous);

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE objectives SET rating = ?, last_reviewed = ?, next_due = ? WHERE id = ?',
      rating,
      today,
      nextDue,
      objectiveId
    );
    if (recallNote !== undefined) {
      await db.runAsync('UPDATE objectives SET recall_note = ? WHERE id = ?', recallNote, objectiveId);
    }
    await db.runAsync(
      'INSERT INTO reviews (objective_id, rating, reviewed_on, created_at) VALUES (?, ?, ?, ?)',
      objectiveId,
      rating,
      today,
      new Date().toISOString()
    );
  });
}

/** Developer tool: wipes all courses, exams, objectives and reviews, and restores default settings. */
export async function resetDatabase(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.execAsync(`
      DELETE FROM courses;  -- cascades to exams, notes, objectives, links and reviews
      UPDATE settings SET value = '45' WHERE key = 'daily_minutes_cap';
      UPDATE settings SET value = '07:30' WHERE key = 'reminder_time';
      UPDATE settings SET value = '' WHERE key = 'dev_today_override';
    `);
  });
}
