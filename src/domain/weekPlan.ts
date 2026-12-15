// Plan the coming days' meals from what you have.
//
// Goes day by day. Each day it picks the dinner (and, when they're on, the
// breakfast and lunch) that best uses what is closest to expiring *as of that
// day*, then "cooks" it against a running copy of your food so later meals don't
// count the same chicken twice. Within a day it goes breakfast, lunch, dinner.
// Food that would expire before a later day is naturally used earlier.
//
// Dinners: breakfast dishes, sides and desserts are left out, unless
// "Breakfast for dinner" is on (then one night of the week is a breakfast).
// Breakfasts and lunches: dishes for that meal (domain/recipeTypes fitsMeal) that
// take at most MEAL_MINUTES. Only the diet kinds (EVERY_MEAL_TYPES) apply to them;
// dish kinds, "Made with" and "Breakfast for dinner" are about dinner.
// "Leftovers for lunch": a lunch is the night before's dinner, cooked as a
// double batch, so there's nothing to cook at lunch.
// A meal you chose yourself is always kept, whatever it is.
//
// Dinner only (the default) plans exactly as before breakfast and lunch existed:
// the golden test (__tests__/matcherGolden.test.ts) holds it to that.
//
// "Weekly treat" adds one dessert or bake to the week: on its first Saturday or
// Sunday, or sooner when a dessert can save food that won't last that long (soft
// bananas on Tuesday make Tuesday's banana bread). It is picked after the week's meals,
// from the food they leave, so it never takes a meal's chicken (or its last
// eggs); its shopping joins the list.

import type { InventoryItem, Profile, Rating, Recipe, Suggestion } from './types';
import { changesForCooking, type InventoryChange } from './inventory';
import { suggest } from './matcher';
import { recipeMatchesTypes, recipeProtein } from './recipeFacts';
import { addDays, toISODate } from './shelfLife';
import { coreName } from './normalize';
import { DAY_MEALS, isSide, type DayMeal, type RecipeTypeId } from './recipeTypes';
import { withVersions, type BankVersions } from './bankVersions';
import { matchesGear } from './search';
import { t } from '../i18n';

/** The meals besides dinner. */
export type DaytimeMeal = Exclude<DayMeal, 'dinner'>;
export const DAYTIME_MEALS: DaytimeMeal[] = ['breakfast', 'lunch'];

/** One meal's chosen recipes and days without it. Dinner's are the plan's own `fixed` and `skip`. */
export interface MealSlots {
  /** The recipe chosen for each date (YYYY-MM-DD). */
  fixed: Record<string, string>;
  /** Dates with no breakfast (or lunch) to plan. */
  skip: string[];
}

export interface WeekPlanOptions {
  days: number;
  /** Missing ingredients you're willing to buy for each meal. */
  canBuy: number;
  /** Weeknight time limit for dinners, if any. */
  maxMinutes?: number;
  /** Dates (YYYY-MM-DD) with no dinner to plan: eating out, leftovers night. */
  skip?: string[];
  /** Dinners already chosen for some dates; the planner keeps them and plans around them. */
  fixed?: Record<string, string>;
  /** Recipes not to pick (e.g. the one you just swapped away). */
  avoid?: string[];
  /** Kinds of dinner wanted (high protein, pasta...). The diet kinds apply to breakfast and lunch too. */
  types?: RecipeTypeId[];
  /** "Made with": dinners that use any of these tools (domain/search APPLIANCES). */
  gear?: string[];
  /** "Breakfast for dinner": plan one breakfast night in the week. */
  breakfastNight?: boolean;
  /** "Weekly treat": plan one dessert or bake for the week. */
  treat?: boolean;
  /** The treat already chosen (recipe id); kept like a chosen dinner. */
  treatId?: string;
  /** The chosen treat's day (YYYY-MM-DD); the weekend if not given. */
  treatOn?: string;
  /** Ready-made 20-minute / high-protein versions of bank dishes, used when the time limit or types call for them. */
  versions?: Map<string, BankVersions>;
  /** Meals to plan each day. Missing or empty = dinner only. */
  meals?: DayMeal[];
  /** Breakfasts already chosen, and days without breakfast. */
  breakfast?: MealSlots;
  /** Lunches already chosen, and days without lunch. */
  lunch?: MealSlots;
  /** "Leftovers for lunch": lunch is the night before's dinner, cooked as a double batch. */
  leftoverLunch?: boolean;
  /**
   * Days whose lunch is cooked even with leftovers for lunch on (swapping a leftovers
   * lunch for a cooked one). Not saved: the lunch picked is then kept as a fixed one.
   */
  cookLunch?: string[];
}

/**
 * The most minutes a planned breakfast or lunch takes. Waits it leaves out (overnight
 * oats) don't count: a plan is made ahead, and the dish says to start the day before.
 */
export const MEAL_MINUTES: Record<DaytimeMeal, number> = { breakfast: 25, lunch: 30 };

/** Kinds of meal that apply to breakfast and lunch too. The rest (pasta, soup...) are about dinner. */
export const EVERY_MEAL_TYPES: readonly RecipeTypeId[] = ['high-protein', 'vegetarian', 'healthy'];

/** The picked kinds that apply to breakfast and lunch. */
export const everyMealTypes = (types: RecipeTypeId[] | undefined): RecipeTypeId[] => (types ?? []).filter((id) => EVERY_MEAL_TYPES.includes(id));

/** A breakfast dish? (the cached Breakfast type test) */
const isBreakfast = (r: Recipe) => recipeMatchesTypes(r, ['breakfast']);

/** A version and its dish count as the same dish. */
const dishId = (r: Recipe) => r.variantOf ?? r.id;

/**
 * Does tonight's dinner keep for tomorrow's lunch? Cooked dishes (curries, pasta, soups,
 * bowls...), not breakfasts, salads or sandwiches and tacos, which go soggy.
 */
export const makesLeftovers = (r: Recipe): boolean =>
  r.kind === 'recipe' && !isBreakfast(r) && !recipeMatchesTypes(r, ['salad']) && !recipeMatchesTypes(r, ['handheld']);

export interface PlannedDay {
  date: string;
  /** undefined = night (or meal) off, leftovers, or nothing suitable */
  recipeId?: string;
  title?: string;
  minutes?: number;
  usesExpiring: string[];
  missing: string[];
  reasons: string[];
  /** Not the kind of meal (or not made with the gear) asked for: none of that kind fit this day. */
  offType?: boolean;
  /** A breakfast dish, for a breakfast-for-dinner night. */
  breakfast?: boolean;
  /** Dinner: cooked as a double batch, and the extra is tomorrow's lunch ("Leftovers for lunch"). */
  extraForLunch?: boolean;
  /** Lunch: the leftovers of this dinner (its recipe id) from the night before. Nothing to cook. */
  leftoversOf?: string;
}

/** One planned meal. */
export type PlannedMeal = PlannedDay;

export interface WeekPlan {
  /** Dinners, one per day (with no recipe on each day when dinner isn't planned). */
  days: PlannedDay[];
  /** The week's treat, when asked for and one fits. */
  treat?: PlannedDay;
  /** Breakfasts, one per day, when breakfast is planned. */
  breakfasts?: PlannedDay[];
  /** Lunches, one per day, when lunch is planned. */
  lunches?: PlannedDay[];
  /** Everything to buy for the whole plan, deduplicated, in the order it's needed. */
  shopping: string[];
  /** Food that will still expire unused, with the date it expires. */
  stillWasted: { name: string; expiresAt: string }[];
}

// ---------- The plan's meals and slots ----------

/** The meals a plan covers, breakfast first. Dinner only when it doesn't say. */
export function planMeals(p: { meals?: DayMeal[] }): DayMeal[] {
  const on = DAY_MEALS.filter((m) => p.meals?.includes(m));
  return on.length ? on : ['dinner'];
}

type SlotHolder = Pick<WeekPlanOptions, 'fixed' | 'skip' | 'breakfast' | 'lunch'>;

/** A meal's chosen recipes and days off. Dinner's are the plan's `fixed` and `skip`. */
export function slotsOf(p: SlotHolder, meal: DayMeal): MealSlots {
  if (meal === 'dinner') return { fixed: p.fixed ?? {}, skip: p.skip ?? [] };
  return { fixed: p[meal]?.fixed ?? {}, skip: p[meal]?.skip ?? [] };
}

/** The plan with a meal's chosen recipes and days off replaced. */
export function withSlots<T extends SlotHolder>(p: T, meal: DayMeal, slots: MealSlots): T {
  return meal === 'dinner' ? { ...p, fixed: slots.fixed, skip: slots.skip } : { ...p, [meal]: slots };
}

type PlanShape = SlotHolder & { start: string; days: number; meals?: DayMeal[] };

/**
 * Turn a meal on or off. Off: its choices and days off go. On: the days before
 * `today` are left out (no meals planned in the past) and the rest are open for the
 * planner to fill. The last meal can't be turned off.
 */
export function setMealOn<T extends PlanShape>(p: T, meal: DayMeal, on: boolean, today: string): T {
  const meals = planMeals(p);
  if (on === meals.includes(meal) || (!on && meals.length === 1)) return p;
  const next = { ...p, meals: DAY_MEALS.filter((m) => (m === meal ? on : meals.includes(m))) };
  const past = Array.from({ length: p.days }, (_, d) => addDays(p.start, d)).filter((date) => date < today);
  return withSlots(next, meal, { fixed: {}, skip: on ? past : [] });
}

/** Drop the choices for these meals from `today` on, so they're planned again (days off stay). */
export function reopenAhead<T extends SlotHolder>(p: T, meals: DayMeal[], today: string): T {
  let next = p;
  for (const meal of meals) {
    const s = slotsOf(next, meal);
    next = withSlots(next, meal, { ...s, fixed: Object.fromEntries(Object.entries(s.fixed).filter(([date]) => date < today)) });
  }
  return next;
}

// ---------- Planning ----------

function applyChanges(inv: InventoryItem[], changes: InventoryChange[]): InventoryItem[] {
  return inv
    .map((i) => {
      const c = changes.find((x) => x.id === i.id);
      if (!c) return i;
      return c.kind === 'remove' ? null : { ...i, count: c.count, qtyLevel: c.qtyLevel };
    })
    .filter((i): i is InventoryItem => i !== null);
}

function toDay(s: Suggestion, date: string): PlannedDay {
  return {
    date,
    recipeId: s.recipe.id,
    title: s.recipe.title,
    minutes: s.recipe.minutes,
    usesExpiring: s.usesExpiring,
    missing: s.missing,
    reasons: s.reasons,
  };
}

/** Local midnight for a YYYY-MM-DD date (so "days until expiry" counts from that day). */
const at = (date: string) => new Date(`${date}T12:00:00`);

/** The treat's usual day: the plan's first Saturday or Sunday, else its last day. */
export function treatDate(dates: string[]): string {
  return dates.find((d) => [0, 6].includes(at(d).getDay())) ?? dates[dates.length - 1];
}

export function planWeek(
  recipes: Recipe[],
  inventory: InventoryItem[],
  profile: Profile,
  ratings: Rating[],
  opts: WeekPlanOptions,
  start: Date = new Date(),
): WeekPlan {
  const versions = opts.versions ?? new Map<string, BankVersions>();
  const meals = planMeals(opts);
  const wantDinner = meals.includes('dinner');
  const daytime = DAYTIME_MEALS.filter((m) => meals.includes(m));
  // Each dish in the version that suits the time limit and types asked for.
  const pool = withVersions(recipes, versions, { maxMinutes: opts.maxMinutes, types: opts.types, proteinFirst: profile.proteinFirst });
  // Main dishes only: no oatmeal, side salads or desserts as dinner.
  const mains = pool.filter((r) => !isBreakfast(r) && !isSide(r));
  // Dinners are real recipes; quick assemblies are a fallback when nothing else fits.
  const dinners = mains.filter((r) => r.kind === 'recipe');
  // "Made with": rank only dishes that use the gear (much smaller, so faster); the rest are the fallback.
  const wantGear = !!opts.gear?.length;
  const withGear = (list: Recipe[]) => (wantGear ? list.filter((r) => matchesGear(r, opts.gear)) : list);
  const gearPool = withGear(mains);
  const gearDinners = withGear(dinners);
  // Breakfast for dinner: the breakfast dishes that could fill that night.
  const breakfasts = opts.breakfastNight ? pool.filter((r) => isBreakfast(r) && !isSide(r)) : [];
  const gearBreakfasts = withGear(breakfasts);
  // Breakfast and lunch: dishes for that meal within its time, in the version that suits it.
  const mealTypes = everyMealTypes(opts.types);
  const mealPools = new Map<DaytimeMeal, Recipe[]>(
    daytime.map((meal) => {
      const cap = MEAL_MINUTES[meal];
      const list = withVersions(recipes, versions, { maxMinutes: cap, types: mealTypes, proteinFirst: profile.proteinFirst });
      return [meal, list.filter((r) => r.minutes <= cap && !isSide(r) && recipeMatchesTypes(r, [meal]))];
    }),
  );
  const byId = new Map(recipes.map((r) => [r.id, r]));
  for (const v of versions.values()) for (const r of [v.quick, v.highProtein]) if (r) byId.set(r.id, r);
  let inv = inventory.filter((i) => i.category !== 'leftovers').map((i) => ({ ...i }));
  const days: PlannedDay[] = [];
  const mealDays = new Map<DaytimeMeal, PlannedDay[]>(daytime.map((m) => [m, []]));
  // Every planned meal, in the order it's eaten (for the shopping list).
  const eaten: PlannedDay[] = [];
  const used = new Set<string>();
  const avoid = new Set(opts.avoid ?? []);
  // The meal that first used each dish: breakfast and lunch may repeat their own when nothing else is left.
  const usedFor = new Map<string, DaytimeMeal>();
  for (const id of [...(wantDinner ? Object.values(opts.fixed ?? {}) : []), ...(opts.avoid ?? [])]) {
    used.add(id);
    const r = byId.get(id);
    if (r) used.add(dishId(r));
  }
  const markUsed = (r: Recipe, meal?: DaytimeMeal) => {
    for (const id of [r.id, dishId(r)]) {
      used.add(id);
      if (meal && !usedFor.has(id)) usedFor.set(id, meal);
    }
  };
  for (const meal of daytime) {
    for (const id of Object.values(slotsOf(opts, meal).fixed)) {
      const r = byId.get(id);
      if (r) markUsed(r, meal);
    }
  }
  let lastProtein: string | undefined;
  // Nights the planner fills (not off, not already chosen). The last one is the
  // breakfast night if no breakfast has won a night on its own by then.
  const dates = Array.from({ length: opts.days }, (_, d) => addDays(toISODate(start), d));
  const chosen = (date: string) => {
    const id = opts.fixed?.[date];
    return id ? byId.get(id) : undefined;
  };
  const openDates = dates.filter((date) => !opts.skip?.includes(date) && !chosen(date));
  const lastOpen = openDates[openDates.length - 1];
  // One breakfast night a week; one you already have counts.
  let breakfastsLeft = opts.breakfastNight
    ? Math.max(0, 1 - dates.filter((date) => !opts.skip?.includes(date) && chosen(date) && isBreakfast(chosen(date)!)).length)
    : 0;
  const chosenFor = (meal: DaytimeMeal, date: string) => {
    const id = slotsOf(opts, meal).fixed[date];
    return id ? byId.get(id) : undefined;
  };
  /** Would this date's lunch be last night's leftovers? (Lunch planned, not off, not chosen, not to be cooked.) */
  const leftoverLunchOn = (date: string) =>
    !!opts.leftoverLunch &&
    daytime.includes('lunch') &&
    !slotsOf(opts, 'lunch').skip.includes(date) &&
    !chosenFor('lunch', date) &&
    !opts.cookLunch?.includes(date);
  /** A meal you chose, scored against the food left on that day. */
  const keep = (r: Recipe, day: Date): Suggestion =>
    suggest([r], inv, profile, ratings, { canBuy: 99 }, day)[0] ?? {
      recipe: r,
      have: [],
      missing: r.ingredients.filter((i) => !i.optional).map((i) => i.name),
      usesExpiring: [],
      score: 0,
      reasons: [],
    };
  /** The best open choices for a meal: by score, less for the same protein as the meal before. */
  const rankBy = (list: Recipe[], filters: { maxMinutes?: number; types?: RecipeTypeId[] }, day: Date, ok: (r: Recipe) => boolean) =>
    suggest(list, inv, profile, ratings, { canBuy: opts.canBuy, ...filters }, day)
      .filter((s) => ok(s.recipe))
      .map((s) => {
        const p = recipeProtein(s.recipe);
        // Variety: not the same protein two meals running.
        const penalty = p && p === lastProtein ? 8 : 0;
        return { s, score: s.score - penalty };
      })
      .sort((a, b) => b.score - a.score);
  const unused = (r: Recipe) => !used.has(r.id) && !used.has(dishId(r));

  /** Breakfast or lunch on a date. */
  function planDaytime(meal: DaytimeMeal, date: string, day: Date, leftover: Recipe | undefined): PlannedDay {
    if (slotsOf(opts, meal).skip.includes(date)) return { date, usesExpiring: [], missing: [], reasons: [] };
    const fixedRecipe = chosenFor(meal, date);
    if (meal === 'lunch' && !fixedRecipe && leftover) {
      // Last night's dinner was cooked double: nothing to cook or buy.
      lastProtein = recipeProtein(leftover);
      return { date, title: leftover.title, leftoversOf: leftover.id, usesExpiring: [], missing: [], reasons: [] };
    }
    let pick: Suggestion | undefined;
    if (fixedRecipe) pick = keep(fixedRecipe, day);
    else {
      const list = mealPools.get(meal)!;
      const rank = (anyKind: boolean, ok: (r: Recipe) => boolean) => rankBy(list, { types: anyKind ? undefined : mealTypes }, day, ok)[0]?.s;
      // Its own kind first; then any kind; then one this meal already had this week rather than nothing.
      const again = (r: Recipe) =>
        !avoid.has(r.id) && !avoid.has(dishId(r)) && [r.id, dishId(r)].every((id) => !used.has(id) || usedFor.get(id) === meal);
      pick = rank(false, unused) ?? (mealTypes.length ? rank(true, unused) : undefined) ?? rank(true, again);
    }
    if (!pick) {
      lastProtein = undefined;
      return { date, usesExpiring: [], missing: [], reasons: [t('plan.week.nothingFits')] };
    }
    markUsed(pick.recipe, meal);
    lastProtein = recipeProtein(pick.recipe);
    inv = applyChanges(inv, changesForCooking(inv, pick.recipe, profile.staples, day));
    return { ...toDay(pick, date), ...(mealTypes.length && !recipeMatchesTypes(pick.recipe, mealTypes) ? { offType: true } : {}) };
  }

  /** Dinner on a date. `lunchTomorrow`: tomorrow's lunch is tonight's leftovers, so cook it double if it keeps. */
  function planDinner(date: string, day: Date, lunchTomorrow: boolean): { day: PlannedDay; leftover?: Recipe } {
    if (opts.skip?.includes(date)) return { day: { date, usesExpiring: [], missing: [], reasons: [t('plan.week.nightOff')] } };

    let pick: Suggestion | undefined;
    const fixedId = opts.fixed?.[date];
    const fixedRecipe = fixedId ? byId.get(fixedId) : undefined;
    if (fixedRecipe) {
      // Keep the chosen dinner; score it against the food left on that day.
      pick = keep(fixedRecipe, day);
    } else {
      const rank = (list: Recipe[], anyKind = false) =>
        rankBy(list, { maxMinutes: opts.maxMinutes, types: anyKind ? undefined : opts.types }, day, unused);
      let best = rank(gearDinners)[0] ?? rank(gearPool)[0];
      if (breakfastsLeft > 0) {
        // A breakfast takes the night if it's the best fit, and the last open night at the latest.
        const b = rank(gearBreakfasts)[0] ?? rank(breakfasts)[0];
        if (b && (date === lastOpen || !best || b.score > best.score)) best = b;
      }
      pick = best?.s;
      // Ran out of the kind asked for: plan another dinner rather than leave the night empty.
      if (!pick && (opts.types?.length || wantGear)) pick = rank(dinners, true)[0]?.s ?? rank(mains, true)[0]?.s;
    }

    if (!pick) {
      lastProtein = undefined;
      return { day: { date, usesExpiring: [], missing: [], reasons: [t('plan.week.nothingFits')] } };
    }
    const breakfast = isBreakfast(pick.recipe);
    if (breakfast && !fixedRecipe) breakfastsLeft--;
    markUsed(pick.recipe);
    lastProtein = recipeProtein(pick.recipe);
    const extra = lunchTomorrow && makesLeftovers(pick.recipe);
    const planned: PlannedDay = {
      ...toDay(pick, date),
      offType: (!!opts.types?.length && !recipeMatchesTypes(pick.recipe, opts.types)) || !matchesGear(pick.recipe, opts.gear),
      ...(breakfast ? { breakfast } : {}),
      ...(extra ? { extraForLunch: true } : {}),
    };
    inv = applyChanges(inv, changesForCooking(inv, pick.recipe, profile.staples, day, extra ? 2 : 1));
    return { day: planned, leftover: extra ? pick.recipe : undefined };
  }

  // Last night's dinner, when it was cooked double for today's lunch.
  let leftover: Recipe | undefined;
  for (let d = 0; d < opts.days; d++) {
    const date = addDays(toISODate(start), d);
    const day = at(date);
    const fromLastNight = leftover;
    leftover = undefined;
    for (const meal of daytime) {
      const planned = planDaytime(meal, date, day, fromLastNight);
      mealDays.get(meal)!.push(planned);
      eaten.push(planned);
    }
    if (!wantDinner) {
      days.push({ date, usesExpiring: [], missing: [], reasons: [] });
      continue;
    }
    const dinner = planDinner(date, day, d + 1 < opts.days && leftoverLunchOn(addDays(date, 1)));
    days.push(dinner.day);
    eaten.push(dinner.day);
    leftover = dinner.leftover;
  }

  // The week's treat, from what the dinners leave.
  let treat: PlannedDay | undefined;
  if (opts.treat && dates.length) {
    const weekend = treatDate(dates);
    const chosenTreat = opts.treatId ? byId.get(opts.treatId) : undefined;
    let date = weekend;
    let pick: Suggestion | undefined;
    if (chosenTreat) {
      date = opts.treatOn && dates.includes(opts.treatOn) ? opts.treatOn : weekend;
      pick = suggest([chosenTreat], inv, profile, ratings, { canBuy: 99 }, at(date))[0] ?? {
        recipe: chosenTreat,
        have: [],
        missing: chosenTreat.ingredients.filter((i) => !i.optional).map((i) => i.name),
        usesExpiring: [],
        score: 0,
        reasons: [],
      };
    } else {
      // No weeknight time limit for a treat. "Made with" is a preference, not a rule.
      const sweets = recipes.filter((r) => recipeMatchesTypes(r, ['dessert']));
      const gearSweets = wantGear ? withGear(sweets) : [];
      const bestOn = (on: string) => {
        const rank = (list: Recipe[]) =>
          suggest(list, inv, profile, ratings, { canBuy: opts.canBuy, meal: 'dessert' }, at(on)).find(
            (s) => !used.has(s.recipe.id) && !used.has(dishId(s.recipe)),
          );
        return (gearSweets.length ? rank(gearSweets) : undefined) ?? rank(sweets);
      };
      // Sooner, to save food: the first day whose best dessert uses something that won't last to the weekend.
      const lastsTo = (name: string) => inv.some((i) => i.name === name && i.expiresAt >= weekend);
      for (const on of dates) {
        if (on >= weekend) break;
        const s = bestOn(on);
        if (s && s.usesExpiring.some((name) => !lastsTo(name))) {
          date = on;
          pick = s;
          break;
        }
      }
      pick ??= bestOn(weekend);
    }
    if (pick) {
      treat = toDay(pick, date);
      inv = applyChanges(inv, changesForCooking(inv, pick.recipe, profile.staples, at(date)));
    }
  }

  const shopping: string[] = [];
  for (const d of treat ? [...eaten, treat] : eaten)
    for (const m of d.missing) if (!shopping.some((s) => coreName(s) === coreName(m))) shopping.push(m);

  const end = addDays(toISODate(start), opts.days - 1);
  const stillWasted = inv
    .filter((i) => i.expiresAt <= end && i.location !== 'freezer')
    .map((i) => ({ name: i.name, expiresAt: i.expiresAt }))
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));

  const breakfastDays = mealDays.get('breakfast');
  const lunchDays = mealDays.get('lunch');
  return {
    days,
    ...(breakfastDays ? { breakfasts: breakfastDays } : {}),
    ...(lunchDays ? { lunches: lunchDays } : {}),
    ...(treat ? { treat } : {}),
    shopping,
    stillWasted,
  };
}
