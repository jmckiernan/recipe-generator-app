import { BUILTIN_RECIPES } from '../src/data/recipes';
import { describeTypes, matchesTypes, RECIPE_TYPES } from '../src/domain/recipeTypes';
import type { Recipe } from '../src/domain/types';

const byTitle = (re: RegExp) => BUILTIN_RECIPES.find((r) => re.test(r.title)) as Recipe;
const ids = (r: Recipe) => RECIPE_TYPES.filter((t) => t.test(r)).map((t) => t.id);

describe('recipe types', () => {
  test('built-in recipes get sensible types', () => {
    expect(ids(byTitle(/broccoli cheddar soup/i))).toEqual(expect.arrayContaining(['dinner', 'soup', 'vegetarian']));
    expect(ids(byTitle(/stir-fry/i))).toEqual(expect.arrayContaining(['dinner', 'high-protein', 'bowl']));
    expect(ids(byTitle(/stir-fry/i))).not.toContain('vegetarian');
    expect(ids(byTitle(/fried egg on toast/i))).toContain('breakfast');
    expect(ids(byTitle(/fried egg on toast/i))).not.toContain('dinner');
    expect(ids(byTitle(/garlic butter shrimp/i))).toEqual(expect.arrayContaining(['seafood', 'high-protein']));
  });

  test('every type matches at least one built-in recipe', () => {
    // No-cook, no-bake and microwave come from recipe-bank tags and titles (tested below).
    for (const t of RECIPE_TYPES.filter((x) => x.group !== 'method')) expect(BUILTIN_RECIPES.some((r) => t.test(r))).toBe(true);
  });

  test('no-cook, no-bake and microwave: tags first, then the title, never the steps', () => {
    const r = (title: string, tags: string[] = [], steps = ['Mix.']): Recipe => ({
      id: title,
      title,
      minutes: 10,
      kind: 'recipe',
      tags,
      ingredients: [{ name: 'oats', use: 'all' }],
      steps,
      source: 'bank',
    });
    const has = (x: Recipe) => ids(x).filter((id) => ['no-cook', 'no-bake', 'microwave'].includes(id));
    expect(has(r('Overnight oats', ['no-cook']))).toEqual(['no-cook']);
    expect(has(r('Cheesecake bars', ['no-bake']))).toEqual(['no-bake']);
    expect(has(r('Egg bites', ['microwave']))).toEqual(['microwave']);
    expect(has(r('No-Cook Gazpacho'))).toEqual(['no-cook']);
    expect(has(r('Easy no-bake chocolate oat bars'))).toEqual(['no-bake']);
    expect(has(r('Peanut butter no-bake cookies'))).toEqual(['no-bake']);
    expect(has(r('Microwave Mac and Cheese'))).toEqual(['microwave']);
    expect(has(r('5-Minute Microwave Egg Scramble'))).toEqual(['microwave']);
    expect(has(r('Mug Brownie'))).toEqual(['microwave']);
    expect(has(r('Chocolate chip mug cookie'))).toEqual(['microwave']);
    expect(has(r('Scrambled eggs in the microwave'))).toEqual(['microwave']);
    // Ordinary recipes that use the microwave for a side job aren't microwave meals.
    expect(has(r('Chicken burrito bowls', [], ['Cook the chicken.', 'Microwave to reheat leftovers.']))).toEqual([]);
    expect(has(r('Taquitos', [], ['Wrap the tortillas in a damp towel and microwave 30 seconds.']))).toEqual([]);
    expect(has(r('20-minute rajma with microwave rice'))).toEqual([]);
    // A salad with no heat words isn't called no-cook on a guess.
    expect(has(r('Greek salad', [], ['Chop the cucumber and tomato.', 'Toss with feta and dressing.']))).toEqual([]);
    expect(has(r('Bake sale brownies'))).toEqual([]);
  });

  test('cooking methods are "any of"', () => {
    const r = (title: string, tags: string[]): Recipe => ({
      id: title, title, minutes: 10, kind: 'recipe', tags, ingredients: [{ name: 'oats', use: 'all' }], steps: ['Mix.'], source: 'bank',
    });
    expect(matchesTypes(r('Mug cake', []), ['no-cook', 'microwave'])).toBe(true);
    expect(matchesTypes(r('Mug cake', []), ['no-bake'])).toBe(false);
    expect(matchesTypes(r('No-cook oats', ['breakfast']), ['breakfast', 'no-cook'])).toBe(true);
    expect(describeTypes(['breakfast', 'no-cook', 'microwave'])).toBe('a breakfast recipe; no-cook or microwave');
  });

  test('dish forms are "any of", diets are "all of"', () => {
    const soup = byTitle(/broccoli cheddar soup/i);
    const stirFry = byTitle(/stir-fry/i);
    expect(matchesTypes(soup, ['soup', 'salad'])).toBe(true);
    expect(matchesTypes(stirFry, ['high-protein', 'vegetarian'])).toBe(false);
    expect(matchesTypes(soup, ['vegetarian', 'comfort'])).toBe(true);
    expect(matchesTypes(soup, [])).toBe(true);
    expect(matchesTypes(soup, ['breakfast'])).toBe(false);
  });

  test('the AI gets the picks in words', () => {
    expect(describeTypes(['dinner', 'soup', 'salad', 'high-protein'])).toBe('a dinner recipe; a soup & stew or salad; high protein');
    expect(describeTypes([])).toBeUndefined();
  });

  test('Tonight only suggests the picked kind', () => {
    const { suggest } = require('../src/domain/matcher');
    const { DEFAULT_PROFILE } = require('../src/db/repo');
    const inv = ['egg', 'bread', 'cheese', 'tomato', 'onion', 'rice', 'chicken breast', 'pasta', 'broccoli', 'milk'].map((name, id) => ({
      id, name, category: 'other', location: 'fridge', count: 1, qtyLevel: 'full', purchasedAt: '2026-12-01', expiresAt: '2027-02-01', expiryEstimated: true,
    }));
    const today = new Date('2026-12-12T12:00:00');
    const out = suggest(BUILTIN_RECIPES, inv, DEFAULT_PROFILE, [], { canBuy: 3, types: ['high-protein'] }, today);
    expect(out.length).toBeGreaterThan(0);
    for (const s of out) expect(matchesTypes(s.recipe, ['high-protein'])).toBe(true);
    const all = suggest(BUILTIN_RECIPES, inv, DEFAULT_PROFILE, [], { canBuy: 3 }, today);
    expect(all.length).toBeGreaterThan(out.length);
  });
});

describe('meat and fish from cuisines around the world', () => {
  // An untagged recipe is vegetarian unless an ingredient names meat or fish, so these
  // have to be known: a curry goat or a saltfish breakfast is never vegetarian.
  const dish = (...names: string[]): Recipe => ({
    id: names.join('-'),
    title: 'Dish',
    minutes: 30,
    kind: 'recipe',
    tags: [],
    ingredients: names.map((name) => ({ name, use: 'some' as const })),
    steps: [],
  });
  const vegetarian = (r: Recipe) => ids(r).includes('vegetarian');
  const seafood = (r: Recipe) => ids(r).includes('seafood');

  test('meats', () => {
    for (const meat of ['goat meat', 'mutton', 'beef oxtail', 'rabbit', 'chicken liver', 'merguez', 'linguica', 'boerewors', 'sucuk', 'weisswurst', 'montreal smoked meat']) {
      expect([meat, vegetarian(dish(meat, 'onion'))]).toEqual([meat, false]);
    }
  });

  test('fish and shrimp pastes', () => {
    for (const fish of ['saltfish', 'stockfish', 'bacalao', 'kingfish', 'conch', 'belacan', 'prahok', 'bagoong']) {
      expect([fish, vegetarian(dish(fish, 'onion')), seafood(dish(fish))]).toEqual([fish, false, true]);
    }
  });

  test('foods that only sound like them', () => {
    for (const food of ['goat cheese', "goat's milk", 'quail egg', 'gooseberry', 'conchiglie', 'kidney bean']) {
      expect([food, vegetarian(dish(food, 'onion'))]).toEqual([food, true]);
    }
  });
});

describe('week plan kinds', () => {
  test('prefers the picked kind, then fills the rest with other dinners', () => {
    const { planWeek } = require('../src/domain/weekPlan');
    const { DEFAULT_PROFILE } = require('../src/db/repo');
    const inv = ['egg', 'bread', 'cheese', 'tomato', 'onion', 'rice', 'chicken breast', 'pasta', 'broccoli', 'milk', 'garlic', 'butter'].map((name, id) => ({
      id, name, category: 'other', location: 'fridge', count: 3, qtyLevel: 'full', purchasedAt: '2026-12-01', expiresAt: '2027-02-01', expiryEstimated: true,
    }));
    const plan = planWeek(BUILTIN_RECIPES, inv, DEFAULT_PROFILE, [], { days: 7, canBuy: 2, types: ['pasta'] }, new Date('2026-12-12T12:00:00'));
    const pasta = plan.days.filter((d: { offType?: boolean; recipeId?: string }) => d.recipeId && !d.offType);
    const other = plan.days.filter((d: { offType?: boolean }) => d.offType);
    expect(pasta.length).toBeGreaterThan(0);
    expect(other.length).toBeGreaterThan(0);
    // Pasta nights come first.
    expect(plan.days[0].offType).toBeFalsy();
    expect(plan.days.every((d: { recipeId?: string }) => d.recipeId)).toBe(true);
  });
});
