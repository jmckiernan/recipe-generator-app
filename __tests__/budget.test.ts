import {
  about,
  budgetMeter,
  budgetModeOn,
  budgetOf,
  budgetPenalty,
  cheapestFirst,
  MAX_BUDGET_PENALTY,
  missingSpend,
  perServingLabel,
  recipesCheapestFirst,
  shoppingSpend,
  spendPerServing,
} from '../src/domain/budget';
import { costPerServing, ingredientCost, itemCost } from '../src/domain/cost';
import { suggest } from '../src/domain/matcher';
import { DEFAULT_PROFILE } from '../src/db/repo';
import type { InventoryItem, Profile, Recipe, RecipeIngredient } from '../src/domain/types';

const ing = (name: string, amount?: string, optional?: boolean): RecipeIngredient => ({ name, use: 'all', amount, optional });
const recipe = (over: Partial<Recipe>): Recipe => ({ id: 'r', title: 'R', minutes: 20, kind: 'recipe', tags: [], ingredients: [], steps: [], servings: 2, ...over });

const steak = recipe({ id: 'steak', title: 'Steak and potatoes', ingredients: [ing('steak', '1 lb'), ing('potato', '1 lb')] });
const beans = recipe({ id: 'beans', title: 'Rice and beans', ingredients: [ing('rice', '1 cup'), ing('black bean', '1 can')] });

describe('settings', () => {
  it('is off by default, with no budget', () => {
    expect(budgetOf(DEFAULT_PROFILE)).toEqual({ on: false });
    expect(budgetModeOn(DEFAULT_PROFILE)).toBe(false);
    expect(budgetOf(undefined).on).toBe(false);
  });

  it('reads what was saved and ignores a bad budget', () => {
    expect(budgetOf({ budget: { on: true, weekly: 75 } })).toEqual({ on: true, weekly: 75 });
    expect(budgetOf({ budget: { on: true, weekly: 0 } })).toEqual({ on: true, weekly: undefined });
    expect(budgetOf({ budget: { on: false, weekly: -5 } }).weekly).toBeUndefined();
  });
});

describe('what a recipe costs you', () => {
  it('only the missing ingredients cost money', () => {
    expect(missingSpend(steak, [])).toBe(0);
    expect(missingSpend(steak, ['potato'])).toBeCloseTo(ingredientCost(ing('potato', '1 lb')));
    expect(missingSpend(steak, ['steak', 'potato'])).toBeCloseTo(12 + 1.2);
    expect(spendPerServing(steak, ['steak', 'potato'])).toBeCloseTo((12 + 1.2) / 2);
  });

  it('matches names loosely and skips optional ingredients', () => {
    const r = recipe({ ingredients: [ing('Onions', '2'), ing('cilantro', '1 bunch', true)] });
    expect(missingSpend(r, ['onion'])).toBeCloseTo(2);
    expect(missingSpend(r, ['cilantro'])).toBe(0);
  });

  it('penalty grows with spend and is capped', () => {
    expect(budgetPenalty(steak, [])).toBe(0);
    expect(budgetPenalty(steak, ['potato'])).toBeLessThan(budgetPenalty(steak, ['steak']));
    const lobster = recipe({ servings: 1, ingredients: [ing('steak', '5 lb')] });
    expect(budgetPenalty(lobster, ['steak'])).toBe(MAX_BUDGET_PENALTY);
  });
});

describe('baking on a budget', () => {
  const cookies = recipe({
    id: 'cookies',
    servings: 24,
    ingredients: [ing('flour', '2¼ cups'), ing('sugar', '¾ cup'), ing('butter', '1 cup'), ing('egg', '2'), ing('vanilla extract', '1 tsp'), ing('chocolate chips', '2 cups (12 oz)')],
  });

  it('buying chocolate chips costs more than buying flour and sugar', () => {
    expect(missingSpend(cookies, ['chocolate chip'])).toBeCloseTo(4);
    expect(missingSpend(cookies, ['flour', 'sugar'])).toBeLessThan(1);
    expect(budgetPenalty(cookies, ['chocolate chip'])).toBeGreaterThan(budgetPenalty(cookies, ['flour', 'sugar']));
  });

  it('a batch of cookies is cheap by the cookie', () => {
    expect(costPerServing(cookies)).toBeLessThanOrEqual(0.4);
    expect(spendPerServing(cookies, ['butter', 'chocolate chip'])).toBeLessThan(0.3);
  });
});

describe('Cheap eats', () => {
  it('sorts by spend per serving, then full cost per serving', () => {
    const list = [
      { recipe: steak, missing: ['steak'] },
      { recipe: beans, missing: ['rice'] },
      { recipe: steak, missing: [] as string[] },
    ];
    const sorted = cheapestFirst(list);
    expect(sorted[0]).toBe(list[2]); // you have everything: free
    expect(sorted[1]).toBe(list[1]);
    expect(sorted[2]).toBe(list[0]);
  });

  it('with nothing in the fridge, sorts by cost per serving low → high', () => {
    expect(costPerServing(beans)).toBeLessThan(costPerServing(steak));
    expect(recipesCheapestFirst([steak, beans]).map((r) => r.id)).toEqual(['beans', 'steak']);
  });

  it('keeps the original order for ties', () => {
    const a = recipe({ id: 'a', ingredients: [ing('egg', '2')] });
    const b = recipe({ id: 'b', ingredients: [ing('egg', '2')] });
    expect(recipesCheapestFirst([b, a]).map((r) => r.id)).toEqual(['b', 'a']);
  });
});

describe('ranking in budget mode', () => {
  const today = new Date('2026-12-13T12:00:00');
  const item = (name: string): InventoryItem =>
    ({ id: 1, name, category: 'veg', location: 'fridge', count: 1, qtyLevel: 'full', purchasedAt: '2026-12-10', expiresAt: '2026-12-30', expiryEstimated: true }) as InventoryItem;
  // Both need one thing; the steak dinner's missing item costs far more.
  const inv = [item('potato'), item('rice')];
  const base: Profile = { ...DEFAULT_PROFILE, staples: [] };

  it('puts the cheaper dinner first only when budget mode is on', () => {
    const fancy = recipe({ id: 'fancy', title: 'Fancy', minutes: 10, ingredients: [ing('potato', '1 lb'), ing('steak', '2 lb')] });
    const cheap = recipe({ id: 'cheap', title: 'Cheap', minutes: 40, ingredients: [ing('rice', '1 cup'), ing('black bean', '1 can')] });
    const off = suggest([cheap, fancy], inv, base, [], { canBuy: 1 }, today).map((s) => s.recipe.id);
    expect(off[0]).toBe('fancy'); // quicker wins normally
    const on = suggest([cheap, fancy], inv, { ...base, budget: { on: true } }, [], { canBuy: 1 }, today).map((s) => s.recipe.id);
    expect(on[0]).toBe('cheap');
  });
});

describe('labels and the budget bar', () => {
  it('says "about", built on formatEstimate', () => {
    expect(about(2.4, true)).toBe('about $2.40');
    expect(about(1240)).toBe('about $1,240');
    expect(perServingLabel(beans)).toBe(`about $${costPerServing(beans).toFixed(2)}/serving`);
    expect(perServingLabel(recipe({}))).toBe('');
  });

  it('adds a typical pack of each thing to buy, once each', () => {
    expect(shoppingSpend(['milk', 'Milk', 'eggs'])).toBeCloseTo(itemCost('milk') + itemCost('egg'));
    expect(shoppingSpend([])).toBe(0);
  });

  it('shows "about $X of $Y", capped and calm when over', () => {
    expect(budgetMeter(32.4, 75)).toEqual({
      spend: 32.4,
      spent: 0,
      budget: 75,
      share: 32.4 / 75,
      spentShare: 0,
      over: false,
      label: 'About $32 of $75 this week (est.)',
    });
    const over = budgetMeter(90, 75);
    expect(over.share).toBe(1);
    expect(over.over).toBe(true);
    expect(over.label).toBe('About $90 of $75 this week (est.)');
  });

  it('with no budget, just the estimate', () => {
    expect(budgetMeter(18)).toEqual({ spend: 18, spent: 0, share: 0, spentShare: 0, over: false, label: 'About $18 to buy (est.)' });
  });

  it('starts from what your receipts say you spent this week', () => {
    const m = budgetMeter(18.2, 75, 62);
    expect(m.label).toBe('Spent $62 of $75 this week · about $18 more on the list');
    expect(m.spentShare).toBeCloseTo(62 / 75);
    expect(m.share).toBe(1);
    expect(budgetMeter(8, 75, 40).share).toBeCloseTo(48 / 75);
    expect(m.over).toBe(true);
    expect(budgetMeter(0, 75, 41.5).label).toBe('Spent $41.50 of $75 this week');
    expect(budgetMeter(0, 75, 41.5).over).toBe(false);
    expect(budgetMeter(10, 75, 80).share).toBe(1);
  });

  it('with receipts and no budget, just what was spent and what is left', () => {
    expect(budgetMeter(12, undefined, 30)).toEqual({ spend: 12, spent: 30, share: 0, spentShare: 0, over: false, label: 'Spent $30 this week · about $12 more on the list' });
    expect(budgetMeter(0, undefined, 30).label).toBe('Spent $30 this week');
  });
});
