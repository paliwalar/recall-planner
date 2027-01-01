import type { SQLiteDatabase } from 'expo-sqlite';

// Each entry is one schema change. NEVER edit a migration that has already
// run on a real device: add a new one to the end of the list instead.
// The database remembers how many have run in "PRAGMA user_version".
const MIGRATIONS: string[] = [
  // 1: initial schema
  `
  CREATE TABLE courses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE exams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    date TEXT NOT NULL,              -- YYYY-MM-DD
    created_at TEXT NOT NULL
  );
  CREATE INDEX exams_course ON exams(course_id);

  CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    source_filename TEXT NOT NULL,
    page_count INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE INDEX notes_course ON notes(course_id);

  CREATE TABLE objectives (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
    note_id INTEGER REFERENCES notes(id) ON DELETE SET NULL,
    text TEXT NOT NULL,
    source_page INTEGER,
    rating INTEGER NOT NULL DEFAULT 0 CHECK (rating BETWEEN 0 AND 4),  -- 0 = not yet reviewed
    last_reviewed TEXT,              -- YYYY-MM-DD
    next_due TEXT,                   -- YYYY-MM-DD; NULL only while rating = 0
    created_at TEXT NOT NULL
  );
  CREATE INDEX objectives_course ON objectives(course_id);

  CREATE TABLE objective_exams (
    objective_id INTEGER NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    PRIMARY KEY (objective_id, exam_id)
  );
  CREATE INDEX objective_exams_exam ON objective_exams(exam_id);

  CREATE TABLE reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    objective_id INTEGER NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
    rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 4),
    reviewed_on TEXT NOT NULL,       -- YYYY-MM-DD
    created_at TEXT NOT NULL
  );
  CREATE INDEX reviews_objective ON reviews(objective_id);

  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  INSERT INTO settings (key, value) VALUES
    ('daily_minutes_cap', '45'),
    ('reminder_time', '07:30'),
    ('dev_today_override', '');
  `,

  // 2: a personal note per objective: "what I missed", shown at the next review
  `
  ALTER TABLE objectives ADD COLUMN recall_note TEXT NOT NULL DEFAULT '';
  `,

  // 3: objectives a document covers that were already in the course when it was
  // added (they belong to an earlier document, or were typed in by hand)
  `
  CREATE TABLE note_shared_objectives (
    note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    objective_id INTEGER NOT NULL REFERENCES objectives(id) ON DELETE CASCADE,
    PRIMARY KEY (note_id, objective_id)
  );
  CREATE INDEX note_shared_objectives_objective ON note_shared_objectives(objective_id);
  `,
];

/** Runs when the app opens the database, before any screen is shown. */
export async function migrate(db: SQLiteDatabase): Promise<void> {
  // SQLite ignores foreign keys (and so "ON DELETE CASCADE") unless this is
  // switched on every time the database is opened.
  await db.execAsync('PRAGMA foreign_keys = ON;');

  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  let version = row?.user_version ?? 0;

  while (version < MIGRATIONS.length) {
    const next = version + 1;
    // In a transaction, so a failed migration leaves the database untouched.
    await db.withTransactionAsync(async () => {
      await db.execAsync(MIGRATIONS[next - 1]);
      await db.execAsync(`PRAGMA user_version = ${next}`);
    });
    version = next;
  }
}
