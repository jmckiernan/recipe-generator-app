// First-run setup state, in the app's settings table (key 'first_run'), and the
// signals that decide whether the setup opens by itself (domain/firstRun).

import type { SQLiteDatabase } from 'expo-sqlite';
import type { FirstRunSignals } from '../domain/firstRun';

const KEY = 'first_run';

/** Tables whose rows mean the app has been used on this device. */
const USE_TABLES = ['ratings', 'cook_log', 'waste_log', 'shopping', 'recipes', 'recipe_marks', 'household_people'];

async function count(db: SQLiteDatabase, sql: string): Promise<number> {
  try {
    return (await db.getFirstAsync<{ n: number }>(sql))?.n ?? 0;
  } catch {
    // A table this build doesn't have yet can't hold anything.
    return 0;
  }
}

export async function firstRunSignals(db: SQLiteDatabase, signedIn: boolean): Promise<FirstRunSignals> {
  const state = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', KEY);
  const items = await count(db, 'SELECT COUNT(*) AS n FROM items');
  const hasProfile = (await count(db, "SELECT COUNT(*) AS n FROM settings WHERE key = 'profile'")) > 0;
  let otherUse = await count(db, "SELECT COUNT(*) AS n FROM settings WHERE key = 'week_plan' OR key LIKE 'sync_cursor_%'");
  for (const t of USE_TABLES) otherUse += await count(db, `SELECT COUNT(*) AS n FROM ${t}`);
  return { state: state?.value, items, hasProfile, otherUse, signedIn };
}

export async function setFirstRunState(db: SQLiteDatabase, state: 'shown' | 'done' | 'skipped'): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    KEY,
    state,
  );
}
