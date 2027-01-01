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
    expect(row!.user_version).toBe(3);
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

describe('notes from a PDF', () => {
  it('saves a note with its objectives, links them to the chosen exams, and keeps note order', async () => {
    const course = await q.createCourse(db, 'Cardiology');
    const exam = await q.createExam(db, course, 'Midterm', '2026-12-18');
    const noteId = await q.createNoteWithObjectives(db, {
      courseId: course,
      title: 'Lecture 3',
      sourceFilename: 'lecture3.pdf',
      objectives: [
        { text: 'Page two idea', sourcePage: 2 },
        { text: 'Page one idea', sourcePage: 1 },
        { text: 'Added by hand', sourcePage: null },
      ],
      sharedObjectiveIds: [],
      examIds: [exam],
    });

    const [note] = await q.listNotes(db, course);
    expect(note).toMatchObject({ id: noteId, title: 'Lecture 3', page_count: 2, objective_count: 3 });

    const objectives = await q.listObjectives(db, course);
    // Same created_at, so ordered by page (no page first), which is the order the scheduler uses.
    expect(objectives.map((o) => o.text)).toEqual(['Added by hand', 'Page one idea', 'Page two idea']);
    expect(objectives.every((o) => o.note_id === noteId && o.exam_names === 'Midterm')).toBe(true);
  });

  it('can delete a note with or without its objectives', async () => {
    const course = await q.createCourse(db, 'Cardiology');
    const make = () =>
      q.createNoteWithObjectives(db, {
        courseId: course,
        title: 'N',
        sourceFilename: 'n.pdf',
        objectives: [{ text: 'A', sourcePage: 1 }],
        sharedObjectiveIds: [],
        examIds: [],
      });

    await q.deleteNote(db, await make(), false);
    expect(await count('notes')).toBe(0);
    expect((await q.listObjectives(db, course)).map((o) => o.note_id)).toEqual([null]);

    await q.deleteNote(db, await make(), true);
    expect(await count('objectives')).toBe(1); // only the one kept earlier
  });
});

describe('a second document that overlaps the first', () => {
  async function setUp() {
    const course = await q.createCourse(db, 'Cardiology');
    const midterm = await q.createExam(db, course, 'Midterm', '2026-12-18');
    const final = await q.createExam(db, course, 'Final', '2027-01-20');
    const base = { courseId: course, sourceFilename: 'x.pdf' };
    const first = await q.createNoteWithObjectives(db, {
      ...base,
      title: 'First',
      objectives: [{ text: 'Only in first', sourcePage: 1 }, { text: 'In both', sourcePage: 2 }],
      sharedObjectiveIds: [],
      examIds: [midterm],
    });
    const shared = (await q.listObjectives(db, course)).find((o) => o.text === 'In both')!.id;
    await recordReview(db, shared, 3, '2026-12-01');
    const second = await q.createNoteWithObjectives(db, {
      ...base,
      title: 'Second',
      objectives: [{ text: 'Only in second', sourcePage: 1 }],
      sharedObjectiveIds: [shared],
      examIds: [final],
    });
    const linksByText = async () =>
      Object.fromEntries((await q.listObjectives(db, course)).map((o) => [o.text, o.exam_names]));
    return { course, midterm, final, first, second, shared, linksByText };
  }

  it('adds no copy, keeps the rating, and links the shared objective to both exams', async () => {
    const { course, second, shared, linksByText } = await setUp();
    expect(await linksByText()).toEqual({
      'Only in first': 'Midterm',
      'In both': 'Midterm, Final',
      'Only in second': 'Final',
    });
    expect((await q.getObjective(db, shared))!.rating).toBe(3);
    expect((await q.listNotes(db, course)).map((n) => n.objective_count)).toEqual([2, 2]);
    expect((await q.listNoteObjectives(db, second)).map((o) => o.text).sort()).toEqual(['In both', 'Only in second']);
  });

  it('tags and untags a whole document, for several exams', async () => {
    const { midterm, final, first, second, linksByText } = await setUp();
    expect(await q.getNoteExamCounts(db, first)).toEqual(new Map([[midterm, 2], [final, 1]]));

    await q.setNoteExam(db, first, final, true);
    expect((await q.getNoteExamCounts(db, first)).get(final)).toBe(2);
    expect((await linksByText())['Only in first']).toBe('Midterm, Final');

    await q.setNoteExam(db, second, final, false);
    expect((await q.getNoteExamCounts(db, second)).get(final)).toBeUndefined();
    expect(await linksByText()).toEqual({
      'Only in first': 'Midterm, Final',
      'In both': 'Midterm',
      'Only in second': null,
    });
  });

  it('keeps a shared objective when the document it came from is deleted', async () => {
    const { first, second, linksByText } = await setUp();
    await q.deleteNote(db, first, true);
    expect(Object.keys(await linksByText()).sort()).toEqual(['In both', 'Only in second']);
    await q.deleteNote(db, second, true);
    expect(Object.keys(await linksByText())).toEqual(['In both']); // belongs to no document any more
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

  it('uses the saved previous review to lengthen the gap after repeated 4s', async () => {
    const course = await q.createCourse(db, 'Finals');
    const exam = await q.createExam(db, course, 'Final', '2027-12-01');
    const id = await q.createObjective(db, course, 'Text', [exam]);
    await recordReview(db, id, 4, '2026-12-01');
    expect((await q.getObjective(db, id))!.next_due).toBe('2026-12-08');
    await recordReview(db, id, 4, '2026-12-08');
    expect((await q.getObjective(db, id))!.next_due).toBe('2026-12-22');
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
