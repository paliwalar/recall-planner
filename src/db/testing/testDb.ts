// expo-sqlite only exists on a phone, so tests can't use it. This opens a
// real in-memory SQLite database using the one built into Node (22.5+) and
// wraps it with the handful of expo-sqlite methods the app uses. That lets
// the tests run the app's actual SQL, including migrations and cascades.
import type { SQLiteDatabase } from 'expo-sqlite';
import { DatabaseSync } from 'node:sqlite';

import { migrate } from '../migrations';

type Params = (string | number | null)[];

export async function openTestDb(): Promise<SQLiteDatabase> {
  const raw = new DatabaseSync(':memory:');
  const fake = {
    execAsync: async (sql: string) => {
      raw.exec(sql);
    },
    runAsync: async (sql: string, ...params: Params) => {
      const result = raw.prepare(sql).run(...params);
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getFirstAsync: async (sql: string, ...params: Params) => raw.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, ...params: Params) => raw.prepare(sql).all(...params),
    withTransactionAsync: async (task: () => Promise<void>) => {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (error) {
        raw.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const db = fake as unknown as SQLiteDatabase;
  await migrate(db);
  return db;
}
