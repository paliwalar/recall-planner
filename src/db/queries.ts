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

// ---------- Notes (uploaded PDFs) ----------

export type Note = {
  id: number;
  course_id: number;
  title: string;
  source_filename: string;
  page_count: number | null;
  created_at: string;
};
export type NoteListItem = Note & { objective_count: number };

// "The objectives in a document" always means both kinds: the ones created
// from it, and the ones the course already had that it also covers.
const IN_NOTE = `(o.note_id = n.id OR EXISTS (
  SELECT 1 FROM note_shared_objectives s WHERE s.note_id = n.id AND s.objective_id = o.id))`;

export function listNotes(db: SQLiteDatabase, courseId: number): Promise<NoteListItem[]> {
  return db.getAllAsync<NoteListItem>(
    `SELECT n.*, (SELECT COUNT(*) FROM objectives o WHERE ${IN_NOTE}) AS objective_count
     FROM notes n WHERE n.course_id = ? ORDER BY n.created_at, n.id`,
    courseId
  );
}

export function getNote(db: SQLiteDatabase, id: number): Promise<Note | null> {
  return db.getFirstAsync<Note>('SELECT * FROM notes WHERE id = ?', id);
}

export function listNoteObjectives(db: SQLiteDatabase, noteId: number): Promise<Objective[]> {
  return db.getAllAsync<Objective>(
    `SELECT o.* FROM objectives o JOIN notes n ON n.id = ?
     WHERE ${IN_NOTE}
     ORDER BY o.created_at, o.source_page, o.id`,
    noteId
  );
}

/** For each exam: how many of the document's objectives are linked to it. */
export async function getNoteExamCounts(db: SQLiteDatabase, noteId: number): Promise<Map<number, number>> {
  const rows = await db.getAllAsync<{ exam_id: number; count: number }>(
    `SELECT oe.exam_id, COUNT(*) AS count
     FROM objectives o
     JOIN notes n ON n.id = ?
     JOIN objective_exams oe ON oe.objective_id = o.id
     WHERE ${IN_NOTE}
     GROUP BY oe.exam_id`,
    noteId
  );
  return new Map(rows.map((row) => [row.exam_id, row.count]));
}

/** Tags a whole document: links (or unlinks) all of its objectives to one exam. */
export async function setNoteExam(
  db: SQLiteDatabase,
  noteId: number,
  examId: number,
  linked: boolean
): Promise<void> {
  if (linked) {
    // OR IGNORE skips the objectives that are linked already.
    await db.runAsync(
      `INSERT OR IGNORE INTO objective_exams (objective_id, exam_id)
       SELECT o.id, ? FROM objectives o JOIN notes n ON n.id = ? WHERE ${IN_NOTE}`,
      examId,
      noteId
    );
  } else {
    await db.runAsync(
      `DELETE FROM objective_exams WHERE exam_id = ? AND objective_id IN (
         SELECT o.id FROM objectives o JOIN notes n ON n.id = ? WHERE ${IN_NOTE})`,
      examId,
      noteId
    );
  }
}

type NewNote = {
  courseId: number;
  title: string;
  sourceFilename: string;
  objectives: { text: string; sourcePage: number | null }[];
  /** Objectives the course already had that these notes also cover. */
  sharedObjectiveIds: number[];
  /** Every objective above, new or shared, is linked to these exams. */
  examIds: number[];
};

/** Saves a note and all of its objectives in one go (all or nothing). */
export async function createNoteWithObjectives(db: SQLiteDatabase, note: NewNote): Promise<number> {
  // page_count = the highest page any objective came from (no PDF library needed).
  const pages = note.objectives.map((o) => o.sourcePage ?? 0);
  const pageCount = pages.length > 0 && Math.max(...pages) > 0 ? Math.max(...pages) : null;
  const createdAt = nowIso();
  let noteId = 0;

  await db.withTransactionAsync(async () => {
    const result = await db.runAsync(
      'INSERT INTO notes (course_id, title, source_filename, page_count, created_at) VALUES (?, ?, ?, ?, ?)',
      note.courseId,
      note.title,
      note.sourceFilename,
      pageCount,
      createdAt
    );
    noteId = result.lastInsertRowId;

    // Inserted in list order with the same created_at, so the scheduler
    // introduces them in the order of the notes (page, then id).
    for (const objective of note.objectives) {
      const inserted = await db.runAsync(
        `INSERT INTO objectives (course_id, note_id, text, source_page, rating, created_at)
         VALUES (?, ?, ?, ?, 0, ?)`,
        note.courseId,
        noteId,
        objective.text,
        objective.sourcePage,
        createdAt
      );
      await setObjectiveExams(db, inserted.lastInsertRowId, note.examIds);
    }

    // Shared objectives keep the exams they already have and gain these ones.
    for (const objectiveId of note.sharedObjectiveIds) {
      await db.runAsync(
        'INSERT INTO note_shared_objectives (note_id, objective_id) VALUES (?, ?)',
        noteId,
        objectiveId
      );
      for (const examId of note.examIds) {
        await db.runAsync(
          'INSERT OR IGNORE INTO objective_exams (objective_id, exam_id) VALUES (?, ?)',
          objectiveId,
          examId
        );
      }
    }
  });
  return noteId;
}

/**
 * Deletes a note. Its objectives are kept unless `deleteObjectives` is true,
 * and even then the ones another document also covers are kept.
 */
export async function deleteNote(db: SQLiteDatabase, noteId: number, deleteObjectives: boolean): Promise<void> {
  await db.withTransactionAsync(async () => {
    if (deleteObjectives) {
      await db.runAsync(
        `DELETE FROM objectives WHERE note_id = ?
         AND id NOT IN (SELECT objective_id FROM note_shared_objectives)`,
        noteId
      );
    }
    await db.runAsync('DELETE FROM notes WHERE id = ?', noteId); // remaining objectives get note_id = NULL
  });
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
