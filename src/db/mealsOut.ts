// Meals out (domain/mealsOut): read and written here, synced with the household along
// with My food (sync/localStore). Nothing here touches My food or grocery prices.

import type { Db } from '../sync/localStore';
import { UUID_SQL } from './schema';
import { cleanCurrency, cleanText, HOME_CURRENCY, isoDay, receiptDate } from '../domain/prices';
import {
  cleanAmount,
  cleanDishes,
  cleanPeople,
  MAX_PLACE,
  mealCategory,
  mealHow,
  mealSource,
  type MealCategory,
  type MealHow,
  type MealOut,
  type MealSource,
} from '../domain/mealsOut';

const now = () => new Date().toISOString();

export interface MealOutRow {
  uid: string;
  place: string;
  eaten_at: string;
  total: number;
  subtotal: number | null;
  tax: number | null;
  tip: number | null;
  category: string;
  how: string | null;
  people: number;
  dishes: string;
  source: string;
  currency: string;
  receipt: string | null;
}

function dishList(v: string): string[] {
  try {
    return cleanDishes(JSON.parse(v) as unknown);
  } catch {
    return [];
  }
}

export function toMealOut(r: MealOutRow): MealOut {
  const m: MealOut = {
    uid: r.uid,
    place: r.place,
    eatenAt: r.eaten_at,
    total: r.total,
    category: mealCategory(r.category),
    people: cleanPeople(r.people),
    dishes: dishList(r.dishes),
    source: mealSource(r.source),
    currency: r.currency || HOME_CURRENCY,
  };
  const subtotal = cleanAmount(r.subtotal);
  const tax = cleanAmount(r.tax);
  const tip = cleanAmount(r.tip);
  const how = mealHow(r.how);
  if (subtotal) m.subtotal = subtotal;
  if (tax) m.tax = tax;
  if (tip) m.tip = tip;
  if (how) m.how = how;
  if (r.receipt) m.receipt = r.receipt;
  return m;
}

/** Every meal out you (or the household) saved, newest first. */
export async function listMealsOut(db: Db): Promise<MealOut[]> {
  const rows = await db.getAllAsync<MealOutRow>(
    `SELECT uid, place, eaten_at, total, subtotal, tax, tip, category, how, people, dishes, source, currency, receipt
     FROM meals_out WHERE deleted = 0 ORDER BY eaten_at DESC, updated_at DESC`,
  );
  return rows.map(toMealOut);
}

/** A meal out as it's added: typed on the Spending page, or (later) read off a receipt. */
export interface NewMealOut {
  place: string;
  total: number;
  /** YYYY-MM-DD; today when missing or unlikely. */
  eatenAt?: string;
  subtotal?: number;
  tax?: number;
  tip?: number;
  category?: MealCategory;
  how?: MealHow;
  people?: number;
  dishes?: string[];
  source?: MealSource;
  currency?: string;
  receipt?: string;
}

/** Save a meal out. Returns its id, or undefined (nothing saved) without a place or a total. */
export async function addMealOut(db: Db, m: NewMealOut, today: Date = new Date()): Promise<string | undefined> {
  const place = cleanText(m.place, MAX_PLACE);
  const total = cleanAmount(m.total);
  if (!place || !total) return undefined;
  const uid = (await db.getFirstAsync<{ uid: string }>(`SELECT ${UUID_SQL} AS uid`))!.uid;
  await db.runAsync(
    `INSERT INTO meals_out (uid, place, eaten_at, total, subtotal, tax, tip, category, how, people, dishes, source, currency, receipt, updated_at, dirty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    uid,
    place,
    receiptDate(m.eatenAt, today) ?? isoDay(today),
    total,
    cleanAmount(m.subtotal) ?? null,
    cleanAmount(m.tax) ?? null,
    cleanAmount(m.tip) ?? null,
    mealCategory(m.category),
    mealHow(m.how) ?? null,
    cleanPeople(m.people ?? 1),
    JSON.stringify(cleanDishes(m.dishes ?? [])),
    mealSource(m.source),
    cleanCurrency(m.currency) ?? HOME_CURRENCY,
    m.receipt ?? null,
    now(),
  );
  return uid;
}

/** Fix what a meal cost (a misread or a typo). */
export async function setMealTotal(db: Db, uid: string, total: number): Promise<void> {
  const v = cleanAmount(total);
  if (!v) return;
  await db.runAsync('UPDATE meals_out SET total = ?, dirty = 1, updated_at = ? WHERE uid = ?', v, now(), uid);
}

/** Take a meal out of the figures. */
export async function deleteMealOut(db: Db, uid: string): Promise<void> {
  await db.runAsync('UPDATE meals_out SET deleted = 1, dirty = 1, updated_at = ? WHERE uid = ?', now(), uid);
}
