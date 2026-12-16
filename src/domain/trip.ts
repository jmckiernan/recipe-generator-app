// Trip mode: going out of town. You say when you leave and when you're back; this
// sorts your food into what to cook before you go, what to freeze, what to cook and
// then freeze, what to give away, and what's fine until you're back.
//
// Food is "at risk" when it's in the fridge or pantry and its date is before the day
// after you're back (TRIP_BUFFER_DAYS: nobody cooks the night they get home), or it's
// marked Use soon. The freezer is left alone.
//
// First the dinners before you leave are planned with the week planner
// (domain/weekPlan), with food that won't last the trip ranked as expiring. Then
// those dinners are "cooked" against a copy of your food, in order, so we know what
// they use up. Whatever at-risk food is left goes by how it freezes (domain/freezing).
//
// Pure functions, no AI: the whole plan is worked out on the phone.

import type { InventoryItem, Profile, Rating, Recipe } from './types';
import { changesForCooking } from './inventory';
import { addDays, daysUntil, toISODate } from './shelfLife';
import { freezeInfo, type FreezeInfo } from './freezing';
import { planWeek, type PlannedDay } from './weekPlan';
import type { BankVersions } from './bankVersions';

/** When you leave and when you're back (YYYY-MM-DD). */
export interface Trip {
  leave: string;
  back: string;
}

/** Days after you're back that food still has to last. */
export const TRIP_BUFFER_DAYS = 1;
/** The most dinners planned before a trip. */
export const MAX_DAYS_BEFORE = 14;
/** The longest trip the screen offers, in nights. */
export const MAX_NIGHTS = 60;

export type TripGroup = 'use' | 'freeze' | 'cook' | 'giveAway' | 'pastDate' | 'fine';
/** The order the groups are shown in. */
export const TRIP_GROUPS: readonly TripGroup[] = ['use', 'freeze', 'cook', 'giveAway', 'pastDate', 'fine'];

export interface TripItem {
  item: InventoryItem;
  group: TripGroup;
  freeze: FreezeInfo;
  /** Titles of the dinners before you leave that use some or all of it. */
  meals: string[];
}

export interface TripPlan {
  trip: Trip;
  /** Nights away. */
  nights: number;
  /** Dinners to plan before leaving (0 when you leave today). */
  daysBefore: number;
  /** Dinners from today until the night before you leave. */
  meals: PlannedDay[];
  /** Your food, by what to do with it. Each group sorted by date, soonest first. */
  groups: Record<TripGroup, TripItem[]>;
  /** What the dinners need from the store. */
  shopping: string[];
}

export interface TripOptions {
  /** Missing ingredients you're willing to buy per dinner. */
  canBuy: number;
  versions?: Map<string, BankVersions>;
}

/** Nights between leaving and coming back. */
export function tripNights(trip: Trip): number {
  return Math.max(0, daysUntil(trip.back, new Date(`${trip.leave}T12:00:00`)));
}

/** A trip from a leave date and a number of nights. */
export function tripFrom(leave: string, nights: number): Trip {
  return { leave, back: addDays(leave, Math.max(1, nights)) };
}

/** The trip still matters: you're not back yet. */
export function tripCurrent(trip: Trip | null | undefined, today: Date = new Date()): trip is Trip {
  return !!trip && daysUntil(trip.back, today) >= 0;
}

/** You've left (before today: on the day you leave you're still home) and aren't back yet. */
export function tripUnderway(trip: Trip, today: Date = new Date()): boolean {
  return daysUntil(trip.leave, today) < 0 && daysUntil(trip.back, today) > 0;
}

/** The first day food has to last to: the day after you're back. */
export function lastsUntil(trip: Trip): string {
  return addDays(trip.back, TRIP_BUFFER_DAYS);
}

/** Won't last until after you're back: in the fridge or pantry, dated before then, or marked Use soon. */
export function atRisk(item: InventoryItem, trip: Trip): boolean {
  if (item.location === 'freezer') return false;
  return !!item.useSoon || item.expiresAt.localeCompare(lastsUntil(trip)) < 0;
}

export function planTrip(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  ratings: Rating[],
  trip: Trip,
  opts: TripOptions,
  today: Date = new Date(),
): TripPlan {
  const daysBefore = Math.min(MAX_DAYS_BEFORE, Math.max(0, daysUntil(trip.leave, today)));
  const mustLast = daysUntil(lastsUntil(trip), today);

  // Dinners before leaving. Food that won't last the trip counts as expiring, so the
  // planner reaches for it first, soonest date first.
  let meals: PlannedDay[] = [];
  let shopping: string[] = [];
  if (daysBefore > 0) {
    const urgent: Profile = { ...profile, expiryWarnDays: Math.max(profile.expiryWarnDays, mustLast - 1) };
    const plan = planWeek(recipes, inventory, urgent, ratings, { days: daysBefore, canBuy: opts.canBuy, versions: opts.versions }, today);
    meals = plan.days;
    shopping = plan.shopping;
  }

  // Cook those dinners against a copy of the food, in order: what's left afterwards is what needs a plan.
  const byId = new Map(recipes.map((r) => [r.id, r]));
  for (const v of opts.versions?.values() ?? []) for (const r of [v.quick, v.highProtein]) if (r) byId.set(r.id, r);
  let left = inventory.filter((i) => i.category !== 'leftovers').map((i) => ({ ...i }));
  const usedIn = new Map<number, string[]>();
  for (const day of meals) {
    const recipe = day.recipeId ? byId.get(day.recipeId) : undefined;
    if (!recipe) continue;
    const changes = changesForCooking(left, recipe, profile.staples, new Date(`${day.date}T12:00:00`));
    for (const c of changes) usedIn.set(c.id, [...(usedIn.get(c.id) ?? []), recipe.title]);
    const gone = new Set(changes.filter((c) => c.kind === 'remove').map((c) => c.id));
    const updated = new Map(changes.flatMap((c) => (c.kind === 'update' ? [[c.id, c] as const] : [])));
    left = left
      .filter((i) => !gone.has(i.id))
      .map((i) => {
        const u = updated.get(i.id);
        return u ? { ...i, count: u.count, qtyLevel: u.qtyLevel } : i;
      });
  }
  const stillHave = new Set(left.map((i) => i.id));

  const groups = Object.fromEntries(TRIP_GROUPS.map((g) => [g, [] as TripItem[]])) as Record<TripGroup, TripItem[]>;
  for (const item of inventory) {
    const freeze = freezeInfo(item);
    const entry = (group: TripGroup): TripItem => ({ item, group, freeze, meals: usedIn.get(item.id) ?? [] });
    if (!atRisk(item, trip)) groups.fine.push(entry('fine'));
    else if (daysUntil(item.expiresAt, today) < 0) groups.pastDate.push(entry('pastDate'));
    else if (item.category !== 'leftovers' && !stillHave.has(item.id)) groups.use.push(entry('use'));
    else if (freeze.raw) groups.freeze.push(entry('freeze'));
    else if (freeze.cooked) groups.cook.push(entry('cook'));
    else groups.giveAway.push(entry('giveAway'));
  }
  for (const g of TRIP_GROUPS) groups[g].sort((a, b) => a.item.expiresAt.localeCompare(b.item.expiresAt));

  return { trip, nights: tripNights(trip), daysBefore, meals, groups, shopping };
}

/** How many foods need something done before you go (everything but "fine"). */
export function needsAction(plan: TripPlan): number {
  return TRIP_GROUPS.filter((g) => g !== 'fine').reduce((n, g) => n + plan.groups[g].length, 0);
}

/** Today's date, for a trip leaving today. */
export const todayISO = (today: Date = new Date()): string => toISODate(today);

/** How many foods won't last the trip, without planning dinners (for Tonight's card). */
export function atRiskCount(inventory: InventoryItem[], trip: Trip): number {
  return inventory.filter((i) => atRisk(i, trip)).length;
}
