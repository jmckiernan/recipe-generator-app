// Plan dinners for the coming days from what you have.
//
// Goes day by day. Each day it picks the dinner that best uses what is closest
// to expiring *as of that day*, then "cooks" it against a running copy of your
// food so later days don't count the same chicken twice. Food that would expire
// before a later day is naturally used earlier.

import type { InventoryItem, Profile, Rating, Recipe, Suggestion } from './types';
import { changesForCooking, type InventoryChange } from './inventory';
import { suggest } from './matcher';
import { recipeMatchesTypes, recipeProtein } from './recipeFacts';
import { addDays, toISODate } from './shelfLife';
import { coreName } from './normalize';
import type { RecipeTypeId } from './recipeTypes';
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
  /** Ready-made 20-minute / high-protein versions of bank dishes, used when the time limit or types call for them. */
  versions?: Map<string, BankVersions>;
}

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
}

export interface WeekPlan {
  days: PlannedDay[];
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
  const pool = withVersions(recipes, versions, { maxMinutes: opts.maxMinutes, types: opts.types });
  // Dinners are real recipes; quick assemblies are a fallback when nothing else fits.
  const dinners = pool.filter((r) => r.kind === 'recipe');
  // "Made with": rank only dishes that use the gear (much smaller, so faster); the rest are the fallback.
  const wantGear = !!opts.gear?.length;
  const gearPool = wantGear ? pool.filter((r) => matchesGear(r, opts.gear)) : pool;
  const gearDinners = wantGear ? dinners.filter((r) => matchesGear(r, opts.gear)) : dinners;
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
      pick = rank(gearDinners)[0]?.s ?? rank(gearPool)[0]?.s;
      // Ran out of the kind asked for: plan another dinner rather than leave the night empty.
      if (!pick && (opts.types?.length || wantGear)) pick = rank(dinners, true)[0]?.s ?? rank(pool, true)[0]?.s;
    }

    if (!pick) {
      days.push({ date, usesExpiring: [], missing: [], reasons: [t('plan.week.nothingFits')] });
      lastProtein = undefined;
      continue;
    }
    used.add(pick.recipe.id);
    used.add(dishId(pick.recipe));
    lastProtein = recipeProtein(pick.recipe);
    days.push({
      ...toDay(pick, date),
      offType: (!!opts.types?.length && !recipeMatchesTypes(pick.recipe, opts.types)) || !matchesGear(pick.recipe, opts.gear),
    });
    inv = applyChanges(inv, changesForCooking(inv, pick.recipe, profile.staples, day));
  }

  const shopping: string[] = [];
  for (const d of days) for (const m of d.missing) if (!shopping.some((s) => coreName(s) === coreName(m))) shopping.push(m);

  const end = addDays(toISODate(start), opts.days - 1);
  const stillWasted = inv
    .filter((i) => i.expiresAt <= end && i.location !== 'freezer')
    .map((i) => ({ name: i.name, expiresAt: i.expiresAt }))
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));

  return { days, shopping, stillWasted };
}
