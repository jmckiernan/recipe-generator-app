// Plan dinners for the coming days from what you have.
//
// Goes day by day. Each day it picks the dinner that best uses what is closest
// to expiring *as of that day*, then "cooks" it against a running copy of your
// food so later days don't count the same chicken twice. Food that would expire
// before a later day is naturally used earlier.
//
// Dinners only: breakfast dishes, sides and desserts are left out, unless
// "Breakfast for dinner" is on (then one night of the week is a breakfast).
// A dinner you chose yourself is always kept, whatever it is.
//
// "Weekly treat" adds one dessert or bake to the week: on its first Saturday or
// Sunday, or sooner when a dessert can save food that won't last that long (soft
// bananas on Tuesday make Tuesday's banana bread). It is picked after the dinners,
// from the food they leave, so it never takes a dinner's chicken (or its last
// eggs); its shopping joins the list.

import type { InventoryItem, Profile, Rating, Recipe, Suggestion } from './types';
import { changesForCooking, type InventoryChange } from './inventory';
import { suggest } from './matcher';
import { recipeMatchesTypes, recipeProtein } from './recipeFacts';
import { addDays, toISODate } from './shelfLife';
import { coreName } from './normalize';
import { isSide, type RecipeTypeId } from './recipeTypes';
import { withVersions, type BankVersions } from './bankVersions';
import { matchesGear } from './search';
import { t } from '../i18n';

export interface WeekPlanOptions {
  days: number;
  /** Missing ingredients you're willing to buy for each dinner. */
  canBuy: number;
  /** Weeknight time limit, if any. */
  maxMinutes?: number;
  /** Dates (YYYY-MM-DD) with no dinner to plan: eating out, leftovers night. */
  skip?: string[];
  /** Recipes already chosen for some dates; the planner keeps them and plans around them. */
  fixed?: Record<string, string>;
  /** Recipes not to pick (e.g. the one you just swapped away). */
  avoid?: string[];
  /** Kinds of dinner wanted (high protein, pasta...). */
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
}

/** A breakfast dish? (the cached Breakfast type test) */
const isBreakfast = (r: Recipe) => recipeMatchesTypes(r, ['breakfast']);

/** A version and its dish count as the same dinner. */
const dishId = (r: Recipe) => r.variantOf ?? r.id;

export interface PlannedDay {
  date: string;
  /** undefined = night off, or nothing suitable */
  recipeId?: string;
  title?: string;
  minutes?: number;
  usesExpiring: string[];
  missing: string[];
  reasons: string[];
  /** Not the kind of dinner (or not made with the gear) asked for: none of that kind fit this night. */
  offType?: boolean;
  /** A breakfast dish, for a breakfast-for-dinner night. */
  breakfast?: boolean;
}

export interface WeekPlan {
  days: PlannedDay[];
  /** The week's treat, when asked for and one fits. */
  treat?: PlannedDay;
  /** Everything to buy for the whole plan, deduplicated. */
  shopping: string[];
  /** Food that will still expire unused, with the date it expires. */
  stillWasted: { name: string; expiresAt: string }[];
}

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
  const byId = new Map(recipes.map((r) => [r.id, r]));
  for (const v of versions.values()) for (const r of [v.quick, v.highProtein]) if (r) byId.set(r.id, r);
  let inv = inventory.filter((i) => i.category !== 'leftovers').map((i) => ({ ...i }));
  const days: PlannedDay[] = [];
  const used = new Set<string>();
  for (const id of [...Object.values(opts.fixed ?? {}), ...(opts.avoid ?? [])]) {
    used.add(id);
    const r = byId.get(id);
    if (r) used.add(dishId(r));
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

  for (let d = 0; d < opts.days; d++) {
    const date = addDays(toISODate(start), d);
    const day = at(date);
    if (opts.skip?.includes(date)) {
      days.push({ date, usesExpiring: [], missing: [], reasons: [t('plan.week.nightOff')] });
      continue;
    }

    let pick: Suggestion | undefined;
    const fixedId = opts.fixed?.[date];
    const fixedRecipe = fixedId ? byId.get(fixedId) : undefined;
    if (fixedRecipe) {
      // Keep the chosen dinner; score it against the food left on that day.
      pick = suggest([fixedRecipe], inv, profile, ratings, { canBuy: 99 }, day)[0] ?? {
        recipe: fixedRecipe,
        have: [],
        missing: fixedRecipe.ingredients.filter((i) => !i.optional).map((i) => i.name),
        usesExpiring: [],
        score: 0,
        reasons: [],
      };
    } else {
      const rank = (pool: Recipe[], anyKind = false) =>
        suggest(pool, inv, profile, ratings, { canBuy: opts.canBuy, maxMinutes: opts.maxMinutes, types: anyKind ? undefined : opts.types }, day)
          .filter((s) => !used.has(s.recipe.id) && !used.has(dishId(s.recipe)))
          .map((s) => {
            const p = recipeProtein(s.recipe);
            // Variety: not the same protein two nights running.
            const penalty = p && p === lastProtein ? 8 : 0;
            return { s, score: s.score - penalty };
          })
          .sort((a, b) => b.score - a.score);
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
      days.push({ date, usesExpiring: [], missing: [], reasons: [t('plan.week.nothingFits')] });
      lastProtein = undefined;
      continue;
    }
    const breakfast = isBreakfast(pick.recipe);
    if (breakfast && !fixedRecipe) breakfastsLeft--;
    used.add(pick.recipe.id);
    used.add(dishId(pick.recipe));
    lastProtein = recipeProtein(pick.recipe);
    days.push({
      ...toDay(pick, date),
      offType: (!!opts.types?.length && !recipeMatchesTypes(pick.recipe, opts.types)) || !matchesGear(pick.recipe, opts.gear),
      ...(breakfast ? { breakfast } : {}),
    });
    inv = applyChanges(inv, changesForCooking(inv, pick.recipe, profile.staples, day));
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
  for (const d of treat ? [...days, treat] : days)
    for (const m of d.missing) if (!shopping.some((s) => coreName(s) === coreName(m))) shopping.push(m);

  const end = addDays(toISODate(start), opts.days - 1);
  const stillWasted = inv
    .filter((i) => i.expiresAt <= end && i.location !== 'freezer')
    .map((i) => ({ name: i.name, expiresAt: i.expiresAt }))
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));

  return { days, ...(treat ? { treat } : {}), shopping, stillWasted };
}
