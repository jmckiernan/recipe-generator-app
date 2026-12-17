// Meals out: what eating out costs, next to what groceries cost, so the Spending page can
// show the share of food money that goes to restaurants month by month (and, we hope,
// falling as people cook more). One entry per meal: a restaurant receipt, an email or text
// receipt, a delivery order, or one typed on the Spending page.
//
// Kept apart from grocery prices (domain/prices) on purpose: a meal out is never food on
// My food, never "your price" for a recipe's ingredients, and never counts toward the
// weekly grocery budget. Its total is what was paid, tax and tip included; grocery lines
// are before tax, and the page says so.
//
// Money is in US dollars, like grocery prices: a meal in another currency is kept and
// left out of every figure.

import { counts, HOME_CURRENCY, MAX_PAID } from './prices';
import { lastMonths, type MonthKey } from './spendingReport';
import type { Purchase } from './prices';

export type MealCategory = 'fast_food' | 'restaurant' | 'cafe' | 'bar' | 'other';
export const MEAL_CATEGORIES: MealCategory[] = ['fast_food', 'restaurant', 'cafe', 'bar', 'other'];

export type MealHow = 'dine_in' | 'takeout' | 'delivery';
export const MEAL_HOWS: MealHow[] = ['dine_in', 'takeout', 'delivery'];

/** Where the entry came from: a paper receipt, a screenshot (email, text), a delivery order, or typed. */
export type MealSource = 'receipt' | 'screenshot' | 'order' | 'typed';
export const MEAL_SOURCES: MealSource[] = ['receipt', 'screenshot', 'order', 'typed'];

export interface MealOut {
  uid: string;
  /** "Chipotle". */
  place: string;
  /** YYYY-MM-DD */
  eatenAt: string;
  /** What was paid: tax and tip included. */
  total: number;
  subtotal?: number;
  tax?: number;
  tip?: number;
  category: MealCategory;
  how?: MealHow;
  /** How many it fed (1 unless someone says), for the cost per person. */
  people: number;
  /** What was ordered, when a receipt lists it. Never added to My food. */
  dishes: string[];
  source: MealSource;
  currency: string;
  /** The receipt it was read from, when there was one. */
  receipt?: string;
}

/** Longest place name kept (the household database allows the same). */
export const MAX_PLACE = 60;
/** Most people one meal can be for. */
export const MAX_PEOPLE = 50;
/** Most dishes kept per meal, and the longest dish name. */
export const MAX_DISHES = 30;
export const MAX_DISH = 80;

const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | undefined =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;

export const mealCategory = (v: unknown): MealCategory => oneOf(v, MEAL_CATEGORIES) ?? 'restaurant';
export const mealHow = (v: unknown): MealHow | undefined => oneOf(v, MEAL_HOWS);
export const mealSource = (v: unknown): MealSource => oneOf(v, MEAL_SOURCES) ?? 'typed';

/** A meal's total, tax or tip: dollars and cents, or undefined when it isn't one. Up to MAX_PAID like a price. */
export function cleanAmount(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > MAX_PAID) return undefined;
  return Math.round(n * 100) / 100;
}

/** How many people a meal fed: a whole number from 1 to MAX_PEOPLE, 1 when unclear. */
export function cleanPeople(v: unknown): number {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 1 ? Math.min(MAX_PEOPLE, n) : 1;
}

/** The dishes as kept: trimmed, non-empty, at most MAX_DISHES of MAX_DISH characters. */
export function cleanDishes(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((d): d is string => typeof d === 'string')
    .map((d) => d.trim().replace(/\s+/g, ' ').slice(0, MAX_DISH).trim())
    .filter(Boolean)
    .slice(0, MAX_DISHES);
}

export const mealCounts = (m: Pick<MealOut, 'currency'>) => m.currency === HOME_CURRENCY;

// ---------- Groceries vs eating out ----------

export interface FoodMonth {
  month: MonthKey;
  /** Grocery lines (before tax). */
  groceries: number;
  /** Meals out (tax and tip included). */
  eatingOut: number;
  meals: number;
  /** Eating out as a share of all food money, 0–100; undefined with nothing spent. */
  share?: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function shareOf(eatingOut: number, groceries: number): number | undefined {
  const all = eatingOut + groceries;
  return all > 0 ? Math.round((eatingOut / all) * 100) : undefined;
}

/** Groceries and eating out for each of the last `n` months, oldest first, ending with this one. */
export function foodMonths(purchases: Purchase[], meals: MealOut[], today: Date = new Date(), n = 12): FoodMonth[] {
  const keys = lastMonths(today, n);
  const rows = new Map<MonthKey, FoodMonth>(keys.map((k) => [k, { month: k, groceries: 0, eatingOut: 0, meals: 0 }]));
  for (const p of purchases) {
    if (!counts(p)) continue;
    const r = rows.get(p.boughtAt.slice(0, 7));
    if (r) r.groceries += p.paid;
  }
  for (const m of meals) {
    if (!mealCounts(m)) continue;
    const r = rows.get(m.eatenAt.slice(0, 7));
    if (!r) continue;
    r.eatingOut += m.total;
    r.meals += 1;
  }
  return keys.map((k) => {
    const r = rows.get(k)!;
    const groceries = round2(r.groceries);
    const eatingOut = round2(r.eatingOut);
    return { month: k, groceries, eatingOut, meals: r.meals, share: shareOf(eatingOut, groceries) };
  });
}

export interface ShareTrend {
  /** This month's eating-out share, 0–100. */
  now: number;
  /** The average share over the earlier months that had food spending. */
  before: number;
  /** How many earlier months that average is over. */
  months: number;
  direction: 'down' | 'up' | 'same';
}

/** Fewest earlier months with spending before this month is compared with them. */
export const TREND_MIN_MONTHS = 2;
/** Points of difference below which the share is "about the same". */
export const TREND_SAME = 3;

/**
 * This month's eating-out share against the earlier months (each month weighted the same),
 * or undefined until there's this month and at least TREND_MIN_MONTHS earlier months to go on.
 */
export function shareTrend(rows: FoodMonth[]): ShareTrend | undefined {
  const now = rows[rows.length - 1];
  if (!now || now.share === undefined) return undefined;
  const earlier = rows.slice(0, -1).filter((r) => r.share !== undefined);
  if (earlier.length < TREND_MIN_MONTHS) return undefined;
  const before = Math.round(earlier.reduce((s, r) => s + (r.share ?? 0), 0) / earlier.length);
  const diff = now.share - before;
  const direction = Math.abs(diff) < TREND_SAME ? 'same' : diff < 0 ? 'down' : 'up';
  return { now: now.share, before, months: earlier.length, direction };
}

/** Meals out, newest first (ties: the most recently changed order is kept). */
export function newestFirst(meals: MealOut[]): MealOut[] {
  return [...meals].sort((a, b) => b.eatenAt.localeCompare(a.eatenAt));
}

/** Meals in another currency, left out of the figures: how many, by currency. */
export function otherCurrencyMeals(meals: MealOut[]): { currency: string; meals: number }[] {
  const by = new Map<string, number>();
  for (const m of meals) if (!mealCounts(m)) by.set(m.currency, (by.get(m.currency) ?? 0) + 1);
  return [...by].map(([currency, n]) => ({ currency, meals: n }));
}

// ---------- The same meal twice ----------

/** Place names compared loosely: "CHIPOTLE #1234" and "Chipotle" are the same place. */
export function samePlace(a: string, b: string): boolean {
  const plain = (s: string) =>
    s
      .toLowerCase()
      .replace(/#\s*\d+/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const x = plain(a);
  const y = plain(b);
  return !!x && !!y && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `));
}

/**
 * A meal out already saved that looks like this one (same place and day, total within a
 * dollar: a paper receipt and its email copy, or a tip added later), or undefined.
 */
export function likelySaved(meals: MealOut[], m: Pick<MealOut, 'place' | 'eatenAt' | 'total'>): MealOut | undefined {
  return meals.find((x) => x.eatenAt === m.eatenAt && Math.abs(x.total - m.total) <= 1 && samePlace(x.place, m.place));
}


// ---------- Where the eating-out money went: by restaurant ----------

export interface PlaceSpend {
  /** The name as most recently saved ("Chipotle"). */
  place: string;
  spent: number;
  /** Percent of the eating-out money in the period, whole number. */
  share: number;
  /** The visits, newest first. */
  meals: MealOut[];
}

export interface PlacesReport {
  total: number;
  places: PlaceSpend[];
}

/**
 * Meals out in the given months (YYYY-MM), grouped by restaurant, most spent first. Names
 * that are the same place ("CHIPOTLE #1234", "Chipotle") are one restaurant. Meals in
 * another currency aren't counted.
 */
export function mealsByPlace(meals: MealOut[], months: string[]): PlacesReport {
  const inPeriod = newestFirst(meals.filter((m) => mealCounts(m) && months.includes(m.eatenAt.slice(0, 7))));
  const groups: { place: string; meals: MealOut[] }[] = [];
  for (const m of inPeriod) {
    const g = groups.find((x) => samePlace(x.place, m.place));
    if (g) g.meals.push(m);
    else groups.push({ place: m.place, meals: [m] });
  }
  const total = round2(inPeriod.reduce((s, m) => s + m.total, 0));
  const places = groups
    .map((g) => {
      const spent = round2(g.meals.reduce((s, m) => s + m.total, 0));
      return { place: g.place, spent, share: total ? Math.round((spent / total) * 100) : 0, meals: g.meals };
    })
    .sort((a, b) => b.spent - a.spent || a.place.localeCompare(b.place));
  return { total, places };
}
