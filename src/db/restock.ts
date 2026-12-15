// Restock predictions (feature 18): the device's purchase and use history, and
// your restock choices. Everything here stays on this device: nothing is uploaded
// to the household, and no synced table or column is added.
//
// Purchases: every My Food row has the day it was bought, but removed rows are
// cleared out once the household sync has passed the removal on. So the days
// are copied into a small local table (restock_purchases) each time the app
// loads, which keeps the history after the rows are gone. Rows that came from
// the household count too: that's the history this device already has.
//
// The table is created here rather than as a numbered migration in schema.ts so
// parallel branches don't compete for the next migration number.

import type { SQLiteDatabase } from 'expo-sqlite';
import { coreName } from '../domain/normalize';
import { inTransaction } from './transaction';
import { normalizePrefs, type FoodHistory, groupHistory, type RestockPrefs } from '../domain/restock';

type Db = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getAllAsync' | 'getFirstAsync' | 'withTransactionAsync'>;

const PREFS_KEY = 'restock_prefs';

export async function ensureRestockTable(db: Db): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS restock_purchases (
      food TEXT NOT NULL,
      name TEXT NOT NULL,
      day TEXT NOT NULL,
      PRIMARY KEY (food, day)
    );
  `);
}

/** Copy the purchase days of every My Food row (removed ones too, until they're cleared) into the local log. */
export async function recordPurchases(db: Db): Promise<void> {
  await ensureRestockTable(db);
  const rows = await db.getAllAsync<{ name: string; purchased_at: string; category: string }>(
    'SELECT name, purchased_at, category FROM items',
  );
  const known = new Set(
    (await db.getAllAsync<{ food: string; day: string }>('SELECT food, day FROM restock_purchases')).map((r) => `${r.food}|${r.day}`),
  );
  const fresh = new Map<string, { food: string; name: string; day: string }>();
  for (const r of rows) {
    if (r.category === 'leftovers' || !r.name?.trim()) continue;
    const day = (r.purchased_at ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) continue;
    const food = coreName(r.name);
    const k = `${food}|${day}`;
    if (!known.has(k)) fresh.set(k, { food, name: r.name.trim().toLowerCase(), day });
  }
  if (!fresh.size) return;
  await inTransaction(db, async () => {
    for (const p of fresh.values()) {
      await db.runAsync('INSERT OR IGNORE INTO restock_purchases (food, name, day) VALUES (?, ?, ?)', p.food, p.name, p.day);
    }
  });
}

/** Each food's purchase and use-up days on this device. */
export async function loadHistory(db: Db): Promise<FoodHistory[]> {
  await recordPurchases(db);
  const purchases = await db.getAllAsync<{ name: string; day: string }>('SELECT name, day FROM restock_purchases');
  const used = await db.getAllAsync<{ name: string; at: string }>(
    "SELECT name, logged_at AS at FROM waste_log WHERE deleted = 0 AND outcome = 'used'",
  );
  return groupHistory(purchases, used);
}

export async function getRestockPrefs(db: Db): Promise<RestockPrefs> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', PREFS_KEY);
  if (!row) return normalizePrefs(null);
  try {
    return normalizePrefs(JSON.parse(row.value) as Partial<RestockPrefs>);
  } catch {
    return normalizePrefs(null);
  }
}

export async function saveRestockPrefs(db: Db, prefs: RestockPrefs): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    PREFS_KEY,
    JSON.stringify(prefs),
  );
}
