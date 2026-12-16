// The Spending page: what your receipts add up to, how much of it was tossed, what the
// meals you cooked cost, and the prices you've paid by food. Pure functions over the
// prices (domain/prices), the used/tossed log and the cook log; costs from domain/cost,
// which uses your prices where you have them.

import type { Recipe } from './types';
import type { CookEvent, LogEvent } from './insights';
import { monthsAgo } from './insights';
import { costPerServing, wasteCost, yourPrice, type YourPrice } from './cost';
import { matchName } from './normalize';
import { counts, spentByMonth, type Purchase, type SpendTotal } from './prices';

export interface SpendingSummary {
  month: SpendTotal;
  lastMonth: SpendTotal;
  /** What tossed food cost this month (the same figure as the Food report). */
  wastedMonth: number;
  /** Tossed this month as a share of what you spent this month, 0–100; undefined with nothing spent. */
  wasteShare?: number;
}

export function spendingSummary(purchases: Purchase[], log: LogEvent[], today: Date = new Date()): SpendingSummary {
  const { month, lastMonth } = spentByMonth(purchases, today);
  const wastedMonth = wasteCost(log, today).month;
  // Food tossed this month may have been bought last month, so it can pass 100%: say 100.
  const wasteShare = month.spent > 0 ? Math.min(100, Math.round((wastedMonth / month.spent) * 100)) : undefined;
  return { month, lastMonth, wastedMonth, wasteShare };
}

export interface MealCost {
  recipeId: string;
  title: string;
  /** Times made this month. */
  times: number;
  perServing: number;
  servings: number;
  /** The whole recipe, at its servings. */
  batch: number;
}

/** The meals you logged with "I made this" this month, most made first, with what each costs now. */
export function mealsCooked(cooks: CookEvent[], findRecipe: (id: string) => Recipe | undefined, today: Date = new Date()): MealCost[] {
  const byRecipe = new Map<string, { times: number; last: string; title: string }>();
  for (const c of cooks) {
    if (monthsAgo(c.cookedAt, today) !== 0) continue;
    const m = byRecipe.get(c.recipeId) ?? { times: 0, last: '', title: c.title };
    m.times += 1;
    if (c.cookedAt > m.last) m.last = c.cookedAt;
    byRecipe.set(c.recipeId, m);
  }
  const out: (MealCost & { last: string })[] = [];
  for (const [recipeId, m] of byRecipe) {
    const r = findRecipe(recipeId);
    if (!r || !r.ingredients.length) continue;
    const servings = r.servings && r.servings > 0 ? r.servings : 2;
    const perServing = costPerServing(r);
    out.push({ recipeId, title: r.title, times: m.times, perServing, servings, batch: perServing * servings, last: m.last });
  }
  return out
    .sort((a, b) => b.times - a.times || b.last.localeCompare(a.last))
    .map(({ last: _l, ...meal }) => meal);
}

export interface FoodPrices {
  /** The food (matchName), the same for "chicken breasts" and "boneless chicken breast". */
  key: string;
  /** As it was last bought. */
  name: string;
  /** Newest first. */
  purchases: Purchase[];
  /** Your price for it over typical, when there's a recent one the estimates can use. */
  yours?: YourPrice;
}

/** Everything you've paid, by food: the most recently bought first. Prices in other currencies are left out. */
export function pricesByFood(purchases: Purchase[], today: Date = new Date()): FoodPrices[] {
  const map = new Map<string, Purchase[]>();
  for (const p of purchases) {
    if (!counts(p)) continue;
    const k = matchName(p.name) || p.name.toLowerCase();
    map.set(k, [...(map.get(k) ?? []), p]);
  }
  return [...map]
    .map(([key, list]) => {
      const sorted = [...list].sort((a, b) => b.boughtAt.localeCompare(a.boughtAt));
      return { key, name: sorted[0].name, purchases: sorted, yours: yourPrice(key, {}, today) };
    })
    .sort((a, b) => b.purchases[0].boughtAt.localeCompare(a.purchases[0].boughtAt) || a.name.localeCompare(b.name));
}

/** "$3.49 a lb" for food sold by weight, so prices of different amounts read alike. */
export function perPound(p: Pick<Purchase, 'paid' | 'weightLb'>): number | undefined {
  return p.weightLb ? p.paid / p.weightLb : undefined;
}
