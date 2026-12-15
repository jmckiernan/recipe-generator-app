// The weekly "plan next week" reminder (feature 9).
//
// On a day and time you choose: "Plan next week: 5 dinners ready from what you
// have; 4 things to buy". Phones get a local notification; the web shows a card
// on Tonight that day. Everything here is pure so it can be tested.

import type { InventoryItem, Profile, Rating, Recipe } from './types';
import { planMeals, planWeek, type MealSlots, type WeekPlanOptions } from './weekPlan';
import type { DayMeal } from './recipeTypes';
import { addDays, toISODate } from './shelfLife';
import type { BankVersions } from './bankVersions';
import { t, type TKey } from '../i18n';

export interface PlanReminderSettings {
  on: boolean;
  /** 0 = Sunday ... 6 = Saturday (JavaScript Date.getDay()). */
  weekday: number;
  hour: number;
  minute: number;
  /** Web: the date (YYYY-MM-DD) the "Plan next week" card was dismissed. */
  dismissedOn?: string;
}

/** Off until you turn it on; turning it on suggests Sunday 5 pm. */
export const DEFAULT_PLAN_REMINDER: PlanReminderSettings = { on: false, weekday: 0, hour: 17, minute: 0 };

export function planReminderOf(profile: Pick<Profile, 'planReminder'>): PlanReminderSettings {
  return { ...DEFAULT_PLAN_REMINDER, ...profile.planReminder };
}

/** The week-plan settings the planner screen saves (src/db/repo WeekPlanState). */
export interface SavedPlan {
  start: string;
  days: number;
  canBuy: number;
  maxMinutes?: number;
  skip: string[];
  fixed: Record<string, string>;
  types?: WeekPlanOptions['types'];
  /** Meals planned each day (missing: dinner only). */
  meals?: DayMeal[];
  breakfast?: MealSlots;
  lunch?: MealSlots;
  leftoverLunch?: boolean;
}

export interface PlanSummary {
  /** First night of the week summarised (YYYY-MM-DD). */
  start: string;
  /** Nights with a dinner you can cook without buying anything (with `meals`: meals to cook, any meal). */
  readyDinners: number;
  /** Nights with a dinner at all, some needing a purchase (with `meals`: meals to cook). */
  plannedDinners: number;
  /** The plan has breakfast or lunch too: the counts are meals, and the text says so. */
  meals?: boolean;
  /** Things to buy for the whole week, deduplicated. */
  toBuy: number;
  /** Food that will go off before the plan uses it. */
  goingOff: string[];
}

/** Same defaults as "Plan my week" on the Week plan screen. */
const PLANNER_DEFAULTS = { canBuy: 1, maxMinutes: 45 };

/**
 * What a 7-night plan starting on `start` looks like with the food you have.
 * If you already have a plan covering that date, its choices (locked dinners,
 * nights off, buying limit, kinds of dinner) are kept so the numbers match the
 * Week plan screen. Which meals you plan (and leftovers for lunch) carry over to
 * the next week, as the Week plan screen does. Pass the planning profile so
 * allergies are respected.
 */
export function planSummary(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  ratings: Rating[],
  start: Date,
  opts: { saved?: SavedPlan | null; versions?: Map<string, BankVersions> } = {},
): PlanSummary {
  const startDate = toISODate(start);
  const saved = opts.saved;
  const covers = !!saved && saved.start <= startDate && startDate <= addDays(saved.start, saved.days - 1);
  const plan = planWeek(
    recipes,
    inventory,
    profile,
    ratings,
    {
      days: 7,
      canBuy: covers ? saved!.canBuy : PLANNER_DEFAULTS.canBuy,
      maxMinutes: covers ? saved!.maxMinutes : PLANNER_DEFAULTS.maxMinutes,
      types: covers ? saved!.types : undefined,
      skip: covers ? saved!.skip : [],
      fixed: covers ? saved!.fixed : {},
      meals: saved?.meals,
      breakfast: covers ? saved!.breakfast : undefined,
      lunch: covers ? saved!.lunch : undefined,
      leftoverLunch: saved?.leftoverLunch,
      versions: opts.versions,
    },
    start,
  );
  const meals = planMeals({ meals: saved?.meals });
  const daytime = meals.some((m) => m !== 'dinner');
  // Meals to cook: leftovers lunches don't count.
  const cooked = [...plan.days, ...(plan.breakfasts ?? []), ...(plan.lunches ?? [])].filter((d) => d.recipeId);
  return {
    start: startDate,
    readyDinners: cooked.filter((d) => d.missing.length === 0).length,
    plannedDinners: cooked.length,
    ...(daytime ? { meals: true } : {}),
    toBuy: plan.shopping.length,
    goingOff: plan.stillWasted.map((w) => w.name),
  };
}

const COUNT_KEYS = {
  dinners: { ready: 'plan.reminder.ready', withShopping: 'plan.reminder.withShopping', addFood: 'plan.reminder.addFood', body: 'plan.reminder.body' },
  meals: { ready: 'plan.reminder.readyMeals', withShopping: 'plan.reminder.withShoppingMeals', addFood: 'plan.reminder.addFoodMeals', body: 'plan.reminder.bodyMeals' },
} as const satisfies Record<string, Record<string, TKey>>;

/** One line, e.g. "5 dinners ready from what you have; 4 things to buy". */
export function summaryLine(s: PlanSummary): string {
  const k = COUNT_KEYS[s.meals ? 'meals' : 'dinners'];
  const parts: string[] = [];
  if (s.readyDinners > 0) parts.push(t(k.ready, { count: s.readyDinners }));
  else if (s.plannedDinners > 0) parts.push(t(k.withShopping, { count: s.plannedDinners }));
  else parts.push(t(k.addFood));
  if (s.toBuy > 0) parts.push(t('plan.reminder.toBuy', { count: s.toBuy }));
  if (s.goingOff.length > 0) {
    const names = s.goingOff.slice(0, 2).join(', ');
    const all = s.goingOff.length > 2 ? t('plan.reminder.andMore', { names, count: s.goingOff.length - 2 }) : names;
    parts.push(t('plan.reminder.goingOff', { names: all, count: s.goingOff.length }));
  }
  return parts.join('; ');
}

export function reminderText(s: PlanSummary): { title: string; body: string } {
  return { title: t('plan.reminder.title'), body: t(COUNT_KEYS[s.meals ? 'meals' : 'dinners'].body, { summary: capitalize(summaryLine(s)) }) };
}

/** For reminders further ahead, whose numbers can't be known yet. Read when used, in the app language. */
export const GENERIC_REMINDER = {
  get title(): string {
    return t('plan.reminder.title');
  },
  get body(): string {
    return t('plan.reminder.genericBody');
  },
};

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The next `count` times the reminder goes off, strictly after `now`. */
export function nextReminderTimes(r: Pick<PlanReminderSettings, 'weekday' | 'hour' | 'minute'>, now: Date, count = 1): Date[] {
  const first = new Date(now);
  first.setHours(r.hour, r.minute, 0, 0);
  first.setDate(first.getDate() + ((r.weekday - now.getDay() + 7) % 7));
  if (first <= now) first.setDate(first.getDate() + 7);
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(first);
    d.setDate(first.getDate() + 7 * i);
    d.setHours(r.hour, r.minute, 0, 0); // stays on the clock time across daylight-saving changes
    return d;
  });
}

/** Web: show the "Plan next week" card from the chosen time until the end of that day, unless dismissed. */
export function showPlanCard(r: PlanReminderSettings, now: Date): boolean {
  const minutes = now.getHours() * 60 + now.getMinutes();
  return r.on && now.getDay() === r.weekday && minutes >= r.hour * 60 + r.minute && r.dismissedOn !== toISODate(now);
}

const WEEKDAY_IDS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/** 0 → "Sunday" / "domingo", in the app language. */
export function weekdayName(day: number): string {
  return t(`common.weekdays.${WEEKDAY_IDS[day]}` as TKey);
}

/** 0 → "Sun" / "dom", in the app language. */
export function weekdayShort(day: number): string {
  return t(`common.weekdaysShort.${WEEKDAY_IDS[day]}` as TKey);
}

export function timeLabel(hour: number, minute = 0): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}${minute ? `:${String(minute).padStart(2, '0')}` : ''} ${hour < 12 ? t('plan.reminder.am') : t('plan.reminder.pm')}`;
}
