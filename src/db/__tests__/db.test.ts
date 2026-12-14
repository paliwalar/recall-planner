import type { SQLiteDatabase } from 'expo-sqlite';

import { migrate } from '../migrations';
import * as q from '../queries';
import { loadSchedulerData, loadTodayPlan, recordReview, resetDatabase } from '../schedule';
import { getDailyMinutesCap, getSetting, getToday, setSetting } from '../settings';
import { openTestDb } from '../testing/testDb';

let db: SQLiteDatabase;

beforeEach(async () => {
  db = await openTestDb();
});

async function count(table: string): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`);
  return row!.n;
}

describe('migrations', () => {
  it('can run again without doing anything', async () => {
    await migrate(db);
    const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    expect(row!.user_version).toBe(2);
  });

  it('creates the default settings', async () => {
    expect(await getSetting(db, 'daily_minutes_cap')).toBe('45');
    expect(await getSetting(db, 'reminder_time')).toBe('07:30');
    expect(await getSetting(db, 'dev_today_override')).toBe('');
  });
});

describe('courses, exams and objectives', () => {
  it('lists exams by date and objectives with their exam names', async () => {
    const course = await q.createCourse(db, 'Cardiology');
    const final = await q.createExam(db, course, 'Final', '2027-01-20');
    const midterm = await q.createExam(db, course, 'Midterm', '2026-12-18');
    await q.createObjective(db, course, 'One', [final, midterm]);
    await q.createObjective(db, course, 'Two', []);

    expect((await q.listExams(db, course)).map((e) => e.name)).toEqual(['Midterm', 'Final']);
    const objectives = await q.listObjectives(db, course);
    expect(objectives.map((o) => o.exam_names)).toEqual(['Midterm, Final', null]);
    expect(objectives[0]).toMatchObject({ rating: 0, next_due: null, last_reviewed: null });

    const [summary] = await q.listCourses(db);
    expect(summary).toMatchObject({ name: 'Cardiology', exam_count: 2, objective_count: 2 });
  });

  it('edits objectives and their exam links', async () => {
    const course = await q.createCourse(db, 'Cardiology');
    const a = await q.createExam(db, course, 'A', '2026-12-18');
    const b = await q.createExam(db, course, 'B', '2027-01-20');
    const id = await q.createObjective(db, course, 'Old text', [a]);

    await q.updateObjective(db, id, 'New text', [b], 'Forgot preload');
    expect(await q.getObjective(db, id)).toMatchObject({ text: 'New text', recall_note: 'Forgot preload' });
    expect(await q.getObjectiveExamIds(db, id)).toEqual([b]);
  });

  it('keeps objectives when an exam is deleted, but removes the link', async () => {
    const course = await q.createCourse(db, 'Cardiology');
    const a = await q.createExam(db, course, 'A', '2026-12-18');
    const id = await q.createObjective(db, course, 'Text', [a]);

    await q.deleteExam(db, a);
    expect(await q.getObjective(db, id)).not.toBeNull();
    expect(await q.getObjectiveExamIds(db, id)).toEqual([]);
  });

  it('deletes everything under a course when the course is deleted', async () => {
    const course = await q.createCourse(db, 'Cardiology');
    const a = await q.createExam(db, course, 'A', '2026-12-18');
    const id = await q.createObjective(db, course, 'Text', [a]);
    await recordReview(db, id, 3, '2026-12-01');

    await q.deleteCourse(db, course);
    for (const table of ['courses', 'exams', 'objectives', 'objective_exams', 'reviews']) {
      expect(await count(table)).toBe(0);
    }
  });
});

describe('settings', () => {
  it('uses the override for today when one is set', async () => {
    await setSetting(db, 'dev_today_override', '2026-12-25');
    expect(await getToday(db)).toBe('2026-12-25');
    await setSetting(db, 'dev_today_override', '');
    expect(await getToday(db)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('falls back to 45 minutes when the cap is not a sensible number', async () => {
    await setSetting(db, 'daily_minutes_cap', '30');
    expect(await getDailyMinutesCap(db)).toBe(30);
    await setSetting(db, 'daily_minutes_cap', 'abc');
    expect(await getDailyMinutesCap(db)).toBe(45);
  });
});

describe('reviewing', () => {
  const TODAY = '2026-12-01';
  let objectiveIds: number[];

  beforeEach(async () => {
    await setSetting(db, 'dev_today_override', TODAY);
    const course = await q.createCourse(db, 'Cardiology');
    const exam = await q.createExam(db, course, 'Midterm', '2026-12-15'); // 14 days away
    objectiveIds = [];
    for (let i = 1; i <= 30; i++) {
      objectiveIds.push(await q.createObjective(db, course, `Objective ${i}`, [exam]));
    }
  });

  it("builds today's plan from the database", async () => {
    const { today, plan, reviewedTodayCount, courseCount } = await loadTodayPlan(db);
    expect(today).toBe(TODAY);
    expect(courseCount).toBe(1);
    expect(reviewedTodayCount).toBe(0);
    expect(plan.items.map((item) => item.objective.id)).toEqual(objectiveIds.slice(0, 3));
    expect(plan.totalMinutes).toBe(18);
    expect(plan.groups[0].exam.name).toBe('Cardiology – Midterm');
  });

  it('saves a rating with its next due date and a review log row', async () => {
    await recordReview(db, objectiveIds[0], 3, TODAY);
    // 14 days left, rating 3 → 4 days.
    expect(await q.getObjective(db, objectiveIds[0])).toMatchObject({
      rating: 3,
      last_reviewed: TODAY,
      next_due: '2026-12-05',
    });
    expect(await count('reviews')).toBe(1);
  });

  it('saves the "what I missed" note with a review, and keeps it when none is given', async () => {
    await recordReview(db, objectiveIds[0], 2, TODAY, 'Mixed up systole and diastole');
    expect((await q.getObjective(db, objectiveIds[0]))!.recall_note).toBe('Mixed up systole and diastole');
    await recordReview(db, objectiveIds[0], 3, '2026-12-03');
    expect((await q.getObjective(db, objectiveIds[0]))!.recall_note).toBe('Mixed up systole and diastole');
  });

  it('lists an exam\'s objectives weakest first', async () => {
    await recordReview(db, objectiveIds[0], 4, TODAY);
    await recordReview(db, objectiveIds[1], 1, TODAY);
    const { exams } = await loadSchedulerData(db);
    const ratings = (await q.listExamObjectives(db, exams[0].id)).map((o) => o.rating);
    expect(ratings.length).toBe(30);
    expect(ratings.slice(-2)).toEqual([1, 4]);
    expect(ratings[0]).toBe(0);
  });

  it('offers the next day as "review more" once today is finished, and forecasts the week', async () => {
    for (const id of objectiveIds.slice(0, 3)) await recordReview(db, id, 3, TODAY);
    const { plan, ahead, forecast } = await loadTodayPlan(db);
    expect(plan.items).toEqual([]);
    expect(ahead?.fromDate).toBe('2026-12-02');
    expect(ahead?.plan.items.map((item) => item.objective.id)).toEqual(objectiveIds.slice(3, 6));
    expect(forecast.length).toBe(8);
    expect(forecast[0].items).toEqual([]);
    expect(forecast[1].items.map((item) => item.objective.id)).toEqual(objectiveIds.slice(3, 6));

    // Doing that extra work today moves tomorrow's forecast on to the next objectives.
    for (const id of objectiveIds.slice(3, 6)) await recordReview(db, id, 3, TODAY);
    const later = await loadTodayPlan(db);
    expect(later.plan.items).toEqual([]);
    expect(later.forecast[1].items.some((item) => objectiveIds.slice(3, 6).includes(item.objective.id))).toBe(false);
  });

  it('shows only the rest of the plan after stopping a session halfway', async () => {
    await recordReview(db, objectiveIds[0], 2, TODAY);
    const { plan, reviewedTodayCount } = await loadTodayPlan(db);
    expect(reviewedTodayCount).toBe(1);
    expect(plan.items.map((item) => item.objective.id)).toEqual(objectiveIds.slice(1, 3));
  });

  it('has nothing more today once the plan is finished, and a new plan tomorrow', async () => {
    for (const id of objectiveIds.slice(0, 3)) await recordReview(db, id, 1, TODAY);
    expect((await loadTodayPlan(db)).plan.items).toEqual([]);

    await setSetting(db, 'dev_today_override', '2026-12-02');
    const tomorrow = await loadTodayPlan(db);
    // Yesterday's three were rated 1 → due again today, plus three new ones.
    expect(tomorrow.reviewedTodayCount).toBe(0);
    expect(tomorrow.plan.items.length).toBe(6);
    expect(tomorrow.plan.items.filter((item) => item.isNew).length).toBe(3);
  });

  it('loads exam links for the scheduler', async () => {
    const { exams, objectives } = await loadSchedulerData(db);
    expect(exams.length).toBe(1);
    expect(objectives.length).toBe(30);
    expect(objectives[0].examIds).toEqual([exams[0].id]);
  });

  it('reset wipes the data and restores default settings', async () => {
    await recordReview(db, objectiveIds[0], 3, TODAY);
    await setSetting(db, 'daily_minutes_cap', '90');
    await resetDatabase(db);
    for (const table of ['courses', 'exams', 'objectives', 'objective_exams', 'reviews']) {
      expect(await count(table)).toBe(0);
    }
    expect(await getSetting(db, 'daily_minutes_cap')).toBe('45');
    expect(await getSetting(db, 'dev_today_override')).toBe('');
  });
});
