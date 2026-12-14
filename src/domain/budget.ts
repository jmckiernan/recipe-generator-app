// Budget mode: an optional weekly grocery budget, and a preference for cheaper
// recipes. Everything here is an estimate built on domain/cost.ts (a static table
// of typical US grocery prices), so the wording always says "about" / "est.".
//
// Food you already have counts as free: a recipe only costs what you'd still
// have to buy for it. Settings live in the profile on this device only.

import type { Profile, Recipe } from './types';
import { costPerServing, formatEstimate, ingredientCost, itemCost } from './cost';
import { coreName } from './normalize';
import { t } from '../i18n';

export interface BudgetSettings {
  /** Budget mode: rank cheaper recipes higher and show estimated costs. */
  on: boolean;
  /** Weekly grocery budget in dollars. Missing = no budget, just cheaper picks. */
  weekly?: number;
}

export const DEFAULT_BUDGET: BudgetSettings = { on: false };

/** Choices offered on Taste & settings. */
export const WEEKLY_BUDGET_CHOICES = [50, 75, 100, 150, 200];

/** Most a recipe's cost can lower its score, so food about to expire still comes first. */
export const MAX_BUDGET_PENALTY = 15;
/** Score points per dollar you'd spend per serving. */
export const PENALTY_PER_DOLLAR = 3;

export function budgetOf(p: Pick<Profile, 'budget'> | undefined): BudgetSettings {
  const b = p?.budget;
  if (!b) return DEFAULT_BUDGET;
  const weekly = typeof b.weekly === 'number' && b.weekly > 0 ? b.weekly : undefined;
  return { on: !!b.on, weekly };
}

export function budgetModeOn(p: Pick<Profile, 'budget'> | undefined): boolean {
  return budgetOf(p).on;
}

const servingsOf = (r: Pick<Recipe, 'servings'>) => (r.servings && r.servings > 0 ? r.servings : 2);

/**
 * What you'd spend on a recipe's missing ingredients, for the amounts the recipe
 * uses. `missing` holds ingredient names as the matcher reports them.
 */
export function missingSpend(recipe: Pick<Recipe, 'ingredients'>, missing: string[]): number {
  if (!missing.length) return 0;
  const want = new Set(missing.map((m) => coreName(m)));
  return recipe.ingredients
    .filter((i) => !i.optional && want.has(coreName(i.name)))
    .reduce((s, i) => s + ingredientCost(i), 0);
}

/** Out-of-pocket cost per serving: only the missing ingredients count. */
export function spendPerServing(recipe: Pick<Recipe, 'ingredients' | 'servings'>, missing: string[]): number {
  return missingSpend(recipe, missing) / servingsOf(recipe);
}

/** How much budget mode lowers a suggestion's score: more to buy per serving = lower. */
export function budgetPenalty(recipe: Pick<Recipe, 'ingredients' | 'servings'>, missing: string[]): number {
  return Math.min(MAX_BUDGET_PENALTY, spendPerServing(recipe, missing) * PENALTY_PER_DOLLAR);
}

/**
 * "Cheap eats": cheapest first. Sorted by what you'd spend per serving (food you
 * have is free), then by the full estimated cost per serving, then the original order.
 */
export function cheapestFirst<T extends { recipe: Recipe; missing?: string[] }>(list: T[]): T[] {
  return list
    .map((x, i) => ({ x, i, spend: spendPerServing(x.recipe, x.missing ?? []), full: costPerServing(x.recipe) }))
    .sort((a, b) => a.spend - b.spend || a.full - b.full || a.i - b.i)
    .map((e) => e.x);
}

/** Recipes by estimated cost per serving, low to high (for lists with no fridge match). */
export function recipesCheapestFirst(list: Recipe[]): Recipe[] {
  return cheapestFirst(list.map((recipe) => ({ recipe }))).map((e) => e.recipe);
}

/** Estimated spend for a list of foods to buy: a typical pack of each, duplicates counted once. */
export function shoppingSpend(names: string[]): number {
  const seen = new Set<string>();
  let total = 0;
  for (const n of names) {
    const key = coreName(n);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    total += itemCost(n);
  }
  return total;
}

/** "about $2.40" / "about $38", built on formatEstimate. */
export function about(n: number, cents = false): string {
  return t('food.budget.about', { amount: formatEstimate(n, cents).replace(/^≈/, '') });
}

/** "about $2.40/serving" for recipe cards; empty for a recipe with no ingredients yet. */
export function perServingLabel(recipe: Pick<Recipe, 'ingredients' | 'kind' | 'servings'>): string {
  if (!recipe.ingredients.length) return '';
  return t('food.budget.perServing', { amount: about(costPerServing(recipe), true) });
}

export interface BudgetMeter {
  spend: number;
  budget?: number;
  /** 0–1, how full the bar is. Capped at 1. */
  share: number;
  over: boolean;
  /** "About $32 of $75 this week (est.)" */
  label: string;
}

/** The calm "about $X of $Y" bar. No budget set → just the estimate. */
export function budgetMeter(spend: number, weekly?: number): BudgetMeter {
  const s = Math.max(0, spend);
  const head = about(s);
  const cap = head.charAt(0).toUpperCase() + head.slice(1);
  if (!weekly || weekly <= 0) {
    return { spend: s, share: 0, over: false, label: t('food.budget.toBuy', { amount: cap }) };
  }
  const over = s > weekly;
  return {
    spend: s,
    budget: weekly,
    share: Math.min(1, s / weekly),
    over,
    label: t('food.budget.ofWeek', { amount: cap, budget: formatEstimate(weekly).replace(/^≈/, '') }),
  };
}
