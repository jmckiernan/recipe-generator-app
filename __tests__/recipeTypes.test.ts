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
    for (const t of RECIPE_TYPES) expect(BUILTIN_RECIPES.some((r) => t.test(r))).toBe(true);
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
