import {
  costLabel,
  costPerServing,
  DEFAULT_TAKEOUT,
  formatEstimate,
  GROUP_COST,
  ingredientCost,
  itemCost,
  mealSaving,
  BAKERY_TAKEOUT_SHARE,
  moneySaved,
  parseQuantities,
  priceFor,
  recipeCost,
  savingsExplainer,
  UNKNOWN_HOME_COST,
  wasteCost,
} from '../src/domain/cost';
import { BUILTIN_RECIPES as RECIPES } from '../src/data/recipes';
import type { Recipe, RecipeIngredient } from '../src/domain/types';

const ing = (name: string, use: RecipeIngredient['use'] = 'all', amount?: string, optional?: boolean): RecipeIngredient => ({ name, use, amount, optional });
const recipe = (over: Partial<Recipe>): Recipe => ({ id: 'r', title: 'R', minutes: 20, kind: 'recipe', tags: [], ingredients: [], steps: [], ...over });

describe('parseQuantities', () => {
  it('reads weights, volumes, counts and ranges', () => {
    expect(parseQuantities('1½ lb')).toEqual([{ family: 'weight', value: 24 }]);
    expect(parseQuantities('8 oz (half a box)')[0]).toEqual({ family: 'weight', value: 8 });
    expect(parseQuantities('½ cup shredded')).toEqual([{ family: 'volume', value: 24 }]);
    expect(parseQuantities('2 tbsp')).toEqual([{ family: 'volume', value: 6 }]);
    expect(parseQuantities('3–4 slices')).toEqual([{ family: 'count', value: 3.5, noun: 'slices' }]);
    expect(parseQuantities('1 large head (about 4 cups florets)')).toEqual([
      { family: 'count', value: 1, noun: 'head' },
      { family: 'volume', value: 192 },
    ]);
    expect(parseQuantities('a 28-oz can')).toEqual([{ family: 'weight', value: 28 }]);
    expect(parseQuantities('a handful')).toEqual([]);
  });
});

describe('ingredient prices', () => {
  it('finds table entries by normalized name', () => {
    expect(priceFor('Onions')).toBe(priceFor('onion'));
    expect(priceFor('boneless skinless chicken thighs')).toBe(priceFor('chicken thigh'));
    expect(priceFor('baby bella mushrooms')).toBe(priceFor('mushroom'));
    expect(priceFor('peanut butter')).not.toBe(priceFor('butter'));
    expect(priceFor('dragon fruit')).toBeUndefined();
  });

  it('uses the stated amount when it is in a unit we can convert', () => {
    expect(ingredientCost(ing('chicken', 'all', '1½ lb'))).toBeCloseTo(6);
    expect(ingredientCost(ing('pasta', 'half', '8 oz'))).toBeCloseTo(0.9);
    expect(ingredientCost(ing('egg', 'all', '4'))).toBeCloseTo(1.4);
    expect(ingredientCost(ing('bread', 'all', '2 slices'))).toBeCloseTo(0.5);
    expect(ingredientCost(ing('garlic', 'all', '4 cloves'))).toBeCloseTo(0.6);
    expect(ingredientCost(ing('salmon', 'all', '2 fillets (about 12 oz)'))).toBeCloseTo(11 * 0.75);
  });

  it('falls back to a typical amount scaled by use', () => {
    // "2 handfuls" of spinach isn't 2 bags.
    expect(ingredientCost(ing('spinach', 'all', '2 handfuls (about 2 cups)'))).toBeCloseTo(3.5);
    expect(ingredientCost(ing('spinach', 'half'))).toBeCloseTo(1.75);
    expect(ingredientCost(ing('rice', 'some'))).toBeCloseTo(0.6 * 1.5 * 0.35);
  });

  it('falls back to the food group when the table has no entry', () => {
    expect(ingredientCost(ing('papaya'))).toBe(GROUP_COST.fruit);
    expect(ingredientCost(ing('halibut', 'half'))).toBe(GROUP_COST.seafood / 2);
    expect(ingredientCost(ing('mystery thing'))).toBe(GROUP_COST.other);
  });

  it('prices a whole item as a typical pack', () => {
    expect(itemCost('chicken')).toBeCloseTo(6);
    expect(itemCost('Strawberries')).toBe(GROUP_COST.berries);
  });
});

describe('recipe cost', () => {
  const bowl = RECIPES.find((r) => r.id === 'copycat-burrito-bowl')!;

  it('adds required ingredients and pantry extras, per serving', () => {
    const r = recipe({ servings: 2, ingredients: [ing('chicken', 'all', '1 lb'), ing('rice', 'all', '1 cup'), ing('avocado', 'all', undefined, true)] });
    expect(recipeCost(r)).toBeCloseTo(4 + 0.6 + 0.5);
    expect(costPerServing(r)).toBeCloseTo(2.6);
    expect(costLabel(r)).toBe('≈$2.60 a serving');
    // No pantry extras for a no-recipe meal; servings default to 2.
    expect(recipeCost({ ...r, kind: 'assembly' })).toBeCloseTo(4.6);
    expect(costPerServing({ ...r, servings: undefined })).toBeCloseTo(2.6);
  });

  it('gives every built-in recipe a plausible cost', () => {
    for (const r of RECIPES) {
      const c = costPerServing(r);
      expect(c).toBeGreaterThan(0);
      expect(c).toBeLessThan(12);
    }
    expect(costPerServing(bowl)).toBeGreaterThan(1.5);
    expect(costPerServing(bowl)).toBeLessThan(4);
  });
});

describe('formatEstimate', () => {
  it('labels figures as estimates', () => {
    expect(formatEstimate(2.43, true)).toBe('≈$2.40');
    expect(formatEstimate(38.4)).toBe('≈$38');
    expect(formatEstimate(1240)).toBe('≈$1,240');
  });
});

describe('savings vs takeout', () => {
  const plain = recipe({ id: 'plain', servings: 2, ingredients: [ing('chicken', 'all', '1 lb'), ing('rice', 'all', '1 cup')] });
  const sandwich = recipe({ id: 'sandwich', kind: 'assembly', servings: 1, ingredients: [ing('bread', 'all', '2 slices'), ing('turkey', 'all', '3 slices')] });
  const copycat = recipe({ id: 'cc', servings: 4, ingredients: [ing('chicken', 'all', '1½ lb')], copycat: { restaurant: 'Chipotle', dish: 'bowl', savingsPerServing: 8 } });

  it('compares a home serving with the takeout baseline', () => {
    const s = mealSaving(plain);
    expect(s.takeout).toBe(DEFAULT_TAKEOUT);
    expect(s.saved).toBeCloseTo(DEFAULT_TAKEOUT - 2.6);
    expect(mealSaving(plain, 20).saved).toBeCloseTo(17.4);
  });

  it('uses a cheaper takeout meal for no-recipe meals', () => {
    expect(mealSaving(sandwich).takeout).toBeCloseTo(9);
  });

  it('compares desserts and bakes with a bakery treat, not a takeout dinner', () => {
    const cookies = recipe({ id: 'cookies', title: 'Chocolate chip cookies', servings: 24, ingredients: [ing('flour', 'some', '2¼ cups'), ing('chocolate chip', 'all', '2 cups')] });
    const s = mealSaving(cookies);
    expect(s.takeout).toBeCloseTo(DEFAULT_TAKEOUT * BAKERY_TAKEOUT_SHARE);
    expect(s.saved).toBeLessThan(DEFAULT_TAKEOUT * BAKERY_TAKEOUT_SHARE);
    // A savory bake too: focaccia is from the bakery, not a takeout meal.
    expect(mealSaving(recipe({ id: 'f', title: 'Focaccia', servings: 8, ingredients: [ing('flour', 'some', '4 cups')] })).takeout).toBeCloseTo(
      DEFAULT_TAKEOUT * BAKERY_TAKEOUT_SHARE,
    );
  });

  it("stays consistent with a copycat's own savings figure", () => {
    const s = mealSaving(copycat);
    expect(s.saved).toBe(8);
    expect(s.restaurant).toBe('Chipotle');
    expect(s.takeout).toBeCloseTo(s.home + 8);
  });

  it('never counts a negative saving, and handles deleted recipes', () => {
    expect(mealSaving(plain, 1).saved).toBe(0);
    expect(mealSaving(undefined).saved).toBe(DEFAULT_TAKEOUT - UNKNOWN_HOME_COST);
  });

  it('totals this month and all time from the cook log', () => {
    const today = new Date(2026, 11, 13, 12);
    const at = (y: number, m: number, d: number) => new Date(y, m, d, 18).toISOString();
    const recipes = new Map([plain, copycat].map((r) => [r.id, r]));
    const res = moneySaved({
      cooks: [
        { recipeId: 'plain', title: 'Plain', cookedAt: at(2026, 11, 2) },
        { recipeId: 'cc', title: 'Bowl', cookedAt: at(2026, 11, 10) },
        { recipeId: 'plain', title: 'Plain', cookedAt: at(2026, 10, 28) },
        { recipeId: 'gone', title: 'Deleted', cookedAt: at(2025, 11, 5) },
      ],
      findRecipe: (id) => recipes.get(id),
      today,
    });
    expect(res.month.meals).toBe(2);
    expect(res.month.saved).toBeCloseTo(12.4 + 8);
    expect(res.allTime.meals).toBe(4);
    expect(res.allTime.saved).toBeCloseTo(12.4 * 2 + 8 + 11);
  });

  it('is zero with no meals logged', () => {
    expect(moneySaved({ cooks: [], findRecipe: () => undefined })).toEqual({ month: { saved: 0, meals: 0 }, allTime: { saved: 0, meals: 0 } });
  });

  it('explains how it is worked out, with the baseline in use', () => {
    expect(savingsExplainer(20)).toContain('≈$20');
    expect(savingsExplainer()).toMatch(/estimate/);
  });
});

describe('waste cost', () => {
  it('adds up tossed food only, overall and in the last 30 days', () => {
    const today = new Date('2026-12-12T12:00:00Z');
    const w = wasteCost(
      [
        { name: 'chicken', outcome: 'tossed', loggedAt: '2026-12-01T10:00:00Z' },
        { name: 'spinach', outcome: 'tossed', loggedAt: '2026-10-01T10:00:00Z' },
        { name: 'milk', outcome: 'used', loggedAt: '2026-12-02T10:00:00Z' },
      ],
      today,
    );
    expect(w.total).toBeCloseTo(6 + 3.5);
    expect(w.last30).toBeCloseTo(6);
  });
});
