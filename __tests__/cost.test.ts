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
  amountCost,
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

  it('multiplies a count by the size of one pack', () => {
    expect(parseQuantities('4 (8-oz) packages, softened')).toEqual([
      { family: 'weight', value: 32 },
      { family: 'count', value: 4 },
    ]);
    expect(parseQuantities('2 (15 oz) cans')[0]).toEqual({ family: 'weight', value: 30 });
    expect(parseQuantities('4 chops (about 8 oz each, 1 inch thick)').slice(0, 2)).toEqual([
      { family: 'weight', value: 32 },
      { family: 'count', value: 4, noun: 'chops' },
    ]);
    expect(parseQuantities('4 (about 6 oz each, 1½ lb total)')[0]).toEqual({ family: 'weight', value: 24 });
  });

  it('leaves a total weight alone', () => {
    // "About" or a word before the brackets means the weight is for all of them.
    expect(parseQuantities('8 (about 3 lb), skin on')).toEqual([
      { family: 'count', value: 8 },
      { family: 'weight', value: 48 },
    ]);
    expect(parseQuantities('2 fillets (about 12 oz)')[1]).toEqual({ family: 'weight', value: 12 });
    // Cups are a measure, not a pack: "2 cups (12 oz)" of chocolate chips is 12 oz in all.
    expect(parseQuantities('2 cups (12 oz)')).toEqual([
      { family: 'volume', value: 96 },
      { family: 'weight', value: 12 },
    ]);
  });

  it('marks the parts of a sum', () => {
    expect(parseQuantities('1 cup + 6 tbsp')).toEqual([
      { family: 'volume', value: 48 },
      { family: 'volume', value: 18, plus: true },
    ]);
    expect(parseQuantities('½ cup (1 stick) plus 1 tbsp, softened')[2]).toEqual({ family: 'volume', value: 3, plus: true });
    // An extra in brackets isn't part of the amount.
    expect(parseQuantities('¼ cup (plus 1 tbsp for dusting)')[1].plus).toBeUndefined();
    // Nor is a breakdown of a total.
    expect(parseQuantities('1⅔ cups: ⅔ cup for the filling, 1 cup for the topping')[1].plus).toBeUndefined();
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
    // A dozen store-brand eggs is about $3.
    expect(ingredientCost(ing('egg', 'all', '4'))).toBeCloseTo(1);
    expect(ingredientCost(ing('bread', 'all', '2 slices'))).toBeCloseTo(0.5);
    expect(ingredientCost(ing('garlic', 'all', '4 cloves'))).toBeCloseTo(0.6);
    expect(ingredientCost(ing('salmon', 'all', '2 fillets (about 12 oz)'))).toBeCloseTo(11 * 0.75);
  });

  it('adds up "plus" amounts and packs', () => {
    expect(ingredientCost(ing('all-purpose flour', 'some', '1 cup + 6 tbsp'))).toBeCloseTo(1.375 * 0.18);
    expect(ingredientCost(ing('sugar', 'some', '2 tbsp (crust) + 1¼ cups (filling)'))).toBeCloseTo(1.375 * 0.35);
    expect(ingredientCost(ing('powdered sugar', 'some', '¼ cup (plus 1 tbsp for dusting)'))).toBeCloseTo(0.25 * 0.35);
    expect(ingredientCost(ing('sour cream', 'half', '1⅔ cups: ⅔ cup for the filling, 1 cup for the topping'))).toBeCloseTo((80 / 3) * 0.08);
    expect(ingredientCost(ing('cream cheese', 'all', '4 (8-oz) packages, at room temperature'))).toBeCloseTo(32 * 0.35);
    // A count-priced can still counts cans.
    expect(ingredientCost(ing('sweetened condensed milk', 'all', '2 cans (14 oz each)'))).toBeCloseTo(5);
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

describe('baking prices', () => {
  // Store-brand shelf prices, late 2026: see the table in cost.ts.
  it('prices flour, sugar, butter, chocolate, cocoa, vanilla and cream by the amount', () => {
    expect(ingredientCost(ing('all-purpose flour', 'some', '2¼ cups'))).toBeCloseTo(2.25 * 0.18);
    expect(ingredientCost(ing('granulated sugar', 'some', '¾ cup'))).toBeCloseTo(0.75 * 0.35);
    expect(ingredientCost(ing('light brown sugar', 'some', '1 cup packed'))).toBeCloseTo(0.55);
    expect(ingredientCost(ing('unsalted butter', 'some', '1 cup (2 sticks), softened'))).toBeCloseTo(16 * 0.12);
    expect(ingredientCost(ing('semisweet chocolate chips', 'some', '2 cups (12 oz)'))).toBeCloseTo(4);
    expect(ingredientCost(ing('unsweetened cocoa powder', 'some', '½ cup'))).toBeCloseTo(8 * 0.15);
    expect(ingredientCost(ing('vanilla extract', 'some', '2 tsp'))).toBeCloseTo(0.9);
    expect(ingredientCost(ing('heavy cream', 'some', '1 cup, cold'))).toBeCloseTo(1.4);
    expect(ingredientCost(ing('active dry yeast', 'some', '1 packet'))).toBeCloseTo(0.6);
  });

  it('a whole bag or can costs about what the shelf says', () => {
    expect(ingredientCost(ing('flour', 'all', '18 cups'))).toBeGreaterThan(2.5); // 5 lb bag
    expect(ingredientCost(ing('flour', 'all', '18 cups'))).toBeLessThan(4);
    expect(ingredientCost(ing('sugar', 'all', '9 cups'))).toBeCloseTo(3.15, 1); // 4 lb bag
    expect(ingredientCost(ing('butter', 'all', '32 tbsp'))).toBeCloseTo(3.84); // 1 lb
    expect(ingredientCost(ing('vanilla extract', 'all', '4 tbsp'))).toBeCloseTo(5.4); // 2 oz bottle
  });

  it('does not price other foods as their last word', () => {
    expect(priceFor('vanilla ice cream')).toBe(priceFor('ice cream'));
    expect(priceFor('vanilla ice cream')).not.toBe(priceFor('heavy cream'));
    expect(priceFor('whipped cream')!.price).toBeLessThan(priceFor('heavy cream')!.price);
    expect(priceFor('almond butter')!.price).toBeGreaterThan(priceFor('butter')!.price);
    expect(priceFor('almond flour')!.price).toBeGreaterThan(10 * priceFor('flour')!.price);
    expect(priceFor('nutritional yeast')).not.toBe(priceFor('yeast'));
    expect(priceFor('canned salmon')).not.toBe(priceFor('salmon'));
  });

  it('a pinch of salt or a cup of water costs next to nothing', () => {
    // Recipes for bakes list salt; it used to fall to "other" and cost $0.70 a recipe.
    expect(ingredientCost(ing('kosher salt', 'some', '1 tsp'))).toBeLessThan(0.05);
    expect(ingredientCost(ing('salt', 'some'))).toBeLessThan(0.05);
    expect(ingredientCost(ing('water', 'some', '1½ cups, ice-cold'))).toBe(0);
  });

  it('gives built-in bakes and desserts a believable cost', () => {
    const per = (id: string) => costPerServing(RECIPES.find((r) => r.id === id)!);
    // A homemade chocolate chip cookie: about a quarter.
    expect(per('bake-chocolate-chip-cookies')).toBeGreaterThanOrEqual(0.2);
    expect(per('bake-chocolate-chip-cookies')).toBeLessThanOrEqual(0.4);
    // Four packs of cream cheese make cheesecake the dearest bake by the slice.
    expect(per('copycat-original-cheesecake')).toBeGreaterThanOrEqual(1.2);
    expect(per('copycat-original-cheesecake')).toBeLessThanOrEqual(2.5);
    expect(per('copycat-original-cheesecake')).toBeGreaterThan(per('bake-cocoa-brownies'));
    // Chocolate chips are the dear part of a cookie.
    const cookies = RECIPES.find((r) => r.id === 'bake-chocolate-chip-cookies')!;
    const chips = cookies.ingredients.find((i) => /chocolate chip/.test(i.name))!;
    expect(ingredientCost(chips)).toBeGreaterThan(recipeCost(cookies) / 3);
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
  it('adds up tossed food only, overall, this month and last month', () => {
    const today = new Date('2026-12-12T12:00:00Z');
    const w = wasteCost(
      [
        { name: 'chicken', outcome: 'tossed', loggedAt: '2026-12-01T10:00:00Z' },
        { name: 'chicken', outcome: 'tossed', loggedAt: '2026-11-15T10:00:00Z', count: 1, qtyLevel: 'half' },
        { name: 'spinach', outcome: 'tossed', loggedAt: '2026-10-01T10:00:00Z' },
        { name: 'milk', outcome: 'used', loggedAt: '2026-12-02T10:00:00Z' },
      ],
      today,
    );
    expect(w.total).toBeCloseTo(6 + 3 + 3.5);
    expect(w.month).toBeCloseTo(6);
    expect(w.lastMonth).toBeCloseTo(3);
  });
});

describe('amount cost', () => {
  it('prices what was left: packs, or pieces for counted foods', () => {
    expect(amountCost('chicken')).toBeCloseTo(6); // one typical pack, as before
    expect(amountCost('chicken', 1, 'half')).toBeCloseTo(3);
    expect(amountCost('chicken', 1, 'little')).toBeCloseTo(1.5);
    expect(amountCost('chicken', 2)).toBeCloseTo(12);
    expect(amountCost('egg', 12)).toBeCloseTo(3); // a dozen eggs, by the egg
    expect(amountCost('egg', 2)).toBeCloseTo(1); // never less than one pack
    expect(amountCost('onion', 3)).toBeCloseTo(3);
  });
});
