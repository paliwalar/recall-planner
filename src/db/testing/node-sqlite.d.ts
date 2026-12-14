// Just enough type information for the tests to use Node's built-in SQLite
// (see testDb.ts) without adding all of Node's types to the app.
declare module 'node:sqlite' {
  type Value = string | number | null;
  class StatementSync {
    run(...params: Value[]): { lastInsertRowid: number | bigint; changes: number | bigint };
    get(...params: Value[]): unknown;
    all(...params: Value[]): unknown[];
  }
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}
