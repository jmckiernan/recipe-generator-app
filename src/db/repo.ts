// Data access. All screens go through these functions, never raw SQL.

import type { SQLiteDatabase } from 'expo-sqlite';
import type {
  Category,
  InventoryItem,
  Location,
  Profile,
  QtyLevel,
  Rating,
  Recipe,
  RecipeMark,
  ShoppingItem,
  StoreId,
} from '../domain/types';
import type { InventoryChange } from '../domain/inventory';
import { PHOTO_UNDO_DAYS, planPhoto, type PhotoRow, type PhotoUndo } from '../domain/photoStock';
import { TOSS_REASONS, type CookEvent, type LogEvent, type TossReason } from '../domain/insights';
import { addDays, categorize, defaultLocation, estimateExpiry, toISODate } from '../domain/shelfLife';
import { bakeKeeping, doughName, DOUGH_FREEZER_DAYS, freezerDaysFor, stored } from '../domain/bakeKeeping';
import { DEFAULT_STAPLES } from '../data/recipes';
import { isStoreId, storeName } from '../data/storeMeals';
import { coreName, ingredientMatches } from '../domain/normalize';
import type { Macros } from '../domain/nutrition';
import { UUID_SQL } from './schema';
import { inTransaction, type Statements } from './transaction';
import { classify, GROUPS, REFILED_FROM, savedGroup, usualPlace, type GroupId } from '../domain/taxonomy';
import { computeExpiry, openedExpiry, type DateKind } from '../domain/noteParser';
import { checkRecipe } from '../domain/recipeCheck';

/** Local change time. Shared rows changed locally are flagged dirty until uploaded. */
const now = () => new Date().toISOString();

interface ItemRow {
  id: number;
  name: string;
  category: string;
  location: string;
  count: number;
  qty_level: string;
  purchased_at: string;
  expires_at: string;
  expiry_estimated: number;
  grp: string | null;
  brand: string | null;
  size: string | null;
  opened: number | null;
  date_kind: string | null;
  notes: string | null;
  use_soon: number;
  price_id: string | null;
}

const toItem = (r: ItemRow): InventoryItem => ({
  id: r.id,
  name: r.name,
  category: r.category as Category,
  location: r.location as Location,
  count: r.count,
  qtyLevel: r.qty_level as QtyLevel,
  purchasedAt: r.purchased_at,
  expiresAt: r.expires_at,
  expiryEstimated: r.expiry_estimated === 1,
  group: savedGroup(r.grp, r.name),
  brand: r.brand ?? undefined,
  size: r.size ?? undefined,
  opened: r.opened === null || r.opened === undefined ? undefined : r.opened === 1,
  dateKind: (r.date_kind as InventoryItem['dateKind']) ?? (r.expiry_estimated === 1 ? 'estimated' : undefined),
  notes: r.notes ?? undefined,
  useSoon: r.use_soon === 1,
  priceId: r.price_id ?? undefined,
});

// ---------- Inventory ----------

export async function listItems(db: Statements): Promise<InventoryItem[]> {
  const rows = await db.getAllAsync<ItemRow>('SELECT * FROM items WHERE deleted = 0 ORDER BY expires_at ASC');
  return rows.map(toItem);
}

export interface NewItem {
  name: string;
  count?: number;
  qtyLevel?: QtyLevel;
  location?: Location;
  category?: Category;
  purchasedAt?: string;
  /** Printed date if the user entered one; otherwise we estimate. */
  expiresAt?: string;
  /** Set when expiresAt was already worked out (e.g. by the list reader). */
  expiryEstimated?: boolean;
  group?: GroupId;
  brand?: string;
  size?: string;
  opened?: boolean;
  /** What a printed expiresAt means. */
  dateKind?: DateKind;
  notes?: string;
  useSoon?: boolean;
  /** The receipt line it came off (addReceipt). */
  priceId?: string;
  /** Its id for household sync; made here when not given. */
  uid?: string;
}

/** The date we estimate for a food bought on a day, when its package date isn't known. */
export function estimatedDate(i: { group: GroupId; category: Category; location: Location; opened?: boolean; purchasedAt: string }): string {
  if (i.group === 'other') return estimateExpiry(i.category, i.location, i.purchasedAt);
  const today = new Date(i.purchasedAt + 'T12:00:00');
  return computeExpiry({ group: i.group, location: i.location, opened: i.opened, kind: 'estimated', today }).expiresAt;
}

export async function addItem(db: Statements, n: NewItem): Promise<void> {
  const group = n.group ?? classify(n.name);
  const g = GROUPS[group];
  const category = n.category ?? (group !== 'other' ? g.category : categorize(n.name));
  const location = n.location ?? usualPlace(n.name, group, defaultLocation(category));
  const purchasedAt = n.purchasedAt ?? toISODate(new Date());
  let expiresAt = n.expiresAt;
  let estimated = n.expiryEstimated ?? !n.expiresAt;
  let dateKind: DateKind | undefined = n.dateKind;
  if (!expiresAt) {
    expiresAt = estimatedDate({ group, category, location, opened: n.opened, purchasedAt });
    estimated = true;
    dateKind = 'estimated';
  }
  await db.runAsync(
    `INSERT INTO items (uid, name, category, location, count, qty_level, purchased_at, expires_at, expiry_estimated,
       grp, brand, size, opened, date_kind, notes, use_soon, price_id, updated_at, dirty)
     VALUES (COALESCE(?, ${UUID_SQL}), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    n.uid ?? null,
    n.name,
    category,
    location,
    n.count ?? 1,
    n.qtyLevel ?? 'full',
    purchasedAt,
    expiresAt,
    estimated ? 1 : 0,
    group,
    n.brand ?? null,
    n.size ?? null,
    n.opened === undefined ? null : n.opened ? 1 : 0,
    dateKind ?? null,
    n.notes ?? null,
    n.useSoon ? 1 : 0,
    n.priceId ?? null,
    now(),
  );
}

/**
 * Add several foods in one transaction: all of them are saved or none are, so a page
 * closed partway can't keep half a list. While the first launch saves the recipe bank
 * this waits for one of its batches, not one per food.
 */
export async function addItems(db: SQLiteDatabase, items: NewItem[]): Promise<void> {
  if (!items.length) return;
  await inTransaction(db, async (tx) => {
    for (const n of items) await addItem(tx, n);
  });
}

export async function updateItem(
  db: SQLiteDatabase,
  id: number,
  patch: Partial<Pick<InventoryItem, 'count' | 'qtyLevel' | 'location' | 'expiresAt' | 'name' | 'group' | 'notes' | 'useSoon' | 'brand' | 'size'>> & {
    opened?: boolean | null;
    dateKind?: DateKind;
  },
): Promise<void> {
  const cols: string[] = [];
  const vals: (string | number)[] = [];
  const set = (col: string, v: string | number | undefined) => {
    if (v === undefined) return;
    cols.push(`${col} = ?`);
    vals.push(v);
  };
  set('count', patch.count);
  set('qty_level', patch.qtyLevel);
  set('location', patch.location);
  set('name', patch.name);
  set('grp', patch.group);
  set('notes', patch.notes);
  set('brand', patch.brand);
  set('size', patch.size);
  if (patch.group !== undefined) {
    const g = GROUPS[patch.group as GroupId];
    if (g) set('category', g.category);
  }
  if (patch.useSoon !== undefined) set('use_soon', patch.useSoon ? 1 : 0);
  if (patch.opened !== undefined) {
    cols.push('opened = ?');
    vals.push(patch.opened === null ? (null as unknown as number) : patch.opened ? 1 : 0);
  }
  if (patch.expiresAt !== undefined) {
    cols.push('expires_at = ?', 'expiry_estimated = 0', 'date_kind = ?');
    vals.push(patch.expiresAt, patch.dateKind ?? 'best-by');
  } else if (patch.dateKind !== undefined) {
    set('date_kind', patch.dateKind);
  }
  if (!cols.length) return;
  await db.runAsync(`UPDATE items SET ${cols.join(', ')}, updated_at = ?, dirty = 1 WHERE id = ?`, ...vals, now(), id);
}

/**
 * Food an older version filed in the wrong group ("flour tortillas" as Baking: a
 * pantry staple good for a year). Saves the right group and, where the expiry was
 * our own estimate, estimates it again from the day the food was bought, as if
 * it had been added today. A date read off the package is kept. The fix uploads
 * to the household like any edit. Runs at start; once fixed, nothing matches.
 * Returns how many foods it fixed.
 */
export async function repairRefiledItems(db: SQLiteDatabase): Promise<number> {
  const rows = await db.getAllAsync<ItemRow>(
    `SELECT * FROM items WHERE deleted = 0 AND grp IN (${REFILED_FROM.map(() => '?').join(', ')})`,
    ...REFILED_FROM,
  );
  let fixed = 0;
  for (const r of rows) {
    const group = savedGroup(r.grp, r.name);
    if (group === r.grp) continue;
    let expiresAt = r.expires_at;
    if (r.expiry_estimated === 1 && (r.date_kind === null || r.date_kind === 'estimated')) {
      expiresAt = computeExpiry({
        group,
        location: r.location as Location,
        opened: r.opened === null || r.opened === undefined ? undefined : r.opened === 1,
        kind: 'estimated',
        today: new Date(r.purchased_at + 'T12:00:00'),
      }).expiresAt;
    }
    await db.runAsync(
      'UPDATE items SET grp = ?, category = ?, expires_at = ?, updated_at = ?, dirty = 1 WHERE id = ?',
      group,
      GROUPS[group].category,
      expiresAt,
      now(),
      r.id,
    );
    fixed++;
  }
  return fixed;
}

/** Move to the freezer and re-estimate the expiry from today. */
export async function freezeItem(db: SQLiteDatabase, item: InventoryItem): Promise<void> {
  const today = toISODate(new Date());
  // A bake freezes on its own clock: cheesecake 2 months, cookies and muffins 3.
  const bakeDays = freezerDaysFor(item);
  const exp = bakeDays ? addDays(today, bakeDays) : estimateExpiry(item.category, 'freezer', today);
  await db.runAsync(
    `UPDATE items SET location = 'freezer', expires_at = ?, expiry_estimated = 1, updated_at = ?, dirty = 1 WHERE id = ?`,
    exp,
    now(),
    item.id,
  );
}

/**
 * Finish or toss an item. The log keeps where it was, whether it was open, its date
 * and how much was left, for the Food report. Returns the log entry's id (for the
 * optional "why was it tossed?" answer).
 */
export async function removeItem(
  db: SQLiteDatabase,
  item: Pick<InventoryItem, 'id' | 'name'>,
  outcome: 'used' | 'tossed',
): Promise<string> {
  let uid = '';
  await inTransaction(db, async (tx) => {
    const row = await tx.getFirstAsync<{
      location: string;
      opened: number | null;
      expires_at: string;
      count: number;
      qty_level: string;
      price_id: string | null;
    }>('SELECT location, opened, expires_at, count, qty_level, price_id FROM items WHERE id = ?', item.id);
    uid = (await tx.getFirstAsync<{ uid: string }>(`SELECT ${UUID_SQL} AS uid`))!.uid;
    // Soft delete so the removal can sync to the rest of the household.
    await tx.runAsync('UPDATE items SET deleted = 1, dirty = 1, updated_at = ? WHERE id = ?', now(), item.id);
    await tx.runAsync(
      `INSERT INTO waste_log (uid, name, outcome, logged_at, updated_at, dirty, location, opened, expires_at, count, qty_level, price_id)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
      uid,
      item.name,
      outcome,
      new Date().toISOString(),
      now(),
      row?.location ?? null,
      row?.opened ?? null,
      row?.expires_at || null,
      row?.count ?? null,
      row?.qty_level ?? null,
      row?.price_id ?? null,
    );
  });
  return uid;
}

/** Say why food was tossed (or take the answer back with null). Shared like the rest of the log. */
export async function setTossReason(db: SQLiteDatabase, uids: string[], reason: TossReason | null): Promise<void> {
  const t = now();
  await inTransaction(db, async (tx) => {
    for (const uid of uids) {
      await tx.runAsync("UPDATE waste_log SET reason = ?, dirty = 1, updated_at = ? WHERE uid = ? AND outcome = 'tossed'", reason, t, uid);
    }
  });
}

/** Remove without a reason: doesn't count as used or tossed. */
export async function deleteItems(db: SQLiteDatabase, ids: number[]): Promise<void> {
  const t = now();
  await inTransaction(db, async (tx) => {
    for (const id of ids) await tx.runAsync('UPDATE items SET deleted = 1, dirty = 1, updated_at = ? WHERE id = ?', t, id);
  });
}

// ---------- Food photos (domain/photoStock) ----------

const PHOTO_UNDO = 'photo_undo';

/** What undo needs: the rows as they were, and the foods the photo added. */
interface SavedPhotoUndo extends PhotoUndo {
  rows: Record<string, string | number | null>[];
  added: string[];
}

/**
 * Save a photo's food, with the places set to Replace cleared first. All or nothing, and the
 * list as it was is kept for undoPhotoFood. Food that comes off isn't logged as used or tossed.
 */
export async function savePhotoFood(db: SQLiteDatabase, rows: PhotoRow[], replaced: Location[]): Promise<void> {
  await inTransaction(db, async (tx) => {
    const plan = planPhoto(rows, await listItems(tx), new Set(replaced));
    const t = now();
    const before: SavedPhotoUndo['rows'] = [];
    for (const id of [...plan.update.map((u) => u.id), ...plan.remove]) {
      const row = await tx.getFirstAsync<SavedPhotoUndo['rows'][number]>('SELECT * FROM items WHERE id = ?', id);
      if (row) before.push(row);
    }
    for (const id of plan.remove) await tx.runAsync('UPDATE items SET deleted = 1, dirty = 1, updated_at = ? WHERE id = ?', t, id);
    for (const u of plan.update) {
      await tx.runAsync(
        'UPDATE items SET count = ?, qty_level = ?, size = COALESCE(?, size), dirty = 1, updated_at = ? WHERE id = ?',
        u.count,
        u.qtyLevel,
        u.size ?? null,
        t,
        u.id,
      );
    }
    const added: string[] = [];
    for (const n of plan.add) {
      const { uid } = (await tx.getFirstAsync<{ uid: string }>(`SELECT ${UUID_SQL} AS uid`))!;
      await addItem(tx, { ...n, uid });
      added.push(uid);
    }
    const foods = rows.filter((r) => r.keep && r.name.trim()).length;
    const undo: SavedPhotoUndo = { at: t, replaced, foods, removed: plan.removedFoods, rows: before, added };
    await tx.runAsync(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      PHOTO_UNDO,
      JSON.stringify(undo),
    );
  });
}

async function readPhotoUndo(db: Statements): Promise<SavedPhotoUndo | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', PHOTO_UNDO);
  if (!row) return null;
  try {
    const u = JSON.parse(row.value) as SavedPhotoUndo;
    const age = Date.now() - Date.parse(u.at);
    return age < PHOTO_UNDO_DAYS * 864e5 && Array.isArray(u.rows) && Array.isArray(u.added) ? u : null;
  } catch {
    return null;
  }
}

/** The last photo save, while it can still be undone. */
export async function getPhotoUndo(db: Statements): Promise<PhotoUndo | null> {
  const u = await readPhotoUndo(db);
  return u && { at: u.at, replaced: u.replaced, foods: u.foods, removed: u.removed };
}

/** Keep the list as the photo left it: the undo goes away. */
export async function forgetPhotoUndo(db: SQLiteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM settings WHERE key = ?', PHOTO_UNDO);
}

/**
 * Put the list back as it was before the last photo: what it took off or changed returns with
 * its dates and price, and what it added goes. Food added since by other means stays.
 */
export async function undoPhotoFood(db: SQLiteDatabase): Promise<void> {
  await inTransaction(db, async (tx) => {
    const u = await readPhotoUndo(tx);
    if (!u) return;
    const t = now();
    for (const uid of u.added) await tx.runAsync('UPDATE items SET deleted = 1, dirty = 1, updated_at = ? WHERE uid = ? AND deleted = 0', t, uid);
    for (const row of u.rows) {
      // Household sync may have purged the deleted row by now, so it's put back whole.
      const { id: _id, ...rest } = row;
      const values = { ...rest, deleted: 0, dirty: 1, updated_at: t };
      const cols = Object.keys(values);
      await tx.runAsync(
        `INSERT INTO items (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})
         ON CONFLICT(uid) DO UPDATE SET ${cols.filter((c) => c !== 'uid').map((c) => `${c} = excluded.${c}`).join(', ')}`,
        ...Object.values(values),
      );
    }
    await tx.runAsync('DELETE FROM settings WHERE key = ?', PHOTO_UNDO);
  });
}

/**
 * Mark opened. Opening shortens how long most food lasts (a yogurt dated a
 * month out is good for about a week once open), so the date moves earlier
 * when the after-opening time is shorter. It never moves later.
 */
export async function openItem(db: SQLiteDatabase, item: InventoryItem, today: Date = new Date()): Promise<void> {
  const date = openedExpiry(item, today);
  if (date) {
    await db.runAsync(
      'UPDATE items SET opened = 1, expires_at = ?, expiry_estimated = 1, updated_at = ?, dirty = 1 WHERE id = ?',
      date,
      now(),
      item.id,
    );
  } else {
    await db.runAsync('UPDATE items SET opened = 1, updated_at = ?, dirty = 1 WHERE id = ?', now(), item.id);
  }
}

export type LogEntry = LogEvent;

const LOCATIONS: readonly string[] = ['fridge', 'freezer', 'pantry'];
const LEVELS: readonly string[] = ['full', 'half', 'little'];

export async function wasteLog(db: SQLiteDatabase): Promise<LogEntry[]> {
  const rows = await db.getAllAsync<{
    name: string;
    outcome: string;
    logged_at: string;
    location: string | null;
    opened: number | null;
    expires_at: string | null;
    count: number | null;
    qty_level: string | null;
    reason: string | null;
    price_id: string | null;
  }>(
    `SELECT name, outcome, logged_at, location, opened, expires_at, count, qty_level, reason, price_id FROM waste_log
     WHERE deleted = 0 AND outcome IN ('used', 'tossed') ORDER BY logged_at DESC`,
  );
  return rows.map((r) => {
    const e: LogEntry = { name: r.name, outcome: r.outcome as LogEntry['outcome'], loggedAt: r.logged_at };
    if (r.location && LOCATIONS.includes(r.location)) e.location = r.location as Location;
    if (r.opened !== null) e.opened = r.opened === 1;
    if (r.expires_at) e.expiresAt = r.expires_at;
    if (r.count !== null && r.count > 0) e.count = r.count;
    if (r.qty_level && LEVELS.includes(r.qty_level)) e.qtyLevel = r.qty_level as QtyLevel;
    if (r.reason && (TOSS_REASONS as string[]).includes(r.reason)) e.reason = r.reason as TossReason;
    if (r.price_id) e.priceId = r.price_id;
    return e;
  });
}

export type CookEntry = CookEvent;

export async function cookLog(db: SQLiteDatabase): Promise<CookEntry[]> {
  const rows = await db.getAllAsync<{ recipe_id: string; title: string; cooked_at: string; kcal: number; protein: number }>(
    'SELECT recipe_id, title, cooked_at, kcal, protein FROM cook_log ORDER BY cooked_at DESC',
  );
  return rows.map((r) => ({ recipeId: r.recipe_id, title: r.title, cookedAt: r.cooked_at, kcal: r.kcal, protein: r.protein }));
}

export async function applyChanges(db: SQLiteDatabase, changes: InventoryChange[]): Promise<void> {
  for (const c of changes) {
    if (c.kind === 'remove') await removeItem(db, c, 'used');
    else await updateItem(db, c.id, { count: c.count, qtyLevel: c.qtyLevel });
  }
}

export async function wasteStats(db: SQLiteDatabase): Promise<{ used: number; tossed: number }> {
  const rows = await db.getAllAsync<{ outcome: string; n: number }>(
    'SELECT outcome, COUNT(*) as n FROM waste_log WHERE deleted = 0 GROUP BY outcome',
  );
  const get = (k: string) => rows.find((r) => r.outcome === k)?.n ?? 0;
  return { used: get('used'), tossed: get('tossed') };
}

// ---------- Profile / settings ----------

export const DEFAULT_PROFILE: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: [],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};

export async function getProfile(db: SQLiteDatabase): Promise<Profile> {
  const row = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'profile'",
  );
  if (!row) return DEFAULT_PROFILE;
  return { ...DEFAULT_PROFILE, ...(JSON.parse(row.value) as Partial<Profile>) };
}

export async function saveProfile(db: SQLiteDatabase, p: Profile): Promise<void> {
  // Who you're cooking for is worked out fresh each time (planningProfile); never store it.
  const { cookingForPrefs: _prefs, cookingForServings: _servings, ...stored } = p;
  await db.runAsync(
    "INSERT INTO settings (key, value) VALUES ('profile', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    JSON.stringify(stored),
  );
}

// ---------- Recipes (AI-generated / saved) ----------

export async function saveRecipe(db: SQLiteDatabase, r: Recipe): Promise<void> {
  await db.runAsync(
    `INSERT INTO recipes (id, json, created_at, updated_at, dirty, deleted) VALUES (?, ?, ?, ?, 1, 0)
     ON CONFLICT(id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at, dirty = 1, deleted = 0`,
    r.id,
    JSON.stringify(r),
    now(),
    now(),
  );
}

/**
 * Your saved recipes, and the household's when it shares them. Each is checked
 * (domain/recipeCheck): a household member's copy is used as data, never trusted,
 * and a row that isn't a recipe is skipped.
 */
export async function listSavedRecipes(db: SQLiteDatabase): Promise<Recipe[]> {
  const rows = await db.getAllAsync<{ json: string }>(
    'SELECT json FROM recipes WHERE deleted = 0 ORDER BY created_at DESC',
  );
  const out: Recipe[] = [];
  for (const row of rows) {
    let raw: unknown;
    try {
      raw = JSON.parse(row.json);
    } catch {
      continue;
    }
    const recipe = checkRecipe(raw);
    if (recipe) out.push(recipe);
  }
  return out;
}

/** Remove a saved recipe (soft delete, so it leaves the household recipe box too), your marks on it, and it from your collections. */
export async function deleteRecipe(db: SQLiteDatabase, id: string): Promise<void> {
  await inTransaction(db, async (tx) => {
    await tx.runAsync('UPDATE recipes SET deleted = 1, dirty = 1, updated_at = ? WHERE id = ?', now(), id);
    // Un-mark rather than delete, so a shared bookmark is removed for the household too.
    await tx.runAsync(
      'UPDATE recipe_marks SET dirty = MAX(dirty, bookmarked), bookmarked = 0, liked = 0, updated_at = ? WHERE recipe_id = ?',
      now(),
      id,
    );
    await tx.runAsync('DELETE FROM ratings WHERE recipe_id = ?', id);
    // It leaves your own collections too (db/userCollections), and Meal prep (db/mealPrepCollection).
    await tx.runAsync('DELETE FROM user_collection_recipes WHERE recipe_id = ?', id);
    await tx.runAsync('DELETE FROM meal_prep_recipes WHERE recipe_id = ?', id);
  });
}

// ---------- Bookmarks & likes (likes stay on this device; bookmarks are shared if you choose) ----------

export async function listMarks(db: SQLiteDatabase): Promise<RecipeMark[]> {
  const rows = await db.getAllAsync<{
    recipe_id: string;
    bookmarked: number;
    liked: number;
    tags: string;
    ingredients: string;
    marked_at: string;
  }>('SELECT * FROM recipe_marks WHERE bookmarked = 1 OR liked = 1 ORDER BY marked_at DESC');
  return rows.map((r) => ({
    recipeId: r.recipe_id,
    bookmarked: r.bookmarked === 1,
    liked: r.liked === 1,
    tags: JSON.parse(r.tags) as string[],
    ingredients: JSON.parse(r.ingredients) as string[],
    markedAt: r.marked_at,
  }));
}

/**
 * Bookmark/unbookmark and like/unlike. Leaves whichever flag isn't given as it was.
 * A bookmark change is marked for upload (it reaches the household if you share
 * bookmarks); a like-only change isn't.
 */
export async function setMark(
  db: SQLiteDatabase,
  recipe: Recipe,
  patch: { bookmarked?: boolean; liked?: boolean },
): Promise<void> {
  const tags = [...recipe.tags, ...(recipe.cuisine ? [recipe.cuisine] : [])];
  const flag = (v: boolean | undefined) => (v === undefined ? null : v ? 1 : 0);
  await db.runAsync(
    `INSERT INTO recipe_marks (recipe_id, bookmarked, liked, tags, ingredients, marked_at, updated_at, dirty)
     VALUES (?, COALESCE(?, 0), COALESCE(?, 0), ?, ?, ?, ?, ?)
     ON CONFLICT(recipe_id) DO UPDATE SET
       bookmarked = COALESCE(?, bookmarked),
       liked = COALESCE(?, liked),
       tags = excluded.tags,
       ingredients = excluded.ingredients,
       marked_at = excluded.marked_at,
       updated_at = CASE WHEN ? IS NULL THEN updated_at ELSE excluded.updated_at END,
       dirty = CASE WHEN ? IS NULL THEN dirty ELSE 1 END`,
    recipe.id,
    flag(patch.bookmarked),
    flag(patch.liked),
    JSON.stringify(tags),
    JSON.stringify(recipe.ingredients.map((i) => i.name)),
    new Date().toISOString(),
    now(),
    patch.bookmarked === undefined ? 0 : 1,
    flag(patch.bookmarked),
    flag(patch.liked),
    flag(patch.bookmarked),
    flag(patch.bookmarked),
  );
}

// ---------- Ratings & cook log ----------

export async function rateRecipe(db: SQLiteDatabase, recipe: Recipe, stars: number): Promise<void> {
  const tags = [...recipe.tags, ...(recipe.cuisine ? [recipe.cuisine] : [])];
  await db.runAsync(
    `INSERT INTO ratings (recipe_id, stars, tags, ingredients, rated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(recipe_id) DO UPDATE SET stars = excluded.stars, rated_at = excluded.rated_at`,
    recipe.id,
    stars,
    JSON.stringify(tags),
    JSON.stringify(recipe.ingredients.map((i) => i.name)),
    new Date().toISOString(),
  );
}

export async function listRatings(db: SQLiteDatabase): Promise<Rating[]> {
  const rows = await db.getAllAsync<{
    recipe_id: string;
    stars: number;
    tags: string;
    ingredients: string;
  }>('SELECT * FROM ratings');
  return rows.map((r) => ({
    recipeId: r.recipe_id,
    stars: r.stars,
    tags: JSON.parse(r.tags) as string[],
    ingredients: JSON.parse(r.ingredients) as string[],
  }));
}

/** Log a cooked meal with the macros of the one serving you ate. */
export async function logCook(db: SQLiteDatabase, recipe: Recipe, macros?: Macros): Promise<void> {
  await db.runAsync(
    'INSERT INTO cook_log (recipe_id, title, cooked_at, kcal, protein, carbs, fat) VALUES (?, ?, ?, ?, ?, ?, ?)',
    recipe.id,
    recipe.title,
    new Date().toISOString(),
    macros?.kcal ?? 0,
    macros?.protein ?? 0,
    macros?.carbs ?? 0,
    macros?.fat ?? 0,
  );
}

/** Totals for meals logged today (local time). */
export async function todayTotals(db: SQLiteDatabase): Promise<Macros & { meals: number }> {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const row = await db.getFirstAsync<{ kcal: number; protein: number; carbs: number; fat: number; meals: number }>(
    `SELECT COALESCE(SUM(kcal),0) kcal, COALESCE(SUM(protein),0) protein, COALESCE(SUM(carbs),0) carbs,
            COALESCE(SUM(fat),0) fat, COUNT(*) meals FROM cook_log WHERE cooked_at >= ?`,
    start.toISOString(),
  );
  return row ?? { kcal: 0, protein: 0, carbs: 0, fat: 0, meals: 0 };
}

export async function recentCooks(db: SQLiteDatabase, limit = 10): Promise<string[]> {
  const rows = await db.getAllAsync<{ title: string }>(
    'SELECT title FROM cook_log ORDER BY cooked_at DESC LIMIT ?',
    limit,
  );
  return rows.map((r) => r.title);
}

// ---------- Shopping list ----------

export async function listShopping(db: SQLiteDatabase): Promise<ShoppingItem[]> {
  const rows = await db.getAllAsync<{ id: number; name: string; reason: string; checked: number; added_at: string; store: string | null }>(
    'SELECT * FROM shopping WHERE deleted = 0 ORDER BY checked ASC, added_at ASC',
  );
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    reason: r.reason,
    checked: r.checked === 1,
    addedAt: r.added_at,
    store: isStoreId(r.store) ? r.store : undefined,
  }));
}

/** Adds items not already on the list (unchecked). Returns how many were added. */
export async function addToShopping(
  db: SQLiteDatabase,
  entries: { name: string; reason?: string; store?: StoreId }[],
): Promise<number> {
  const current = await listShopping(db);
  let added = 0;
  for (const e of entries) {
    const name = e.name.trim().toLowerCase();
    if (!name) continue;
    const dupe = current.find(
      (c) => !c.checked && (coreName(c.name) === coreName(name) || ingredientMatches(c.name, name)),
    );
    if (dupe) {
      // Already on the list for "anywhere": now we know where to buy it.
      if (e.store && !dupe.store && dupe.id > 0) {
        await db.runAsync('UPDATE shopping SET store = ?, updated_at = ?, dirty = 1 WHERE id = ?', e.store, now(), dupe.id);
        dupe.store = e.store;
      }
      continue;
    }
    await db.runAsync(
      `INSERT INTO shopping (uid, name, reason, checked, added_at, updated_at, dirty, store) VALUES (${UUID_SQL}, ?, ?, 0, ?, ?, 1, ?)`,
      name,
      e.reason ?? '',
      now(),
      now(),
      e.store ?? null,
    );
    current.push({ id: -1, name, reason: '', checked: false, addedAt: '', store: e.store });
    added += 1;
  }
  return added;
}

export async function setShoppingChecked(db: SQLiteDatabase, id: number, checked: boolean): Promise<void> {
  await db.runAsync('UPDATE shopping SET checked = ?, updated_at = ?, dirty = 1 WHERE id = ?', checked ? 1 : 0, now(), id);
}

export async function removeShopping(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync('UPDATE shopping SET deleted = 1, dirty = 1, updated_at = ? WHERE id = ?', now(), id);
}

/** "I'm home from the store": checked items move into My Food. */
export async function moveCheckedToInventory(db: SQLiteDatabase): Promise<number> {
  const checked = (await listShopping(db)).filter((i) => i.checked);
  for (const i of checked) {
    await addItem(db, { name: i.name, brand: i.store ? storeName(i.store) : undefined });
    await removeShopping(db, i.id);
  }
  return checked.length;
}

/** How often each food was used up (not tossed). Drives "you usually buy this". */
export async function usedCounts(db: SQLiteDatabase): Promise<Map<string, number>> {
  const rows = await db.getAllAsync<{ name: string; n: number }>(
    "SELECT name, COUNT(*) as n FROM waste_log WHERE deleted = 0 AND outcome = 'used' GROUP BY name",
  );
  return new Map(rows.map((r) => [r.name, r.n]));
}

/** Save leftovers from a cooked recipe as their own inventory item. */
/**
 * Saves a dish's leftovers. A bake keeps on its own clock (cookies 5 days on the counter,
 * cheesecake 5 in the fridge), or in the freezer with `freeze`; anything else keeps the
 * usual 4 days in the fridge.
 */
export async function addLeftovers(db: SQLiteDatabase, recipe: Recipe, servings: number, opts: { freeze?: boolean } = {}): Promise<void> {
  if (servings <= 0) return;
  const title = recipe.title.replace(/\s*\((lighter|hearty)\)$/, '');
  const item: NewItem = { name: `leftover ${title.toLowerCase()}`, category: 'leftovers', location: 'fridge', count: servings };
  const keeping = bakeKeeping(recipe);
  if (keeping) {
    const { where, days } = stored(keeping, opts.freeze);
    Object.assign(item, { location: where, expiresAt: addDays(toISODate(new Date()), days), expiryEstimated: true, dateKind: 'estimated' });
  }
  await addItem(db, item);
}

/** Cookie dough frozen in balls for later: 3 months in the freezer, with how to bake it. */
export async function addFrozenDough(db: SQLiteDatabase, recipe: Recipe, balls: number, note?: string): Promise<void> {
  if (balls <= 0) return;
  await addItem(db, {
    name: doughName(recipe),
    location: 'freezer',
    count: balls,
    expiresAt: addDays(toISODate(new Date()), DOUGH_FREEZER_DAYS),
    expiryEstimated: true,
    dateKind: 'estimated',
    ...(note ? { notes: note } : {}),
  });
}

// ---------- Week plan (personal; kept on this device) ----------

export interface WeekPlanState {
  /** First day of the plan, YYYY-MM-DD. */
  start: string;
  days: number;
  canBuy: number;
  maxMinutes?: number;
  /** Nights off. */
  skip: string[];
  /** The dinner chosen for each date (recipe id). Locked so the plan doesn't shuffle. */
  fixed: Record<string, string>;
  /** Kinds of dinner wanted. */
  types?: import('../domain/recipeTypes').RecipeTypeId[];
  /** "Made with": dinners that use any of these tools. */
  gear?: string[];
  /** "Breakfast for dinner": one breakfast night in the week. */
  breakfastNight?: boolean;
  /** "Weekly treat": one dessert or bake in the week. */
  treat?: boolean;
  /** The treat chosen (recipe id) and its day. Locked like the dinners. */
  treatId?: string;
  treatOn?: string;
  /** Meals planned each day. Missing = dinner only (plans saved before breakfast and lunch existed). */
  meals?: import('../domain/recipeTypes').DayMeal[];
  /** Breakfasts chosen for each date and days without breakfast (dinner's are `fixed` and `skip`). */
  breakfast?: import('../domain/weekPlan').MealSlots;
  /** Lunches chosen for each date and days without lunch. */
  lunch?: import('../domain/weekPlan').MealSlots;
  /** "Leftovers for lunch": lunch is the night before's dinner, cooked as a double batch. */
  leftoverLunch?: boolean;
}

export async function getWeekPlan(db: SQLiteDatabase): Promise<WeekPlanState | null> {
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'week_plan'");
  return row ? (JSON.parse(row.value) as WeekPlanState) : null;
}

/** Called after the week plan is saved (the weekly plan reminder listens). */
export const weekPlanListeners = new Set<() => void>();

export async function saveWeekPlan(db: SQLiteDatabase, plan: WeekPlanState | null): Promise<void> {
  if (!plan) {
    await db.runAsync("DELETE FROM settings WHERE key = 'week_plan'");
  } else {
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('week_plan', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      JSON.stringify(plan),
    );
  }
  weekPlanListeners.forEach((f) => f());
}

// ---------- Trip mode (domain/trip) ----------

/** The trip you saved, if any. A trip you're back from is still returned: callers check tripCurrent. */
export async function getTrip(db: SQLiteDatabase): Promise<import('../domain/trip').Trip | null> {
  const row = await db.getFirstAsync<{ value: string }>("SELECT value FROM settings WHERE key = 'trip'");
  if (!row) return null;
  try {
    const t = JSON.parse(row.value) as { leave?: unknown; back?: unknown };
    return typeof t.leave === 'string' && typeof t.back === 'string' ? { leave: t.leave, back: t.back } : null;
  } catch {
    return null;
  }
}

/** Called after the trip is saved or cleared (Tonight's trip card listens). */
export const tripListeners = new Set<() => void>();

export async function saveTrip(db: SQLiteDatabase, trip: import('../domain/trip').Trip | null): Promise<void> {
  if (!trip) {
    await db.runAsync("DELETE FROM settings WHERE key = 'trip'");
  } else {
    await db.runAsync(
      "INSERT INTO settings (key, value) VALUES ('trip', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      JSON.stringify(trip),
    );
  }
  tripListeners.forEach((f) => f());
}
