// Simple meals (src/domain/simpleMeals.ts): the honest ingredient count (only salt, pepper,
// plain oil and water are free) and the screen's view: what you can make, one thing away,
// the rest, what to buy, and the counts on the chips. Random kitchens (seeded) check that the
// view always adds up and never shows an allergen.

import { expect, test } from '@playwright/test';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../../src/data/recipes';
import { STORE_MEALS } from '../../src/data/storeMeals';
import { freeFood, simpleBucket, simpleCount, simpleMealsView, SIMPLE_COUNTS, SIMPLE_KINDS } from '../../src/domain/simpleMeals';
import { violatesAllergies } from '../../src/domain/taste';
import type { InventoryItem, Recipe } from '../../src/domain/types';
import { BANK_SEED } from '../fixtures/bank';
import { pick, random } from './seeded';

const RECIPES: Recipe[] = [
  ...BUILTIN_RECIPES,
  ...STORE_MEALS,
  ...BANK_SEED.filter((b) => b.status === 'published' && Array.isArray(b.recipe.ingredients)).map((b) => b.recipe as unknown as Recipe),
];

const FOODS = [
  'bread', 'cheese', 'eggs', 'tortilla', 'banana', 'peanut butter', 'pasta', 'tomato', 'garlic', 'parmesan', 'lettuce', 'yogurt',
  'berries', 'mozzarella', 'turkey', 'spinach', 'rice', 'chicken', 'butter', 'milk', 'oats', 'lemon', 'avocado', 'hummus',
];
const ALLERGIES = [[], ['dairy'], ['gluten'], ['eggs'], ['peanuts', 'tree nuts'], ['dairy', 'gluten', 'eggs']];

const item = (name: string, i: number): InventoryItem => ({
  id: i + 1,
  name,
  category: 'other' as InventoryItem['category'],
  location: 'fridge',
  count: 1,
  qtyLevel: 'full',
  purchasedAt: '2027-03-10',
  expiresAt: '2027-03-20',
  expiryEstimated: true,
});

test.describe('the honest count', () => {
  const FREE: [string, string | undefined][] = [
    ['salt', 'salt'],
    ['kosher salt', 'salt'],
    ['flaky sea salt', 'salt'],
    ['salt and pepper', 'salt'],
    ['garlic salt', undefined],
    ['black pepper', 'pepper'],
    ['freshly ground black pepper', 'pepper'],
    ['bell pepper', undefined],
    ['red pepper flakes', undefined],
    ['extra virgin olive oil', 'oil'],
    ['vegetable oil', 'oil'],
    ['cooking spray', 'oil'],
    ['sesame oil', undefined],
    ['butter', undefined],
    ['ice', 'water'],
    ['reserved pasta water', 'water'],
    ['coconut water', undefined],
    ['sal', 'salt'],
    ['aceite de oliva', 'oil'],
  ];
  for (const [name, want] of FREE) {
    test(`"${name}" is ${want ? `free (${want})` : 'counted'}`, () => {
      expect(freeFood(name)).toBe(want);
    });
  }

  test('optional garnishes and free foods are left out of the count', () => {
    const r = {
      ...BUILTIN_RECIPES[0],
      ingredients: [
        { name: 'bread', use: 'some' },
        { name: 'cheese', use: 'some' },
        { name: 'salt', use: 'some' },
        { name: 'olive oil', use: 'some' },
        { name: 'chives', use: 'some', optional: true },
      ],
    } as Recipe;
    expect(simpleCount(r)).toBe(2);
    expect(simpleBucket(r)).toBe(2);
  });
});

test.describe('the view (seeded random kitchens)', () => {
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    test(`kitchen #${seed}: the sections and counts add up, and nothing breaks an allergy`, () => {
      const rnd = random(seed);
      const foods = [...new Set(Array.from({ length: 2 + Math.floor(rnd() * 12) }, () => pick(rnd, FOODS)))];
      const allergies = pick(rnd, ALLERGIES);
      const inventory = foods.map(item);
      const base = { recipes: RECIPES, inventory, staples: DEFAULT_STAPLES, allergies, expiryWarnDays: 2, today: new Date('2027-03-10T12:00:00') };
      const all = simpleMealsView(base);
      const entries = [...all.canMake, ...all.oneAway, ...all.more];

      expect(entries.length).toBe(all.total);
      expect(new Set(entries.map((e) => e.recipe.id)).size, 'each dish once').toBe(entries.length);
      expect(SIMPLE_COUNTS.reduce((n, c) => n + all.counts[c], 0)).toBe(all.total);
      expect(SIMPLE_KINDS.reduce((n, k) => n + all.kinds[k], 0)).toBe(all.total);
      for (const e of entries) {
        expect(e.count, e.recipe.title).toBeGreaterThanOrEqual(1);
        expect(e.count, e.recipe.title).toBeLessThanOrEqual(4);
        expect(violatesAllergies(e.recipe, allergies), `${e.recipe.title} with ${allergies}`).toBe(false);
        expect(e.missing).toEqual(e.ingredients.filter((i) => !i.have).map((i) => i.name));
      }
      for (const e of all.canMake) expect(e.missing).toEqual([]);
      for (const e of all.oneAway) {
        expect(e.missing.length).toBe(1);
        expect(e.count).toBeGreaterThan(1);
      }
      for (const e of all.more) expect(e.missing.length > 1 || e.count === 1).toBe(true);
      const oneAway = new Set(all.oneAway.map((e) => e.recipe.id));
      expect(all.unlocks.length).toBeLessThanOrEqual(3);
      for (const u of all.unlocks) {
        expect(u.recipes.length).toBeGreaterThanOrEqual(2);
        for (const r of u.recipes) expect(oneAway.has(r.id)).toBe(true);
      }

      // Each filter shows exactly its share of the whole.
      for (const count of SIMPLE_COUNTS) {
        const v = simpleMealsView({ ...base, count });
        expect(v.total).toBe(all.counts[count]);
        for (const e of [...v.canMake, ...v.oneAway, ...v.more]) expect(simpleBucket(e.recipe)).toBe(count);
      }
      for (const kind of SIMPLE_KINDS) {
        expect(simpleMealsView({ ...base, kind }).total).toBe(all.kinds[kind]);
      }
    });
  }
});
