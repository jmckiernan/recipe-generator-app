// The app's database code running on Node's built-in SQLite, for tests.
// Same calls as expo-sqlite (runAsync, getAllAsync, ...), so tests use the app's
// own migrations and repo functions.

import { DatabaseSync } from 'node:sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import type { Db } from '../../src/sync/localStore';

type Param = string | number | null;
export function nodeDb(): Db & SQLiteDatabase {
  const d = new DatabaseSync(':memory:');
  const args = (p: unknown[]): Param[] => (p.length === 1 && Array.isArray(p[0]) ? (p[0] as Param[]) : (p as Param[]));
  const db = {
    async execAsync(sql: string) {
      d.exec(sql);
    },
    async runAsync(sql: string, ...p: unknown[]) {
      const r = d.prepare(sql).run(...args(p));
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    async getAllAsync(sql: string, ...p: unknown[]) {
      return d.prepare(sql).all(...args(p));
    },
    async getFirstAsync(sql: string, ...p: unknown[]) {
      return d.prepare(sql).get(...args(p)) ?? null;
    },
    async withTransactionAsync(fn: () => Promise<void>) {
      d.exec('BEGIN');
      try {
        await fn();
        d.exec('COMMIT');
      } catch (e) {
        d.exec('ROLLBACK');
        throw e;
      }
    },
  };
  return db as unknown as Db & SQLiteDatabase;
}
