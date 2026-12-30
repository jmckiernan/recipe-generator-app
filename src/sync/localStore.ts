// The phone's side of household sync, backed by the app's SQLite database.

import type { SQLiteDatabase } from 'expo-sqlite';
import { decideMerge, EPOCH, TABLES, type LocalStore, type PendingRow, type Table, type WireRow } from './engine';
import { inTransaction } from '../db/transaction';
import { cleanAmount, cleanDishes, cleanPeople, mealCategory, mealHow, mealSource } from '../domain/mealsOut';

/** The subset of expo-sqlite we use (lets tests run the same code on Node's SQLite). */
export type Db = Pick<SQLiteDatabase, 'runAsync' | 'getAllAsync' | 'getFirstAsync' | 'execAsync'>;

type Row = Record<string, string | number | null>;

const bool = (v: unknown) => (v ? 1 : 0);

function toWire(table: Table, r: Row, householdId: string): WireRow {
  if (table === 'items') {
    return {
      id: String(r.uid),
      household_id: householdId,
      name: r.name,
      category: r.category,
      location: r.location,
      count: r.count,
      qty_level: r.qty_level,
      purchased_at: r.purchased_at,
      expires_at: r.expires_at,
      expiry_estimated: r.expiry_estimated === 1,
      grp: r.grp ?? null,
      brand: r.brand ?? null,
      size: r.size ?? null,
      opened: r.opened === null || r.opened === undefined ? null : r.opened === 1,
      date_kind: r.date_kind ?? null,
      notes: r.notes ?? null,
      use_soon: r.use_soon === 1,
      price_id: priceId(r.price_id),
      deleted: r.deleted === 1,
    };
  }
  if (table === 'prices') {
    return {
      id: String(r.uid),
      household_id: householdId,
      name: r.name,
      brand: r.brand ?? null,
      size: r.size ?? null,
      store: r.store ?? null,
      paid: r.paid,
      count: r.count,
      weight_lb: r.weight_lb ?? null,
      bought_at: r.bought_at,
      source: oneOf(r.source, ['receipt', 'typed']) ?? 'receipt',
      currency: r.currency,
      receipt: r.receipt ?? null,
      deleted: r.deleted === 1,
    };
  }
  if (table === 'meals_out') {
    return {
      id: String(r.uid),
      household_id: householdId,
      place: r.place,
      eaten_at: r.eaten_at,
      total: r.total,
      subtotal: r.subtotal ?? null,
      tax: r.tax ?? null,
      tip: r.tip ?? null,
      category: mealCategory(r.category),
      how: mealHow(r.how) ?? null,
      people: cleanPeople(r.people),
      dishes: jsonList(r.dishes),
      source: mealSource(r.source),
      currency: r.currency,
      receipt: r.receipt ?? null,
      deleted: r.deleted === 1,
    };
  }
  if (table === 'waste_log') {
    return {
      id: String(r.uid),
      household_id: householdId,
      name: r.name,
      outcome: r.outcome,
      logged_at: r.logged_at,
      // Only values the household database accepts (0022 limits them): anything else goes up empty.
      location: oneOf(r.location, ['fridge', 'freezer', 'pantry']),
      opened: r.opened === null || r.opened === undefined ? null : r.opened === 1,
      expires_at: typeof r.expires_at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.expires_at) ? r.expires_at : null,
      count: typeof r.count === 'number' && Number.isInteger(r.count) && r.count >= 0 ? r.count : null,
      qty_level: oneOf(r.qty_level, ['full', 'half', 'little']),
      reason: typeof r.reason === 'string' && r.reason.length <= 20 ? r.reason : null,
      price_id: priceId(r.price_id),
      deleted: r.deleted === 1,
    };
  }
  if (table === 'shopping') {
    return {
      id: String(r.uid),
      household_id: householdId,
      name: r.name,
      reason: r.reason,
      checked: r.checked === 1,
      added_at: r.added_at,
      store: r.store ?? null,
      deleted: r.deleted === 1,
    };
  }
  if (table === 'household_people') {
    return {
      id: String(r.id),
      household_id: householdId,
      name: r.name,
      allergies: jsonList(r.allergies),
      dislikes: jsonList(r.dislikes),
      portion: r.portion,
      mild: r.mild === 1,
      deleted: r.deleted === 1,
    };
  }
  if (table === 'bookmarks') {
    // A row in recipe_marks; "deleted" on the server means "not bookmarked".
    return {
      id: String(r.recipe_id),
      household_id: householdId,
      added_at: r.marked_at,
      deleted: r.bookmarked !== 1,
    };
  }
  return {
    id: String(r.id),
    household_id: householdId,
    json: JSON.parse(String(r.json)) as unknown,
    deleted: r.deleted === 1,
  };
}

/** A text column from the server: null when empty or not text. */
const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

const oneOf = (v: unknown, allowed: string[]): string | null => (typeof v === 'string' && allowed.includes(v) ? v : null);

/** A price's id as the household database takes it (0023 allows up to 40 characters). */
const priceId = (v: unknown): string | null => (typeof v === 'string' && v && v.length <= 40 ? v : null);

function jsonList(v: unknown): string[] {
  try {
    const x = JSON.parse(String(v ?? '[]')) as unknown;
    return Array.isArray(x) ? x.map(String) : [];
  } catch {
    return [];
  }
}

const textList = (v: unknown) => JSON.stringify(Array.isArray(v) ? v.map(String) : []);

/** Server dates can come back as "2026-11-08" or full timestamps; keep the local format. */
const day = (v: unknown) => String(v).slice(0, 10);

/**
 * Each sync table's local table and id column (what the server calls `id`).
 * Bookmarks live in recipe_marks, next to likes, which are never sent.
 */
const LOCAL: Record<Table, { table: string; key: string }> = {
  items: { table: 'items', key: 'uid' },
  shopping: { table: 'shopping', key: 'uid' },
  waste_log: { table: 'waste_log', key: 'uid' },
  recipes: { table: 'recipes', key: 'id' },
  bookmarks: { table: 'recipe_marks', key: 'recipe_id' },
  household_people: { table: 'household_people', key: 'id' },
  prices: { table: 'prices', key: 'uid' },
  meals_out: { table: 'meals_out', key: 'uid' },
};

export function sqliteLocalStore(db: Db): LocalStore {
  const key = (t: Table) => LOCAL[t].key;
  const local = (t: Table) => LOCAL[t].table;

  return {
    async pending(table, householdId): Promise<PendingRow[]> {
      const rows = await db.getAllAsync<Row>(`SELECT * FROM ${local(table)} WHERE dirty = 1`);
      return rows.map((r) => ({ row: toWire(table, r, householdId), stamp: String(r.updated_at) }));
    },

    async markClean(table, rows) {
      for (const r of rows) {
        await db.runAsync(`UPDATE ${local(table)} SET dirty = 0 WHERE ${key(table)} = ? AND updated_at = ?`, r.id, r.stamp);
      }
    },

    async applyRemote(table, rows) {
      let changed = 0;
      await inTransaction(db, async (tx) => {
        for (const w of rows) {
          const mine = await tx.getFirstAsync<{ dirty: number; updated_at: string }>(
            `SELECT dirty, updated_at FROM ${local(table)} WHERE ${key(table)} = ?`,
            w.id,
          );
          const action = decideMerge(mine ? { dirty: mine.dirty === 1 } : undefined, w);
          if (action === 'skip') continue;
          // Already have exactly this version (e.g. our own upload coming back).
          if (action === 'update' && mine?.updated_at === w.updated_at) continue;
          const ts = String(w.updated_at ?? '');
          if (table === 'bookmarks') {
            if (action === 'delete') {
              // Un-bookmark only; a like on the same recipe stays.
              await tx.runAsync('UPDATE recipe_marks SET bookmarked = 0, dirty = 0, updated_at = ? WHERE recipe_id = ?', ts, w.id);
            } else {
              // tags/ingredients only feed likes into your taste, so a bookmark from someone else leaves them empty.
              await tx.runAsync(
                `INSERT INTO recipe_marks (recipe_id, bookmarked, liked, tags, ingredients, marked_at, updated_at, dirty)
                 VALUES (?, 1, 0, '[]', '[]', ?, ?, 0)
                 ON CONFLICT(recipe_id) DO UPDATE SET bookmarked = 1, marked_at = excluded.marked_at, updated_at = excluded.updated_at, dirty = 0`,
                w.id,
                String(w.added_at ?? ts),
                ts,
              );
            }
          } else if (action === 'delete') {
            await tx.runAsync(`UPDATE ${table} SET deleted = 1, dirty = 0, updated_at = ? WHERE ${key(table)} = ?`, ts, w.id);
          } else if (table === 'items') {
            const vals = [
              w.name, w.category, w.location, w.count, w.qty_level, day(w.purchased_at), day(w.expires_at),
              bool(w.expiry_estimated),
              (w.grp as string) ?? null, (w.brand as string) ?? null, (w.size as string) ?? null,
              w.opened === null || w.opened === undefined ? null : bool(w.opened),
              (w.date_kind as string) ?? null, (w.notes as string) ?? null, bool(w.use_soon),
              ts,
            ] as (string | number | null)[];
            if (action === 'insert') {
              await tx.runAsync(
                `INSERT INTO items (name, category, location, count, qty_level, purchased_at, expires_at, expiry_estimated,
                   grp, brand, size, opened, date_kind, notes, use_soon, updated_at, uid, dirty, deleted, price_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
                ...vals,
                w.id,
                priceId(w.price_id),
              );
            } else {
              await tx.runAsync(
                `UPDATE items SET name = ?, category = ?, location = ?, count = ?, qty_level = ?, purchased_at = ?, expires_at = ?,
                 expiry_estimated = ?, grp = ?, brand = ?, size = ?, opened = ?, date_kind = ?, notes = ?, use_soon = ?,
                 updated_at = ?, dirty = 0, deleted = 0 WHERE uid = ?`,
                ...vals,
                w.id,
              );
              // A household database without prices (0023 not run) sends no price_id: keep ours.
              if ('price_id' in w) await tx.runAsync('UPDATE items SET price_id = ? WHERE uid = ?', priceId(w.price_id), w.id);
            }
          } else if (table === 'prices') {
            const vals = [
              String(w.name ?? ''),
              text(w.brand),
              text(w.size),
              text(w.store),
              Number(w.paid) || 0,
              Math.max(1, Math.round(Number(w.count)) || 1),
              Number(w.weight_lb) > 0 ? Number(w.weight_lb) : null,
              day(w.bought_at),
              w.source === 'typed' ? 'typed' : 'receipt',
              typeof w.currency === 'string' && w.currency ? w.currency : 'USD',
              text(w.receipt),
              ts,
            ] as (string | number | null)[];
            await tx.runAsync(
              `INSERT INTO prices (name, brand, size, store, paid, count, weight_lb, bought_at, source, currency, receipt, updated_at, uid, dirty, deleted)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
               ON CONFLICT(uid) DO UPDATE SET name = excluded.name, brand = excluded.brand, size = excluded.size, store = excluded.store,
                 paid = excluded.paid, count = excluded.count, weight_lb = excluded.weight_lb, bought_at = excluded.bought_at,
                 source = excluded.source, currency = excluded.currency, receipt = excluded.receipt, updated_at = excluded.updated_at,
                 dirty = 0, deleted = 0`,
              ...vals,
              w.id,
            );
          } else if (table === 'meals_out') {
            const amount = (v: unknown) => cleanAmount(Number(v)) ?? null;
            await tx.runAsync(
              `INSERT INTO meals_out (place, eaten_at, total, subtotal, tax, tip, category, how, people, dishes, source, currency, receipt, updated_at, uid, dirty, deleted)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
               ON CONFLICT(uid) DO UPDATE SET place = excluded.place, eaten_at = excluded.eaten_at, total = excluded.total,
                 subtotal = excluded.subtotal, tax = excluded.tax, tip = excluded.tip, category = excluded.category, how = excluded.how,
                 people = excluded.people, dishes = excluded.dishes, source = excluded.source, currency = excluded.currency,
                 receipt = excluded.receipt, updated_at = excluded.updated_at, dirty = 0, deleted = 0`,
              String(w.place ?? ''),
              day(w.eaten_at),
              Number(w.total) || 0,
              amount(w.subtotal),
              amount(w.tax),
              amount(w.tip),
              mealCategory(w.category),
              mealHow(w.how) ?? null,
              cleanPeople(w.people),
              JSON.stringify(cleanDishes(w.dishes)),
              mealSource(w.source),
              typeof w.currency === 'string' && w.currency ? w.currency : 'USD',
              text(w.receipt),
              ts,
              w.id,
            );
          } else if (table === 'waste_log') {
            // A household database without the Food report details (0022_food_report_details not run) sends none.
            const vals = [
              w.name,
              w.outcome,
              String(w.logged_at ?? ts),
              text(w.location),
              typeof w.opened === 'boolean' ? bool(w.opened) : null,
              w.expires_at ? day(w.expires_at) : null,
              typeof w.count === 'number' ? w.count : null,
              text(w.qty_level),
              text(w.reason),
              ts,
            ] as (string | number | null)[];
            if (action === 'insert') {
              await tx.runAsync(
                `INSERT INTO waste_log (name, outcome, logged_at, location, opened, expires_at, count, qty_level, reason, updated_at, uid, dirty, deleted, price_id)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)`,
                ...vals,
                w.id,
                priceId(w.price_id),
              );
            } else if (!('qty_level' in w)) {
              // Without those columns the server knows nothing of the details: keep ours.
              await tx.runAsync(
                `UPDATE waste_log SET name = ?, outcome = ?, logged_at = ?, updated_at = ?, dirty = 0, deleted = 0 WHERE uid = ?`,
                w.name as string,
                w.outcome as string,
                String(w.logged_at ?? ts),
                ts,
                w.id,
              );
            } else {
              await tx.runAsync(
                `UPDATE waste_log SET name = ?, outcome = ?, logged_at = ?, location = ?, opened = ?, expires_at = ?, count = ?, qty_level = ?,
                 reason = ?, updated_at = ?, dirty = 0, deleted = 0 WHERE uid = ?`,
                ...vals,
                w.id,
              );
              // Without prices (0023 not run) the server sends no price_id: keep ours.
              if ('price_id' in w) await tx.runAsync('UPDATE waste_log SET price_id = ? WHERE uid = ?', priceId(w.price_id), w.id);
            }
          } else if (table === 'shopping') {
            // A household database without the store column (0006_shopping_store not run) sends no store.
            const store = typeof w.store === 'string' ? w.store : null;
            const vals = [w.name, w.reason ?? '', bool(w.checked), String(w.added_at ?? ts), store, ts] as (string | number | null)[];
            if (action === 'insert') {
              await tx.runAsync(
                `INSERT INTO shopping (name, reason, checked, added_at, store, updated_at, uid, dirty, deleted) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0)`,
                ...vals,
                w.id,
              );
            } else {
              await tx.runAsync(
                `UPDATE shopping SET name = ?, reason = ?, checked = ?, added_at = ?, store = ?, updated_at = ?, dirty = 0, deleted = 0 WHERE uid = ?`,
                ...vals,
                w.id,
              );
            }
          } else if (table === 'household_people') {
            await tx.runAsync(
              `INSERT INTO household_people (id, name, allergies, dislikes, portion, mild, created_at, updated_at, dirty, deleted)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0)
               ON CONFLICT(id) DO UPDATE SET name = excluded.name, allergies = excluded.allergies, dislikes = excluded.dislikes,
                 portion = excluded.portion, mild = excluded.mild, updated_at = excluded.updated_at, dirty = 0, deleted = 0`,
              w.id,
              String(w.name ?? ''),
              textList(w.allergies),
              textList(w.dislikes),
              String(w.portion ?? 'adult'),
              bool(w.mild),
              String(w.created_at ?? ts),
              ts,
            );
          } else {
            const json = JSON.stringify(w.json);
            await tx.runAsync(
              `INSERT INTO recipes (id, json, created_at, updated_at, dirty, deleted) VALUES (?, ?, ?, ?, 0, 0)
               ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, dirty = 0, deleted = 0`,
              w.id,
              json,
              ts,
              ts,
            );
          }
          changed += 1;
        }
      });
      return changed;
    },

    async getCursor(table) {
      const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', `sync_cursor_${table}`);
      return r?.value ?? EPOCH;
    },

    async setCursor(table, cursor) {
      await db.runAsync(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        `sync_cursor_${table}`,
        cursor,
      );
    },

    async purgeDeleted() {
      for (const t of TABLES) {
        if (t === 'bookmarks') {
          await db.runAsync('DELETE FROM recipe_marks WHERE bookmarked = 0 AND liked = 0 AND dirty = 0');
        } else {
          await db.runAsync(`DELETE FROM ${t} WHERE deleted = 1 AND dirty = 0`);
        }
      }
    },
  };
}

/**
 * Starting fresh with a household (join or create), or starting to share
 * something you weren't: forget the old sync position, drop deletions that
 * were never shared, and mark everything on this phone for upload so it merges
 * into the household. Pass `tables` to do this for just those.
 */
export async function prepareForHousehold(db: Db, tables: Table[] = TABLES): Promise<void> {
  await inTransaction(db, async (tx) => {
    // Undoing a photo from before would bring back food rows that belong to the old household.
    if (tables.includes('items')) await tx.runAsync("DELETE FROM settings WHERE key = 'photo_undo'");
    for (const t of tables) {
      if (t === 'bookmarks') {
        // Upload your bookmarks; an un-bookmark (or a like) was never shared, so there's nothing to send for it.
        await tx.runAsync('DELETE FROM recipe_marks WHERE bookmarked = 0 AND liked = 0');
        await tx.runAsync('UPDATE recipe_marks SET dirty = bookmarked');
      } else {
        await tx.runAsync(`DELETE FROM ${t} WHERE deleted = 1`);
        await tx.runAsync(`UPDATE ${t} SET dirty = 1`);
      }
      await tx.runAsync('DELETE FROM settings WHERE key = ?', `sync_cursor_${t}`);
    }
  });
}
