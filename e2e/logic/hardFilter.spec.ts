// Allergies are a hard filter everywhere food is picked: Tonight's suggestions, the week plan
// (dinners, breakfasts, lunches, the treat), what the shopping list suggests buying, and the
// foods that "unlock" recipes. Random kitchens (seeded) against the built-in recipes, store
// meals and drinks, for every allergy group.

import { expect, test } from '@playwright/test';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../../src/data/recipes';
import { BUILTIN_DRINKS } from '../../src/data/drinks';
import { STORE_MEALS } from '../../src/data/storeMeals';
import { suggest, unlockSuggestions } from '../../src/domain/matcher';
import { listSuggestions } from '../../src/domain/shopping';
import { isAllergen, violatesAllergies } from '../../src/domain/taste';
import type { InventoryItem, Profile, Recipe } from '../../src/domain/types';
import { planWeek } from '../../src/domain/weekPlan';
import { pick, random } from './seeded';

const RECIPES: Recipe[] = [...BUILTIN_RECIPES, ...STORE_MEALS, ...BUILTIN_DRINKS];
const GROUPS = ['dairy', 'gluten', 'wheat', 'nuts', 'tree nuts', 'peanuts', 'shellfish', 'fish', 'eggs', 'soy', 'sesame'];

/** Foods whose names say what's in them, so a check that doesn't use the app's own lists can see them. */
const OBVIOUS: Record<string, RegExp> = {
  dairy: /\b(cheese|cheddar|mozzarella|parmesan|feta|ricotta|milk|butter|cream|yogurt|ghee|paneer|whey|kefir|queso)\b/,
  gluten: /\b(bread|pasta|spaghetti|flour|pita|bagel|couscous|orzo|barley|beer|crackers?|panko|breadcrumbs?|naan|udon)\b/,
  peanuts: /\b(peanuts?|satay)\b/,
  nuts: /\b(almonds?|walnuts?|cashews?|pecans?|pistachios?|hazelnuts?|pine nuts?|pesto|nutella)\b/,
  shellfish: /\b(shrimp|prawns?|crab|lobster|clams?|mussels?|oysters?|scallops?)\b/,
  fish: /\b(salmon|tuna|cod|tilapia|anchov(?:y|ies)|sardines?|halibut|trout)\b/,
  eggs: /\b(eggs?|mayo|mayonnaise|aioli|meringue)\b/,
  soy: /\b(soy|tofu|miso|edamame|tempeh|tamari)\b/,
  sesame: /\b(sesame|tahini|hummus)\b/,
};
/** Names with an allergen's letters in them that aren't that allergen. */
const NOT: Record<string, RegExp> = {
  dairy: /\b(coconut (?:milk|cream)|cream of coconut|(?:almond|oat|soy) milk|(?:peanut|almond|cocoa|apple) butter|butternut|dairy[- ]free|vegan)\b/,
  gluten: /\b(gluten[- ]free|(?:rice|almond|coconut|chickpea|corn) flour|(?:ginger|root) beer)\b/,
  nuts: /\b(nutmeg|butternut|coconut)\b/,
  eggs: /\b(eggplant|vegan mayo)\b/,
};

const FOODS = [
  'chicken', 'rice', 'onion', 'garlic', 'milk', 'cheese', 'eggs', 'bread', 'pasta', 'tomato', 'spinach', 'potato', 'black beans',
  'shrimp', 'salmon', 'tofu', 'peanut butter', 'almonds', 'tortilla', 'ground beef', 'carrot', 'bell pepper', 'yogurt', 'butter',
  'lemon', 'avocado', 'oats', 'banana', 'broccoli', 'mushroom', 'cream cheese', 'soy sauce', 'tahini', 'flour', 'bacon', 'lettuce',
];

const item = (name: string, i: number, today: string): InventoryItem => ({
  id: i + 1,
  name,
  category: 'other' as InventoryItem['category'],
  location: 'fridge',
  count: 2,
  qtyLevel: 'full',
  purchasedAt: today,
  expiresAt: today,
  expiryEstimated: true,
});

const profile = (allergies: string[]): Profile => ({
  likes: [],
  dislikes: [],
  allergies,
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: [],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: ['costco', 'trader-joes'] as Profile['myStores'],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
});

/** The ingredient names of a recipe that a plain-words check says have one of the allergies. */
function obviousAllergens(r: Recipe, allergies: string[]): string[] {
  return r.ingredients
    .map((i) => i.name.toLowerCase())
    .filter((n) => allergies.some((a) => {
      const g = a === 'tree nuts' ? 'nuts' : a === 'wheat' ? 'gluten' : a;
      return OBVIOUS[g]?.test(n) && !NOT[g]?.test(n);
    }));
}

const byId = new Map(RECIPES.map((r) => [r.id, r]));

test.describe('the built-in food', () => {
  test('a recipe that passes an allergy names none of its obvious foods', () => {
    for (const g of GROUPS) {
      for (const r of RECIPES) {
        if (violatesAllergies(r, [g])) continue;
        expect.soft(obviousAllergens(r, [g]), `${r.id} with a ${g} allergy`).toEqual([]);
      }
    }
  });

  test('every allergy group hides some recipes but never all of them', () => {
    for (const g of GROUPS) {
      const kept = RECIPES.filter((r) => !violatesAllergies(r, [g])).length;
      expect.soft(kept, g).toBeGreaterThan(RECIPES.length / 4);
      expect.soft(kept, g).toBeLessThan(RECIPES.length);
    }
  });
});

test.describe('random kitchens (seeded)', () => {
  const today = new Date('2026-12-15T12:00:00');
  const iso = '2026-12-15';

  for (const seed of [1, 2, 3, 4, 5, 6]) {
    test(`kitchen #${seed}: nothing picked breaks an allergy`, () => {
      const rnd = random(seed * 7919);
      const allergies = GROUPS.filter(() => rnd() < 0.3);
      if (!allergies.length) allergies.push(pick(rnd, GROUPS));
      const inv = FOODS.filter(() => rnd() < 0.45).map((n, i) => item(n, i, iso));
      const p = profile(allergies);
      const why = `allergies ${allergies.join(', ')}; kitchen ${inv.map((i) => i.name).join(', ')}`;

      // Tonight, with every amount of shopping.
      let offered = 0;
      for (const canBuy of [0, 1, 2, 3]) {
        for (const s of suggest(RECIPES, inv, p, [], { canBuy }, today)) {
          offered++;
          expect.soft(violatesAllergies(s.recipe, allergies), `Tonight (+${canBuy}) offered ${s.recipe.id}; ${why}`).toBe(false);
          expect.soft(obviousAllergens(s.recipe, allergies), `Tonight offered ${s.recipe.id}; ${why}`).toEqual([]);
        }
      }

      expect(offered, `Tonight offered nothing at all; ${why}`).toBeGreaterThan(0);

      // The week plan, every meal and the treat.
      const plan = planWeek(RECIPES, inv, p, [], { days: 7, canBuy: 2, meals: ['breakfast', 'lunch', 'dinner'], treat: true, breakfastNight: true }, today);
      const planned = [...plan.days, ...(plan.breakfasts ?? []), ...(plan.lunches ?? []), ...(plan.treat ? [plan.treat] : [])];
      expect(planned.filter((d) => d.recipeId).length, `the plan is empty; ${why}`).toBeGreaterThan(0);
      for (const d of planned) {
        if (!d.recipeId) continue;
        const r = byId.get(d.recipeId);
        expect.soft(r, `planned an unknown recipe ${d.recipeId}`).toBeTruthy();
        if (r) expect.soft(violatesAllergies(r, allergies), `planned ${r.id} on ${d.date}; ${why}`).toBe(false);
      }
      for (const name of plan.shopping) expect.soft(isAllergen(name, allergies), `plan's shopping list has ${name}; ${why}`).toBe(false);

      // What the list suggests buying, and the foods that unlock recipes.
      const list = listSuggestions({ inventory: inv, recipes: RECIPES, profile: p, ratings: [], list: [], usedCounts: new Map([['milk', 5], ['peanut butter', 4], ['shrimp', 3]]), today });
      for (const s of list) expect.soft(isAllergen(s.name, allergies), `list suggests ${s.name}; ${why}`).toBe(false);
      for (const u of unlockSuggestions(RECIPES, inv, p, today)) {
        expect.soft(isAllergen(u.ingredient, allergies), `"unlock" suggests ${u.ingredient}; ${why}`).toBe(false);
      }
    });
  }
});
