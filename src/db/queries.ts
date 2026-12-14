// All the SQL the screens need, in one place. Every function takes the open
// database as its first argument (screens get it from useSQLiteContext()).
import type { SQLiteDatabase } from 'expo-sqlite';

export type Course = { id: number; name: string; created_at: string };
export type CourseSummary = Course & { exam_count: number; objective_count: number };
export type Exam = { id: number; course_id: number; name: string; date: string; created_at: string };
export type Objective = {
  id: number;
  course_id: number;
  note_id: number | null;
  text: string;
  source_page: number | null;
  rating: number;
  last_reviewed: string | null;
  next_due: string | null;
  created_at: string;
  recall_note: string; // the user's own "what I missed" note; '' if none
};
/** An objective plus the names of the exams it is linked to (for lists). */
export type ObjectiveListItem = Objective & { exam_names: string | null };

function nowIso(): string {
  return new Date().toISOString();
}

// ---------- Courses ----------

export function listCourses(db: SQLiteDatabase): Promise<CourseSummary[]> {
  return db.getAllAsync<CourseSummary>(
    `SELECT c.*,
            (SELECT COUNT(*) FROM exams e WHERE e.course_id = c.id) AS exam_count,
            (SELECT COUNT(*) FROM objectives o WHERE o.course_id = c.id) AS objective_count
     FROM courses c
     ORDER BY c.name COLLATE NOCASE, c.id`
  );
}

export function getCourse(db: SQLiteDatabase, id: number): Promise<Course | null> {
  return db.getFirstAsync<Course>('SELECT * FROM courses WHERE id = ?', id);
}

export async function createCourse(db: SQLiteDatabase, name: string): Promise<number> {
  const result = await db.runAsync('INSERT INTO courses (name, created_at) VALUES (?, ?)', name, nowIso());
  return result.lastInsertRowId;
}

export async function renameCourse(db: SQLiteDatabase, id: number, name: string): Promise<void> {
  await db.runAsync('UPDATE courses SET name = ? WHERE id = ?', name, id);
}

/** Also deletes the course's exams, notes, objectives and links (ON DELETE CASCADE). */
export async function deleteCourse(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM courses WHERE id = ?', id);
}

// ---------- Exams ----------

export function listExams(db: SQLiteDatabase, courseId: number): Promise<Exam[]> {
  return db.getAllAsync<Exam>('SELECT * FROM exams WHERE course_id = ? ORDER BY date, id', courseId);
}

export function getExam(db: SQLiteDatabase, id: number): Promise<Exam | null> {
  return db.getFirstAsync<Exam>('SELECT * FROM exams WHERE id = ?', id);
}

export async function createExam(
  db: SQLiteDatabase,
  courseId: number,
  name: string,
  date: string
): Promise<number> {
  const result = await db.runAsync(
    'INSERT INTO exams (course_id, name, date, created_at) VALUES (?, ?, ?, ?)',
    courseId,
    name,
    date,
    nowIso()
  );
  return result.lastInsertRowId;
}

export async function updateExam(db: SQLiteDatabase, id: number, name: string, date: string): Promise<void> {
  await db.runAsync('UPDATE exams SET name = ?, date = ? WHERE id = ?', name, date, id);
}

/** Objectives are kept; only their links to this exam are removed. */
export async function deleteExam(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM exams WHERE id = ?', id);
}

// ---------- Objectives ----------

export function listObjectives(db: SQLiteDatabase, courseId: number): Promise<ObjectiveListItem[]> {
  // Same stable order the scheduler will use: oldest first, then page, then id.
  return db.getAllAsync<ObjectiveListItem>(
    `SELECT o.*,
            (SELECT GROUP_CONCAT(name, ', ')
             FROM (SELECT e.name FROM objective_exams oe
                   JOIN exams e ON e.id = oe.exam_id
                   WHERE oe.objective_id = o.id
                   ORDER BY e.date, e.id)) AS exam_names
     FROM objectives o
     WHERE o.course_id = ?
     ORDER BY o.created_at, o.source_page, o.id`,
    courseId
  );
}

export function getObjective(db: SQLiteDatabase, id: number): Promise<Objective | null> {
  return db.getFirstAsync<Objective>('SELECT * FROM objectives WHERE id = ?', id);
}

export async function getObjectiveExamIds(db: SQLiteDatabase, objectiveId: number): Promise<number[]> {
  const rows = await db.getAllAsync<{ exam_id: number }>(
    'SELECT exam_id FROM objective_exams WHERE objective_id = ?',
    objectiveId
  );
  return rows.map((row) => row.exam_id);
}

async function setObjectiveExams(db: SQLiteDatabase, objectiveId: number, examIds: number[]): Promise<void> {
  await db.runAsync('DELETE FROM objective_exams WHERE objective_id = ?', objectiveId);
  for (const examId of examIds) {
    await db.runAsync('INSERT INTO objective_exams (objective_id, exam_id) VALUES (?, ?)', objectiveId, examId);
  }
}

/** The objectives linked to one exam, weakest first (unrated, then 1, 2, 3, 4). */
export function listExamObjectives(db: SQLiteDatabase, examId: number): Promise<Objective[]> {
  return db.getAllAsync<Objective>(
    `SELECT o.* FROM objectives o
     JOIN objective_exams oe ON oe.objective_id = o.id
     WHERE oe.exam_id = ?
     ORDER BY o.rating, o.created_at, o.source_page, o.id`,
    examId
  );
}

export async function createObjective(
  db: SQLiteDatabase,
  courseId: number,
  text: string,
  examIds: number[],
  recallNote = ''
): Promise<number> {
  let id = 0;
  // A transaction, so we never save an objective without its exam links.
  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'INSERT INTO objectives (course_id, text, rating, created_at, recall_note) VALUES (?, ?, 0, ?, ?)',
      courseId,
      text,
      nowIso(),
      recallNote
    );
    id = result.lastInsertRowId;
    await setObjectiveExams(db, id, examIds);
  });
  return id;
}

export async function updateObjective(
  db: SQLiteDatabase,
  id: number,
  text: string,
  examIds: number[],
  recallNote: string
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE objectives SET text = ?, recall_note = ? WHERE id = ?', text, recallNote, id);
    await setObjectiveExams(db, id, examIds);
  });
}

export async function deleteObjective(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('DELETE FROM objectives WHERE id = ?', id);
}
