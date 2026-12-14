// Breakfast, lunch and dinner: Tonight's meal switch, the dinners-only week plan,
// and "Breakfast for dinner".

import { fitsMeal, isBreakfast, mealAt } from '../src/domain/recipeTypes';
import { suggest } from '../src/domain/matcher';
import { planWeek } from '../src/domain/weekPlan';
import { DEFAULT_PROFILE } from '../src/db/repo';
import type { InventoryItem, Recipe } from '../src/domain/types';

function recipe(id: string, title: string, ings: string[], tags: string[] = [], kind: Recipe['kind'] = 'recipe'): Recipe {
  return {
    id,
    title,
    kind,
    minutes: 20,
    tags,
    ingredients: ings.map((name) => ({ name, use: 'some' })),
    steps: ['Cook.'],
    source: 'bank',
  };
}

let nextId = 1;
function item(name: string, expiresAt = '2027-02-01'): InventoryItem {
  return {
    id: nextId++, name, category: 'other', location: 'fridge', count: 4, qtyLevel: 'full',
    purchasedAt: '2026-12-01', expiresAt, expiryEstimated: true,
  };
}

const at = (hour: number) => new Date(2026, 11, 14, hour, 30);

// Oats and apples expire first, so oatmeal would win every night if breakfasts were allowed.
const OATMEAL = recipe('oatmeal', 'Cinnamon apple oatmeal', ['oats', 'apple', 'milk'], ['breakfast']);
const PANCAKES = recipe('pancakes', 'Banana pancakes', ['banana', 'egg', 'milk'], ['breakfast']);
const DINNERS = [
  recipe('tikka', 'Chicken tikka masala', ['chicken', 'tomato', 'rice'], ['dinner']),
  recipe('chili', 'Beef chili', ['ground beef', 'tomato', 'onion'], ['dinner']),
  recipe('stirfry', 'Tofu stir-fry', ['tofu', 'broccoli', 'rice'], ['dinner']),
  recipe('pasta', 'Pasta pomodoro', ['pasta', 'tomato', 'garlic'], ['dinner']),
  recipe('tacos', 'Fish tacos', ['cod', 'tortilla', 'cabbage'], ['dinner']),
  recipe('soup', 'Lentil soup', ['lentil', 'carrot', 'onion'], ['dinner']),
  recipe('curry', 'Chickpea curry', ['chickpea', 'tomato', 'rice'], ['dinner']),
];
const SIDE = recipe('broccoli', 'Roasted apple and broccoli', ['apple', 'broccoli'], ['side']);
const ALL = [OATMEAL, PANCAKES, SIDE, ...DINNERS];
const fridge = () => [
  item('oats', '2026-12-15'),
  item('apple', '2026-12-15'),
  item('banana', '2026-12-16'),
  ...['milk', 'egg', 'chicken', 'tomato', 'rice', 'ground beef', 'onion', 'tofu', 'broccoli', 'pasta', 'garlic', 'cod', 'tortilla', 'cabbage', 'lentil', 'carrot', 'chickpea'].map((n) => item(n)),
];
const START = new Date('2026-12-14T12:00:00');

describe('which meal a recipe suits', () => {
  test('the meal follows the time of day', () => {
    expect(mealAt(at(7))).toBe('breakfast');
    expect(mealAt(at(10))).toBe('breakfast');
    expect(mealAt(at(11))).toBe('lunch');
    expect(mealAt(at(14))).toBe('lunch');
    expect(mealAt(at(15))).toBe('dinner');
    expect(mealAt(at(19))).toBe('dinner');
  });

  test('breakfasts are for breakfast, not dinner', () => {
    expect(fitsMeal(OATMEAL, 'breakfast')).toBe(true);
    expect(fitsMeal(OATMEAL, 'dinner')).toBe(false);
    expect(fitsMeal(OATMEAL, 'lunch')).toBe(false);
    // No tag: the title says breakfast.
    const untagged = recipe('o2', 'Overnight oats', ['oats', 'milk']);
    expect(fitsMeal(untagged, 'breakfast')).toBe(true);
    expect(fitsMeal(untagged, 'dinner')).toBe(false);
  });

  test('a meal tag wins over a breakfast-sounding title', () => {
    const frittata = recipe('f', 'Spinach frittata', ['egg', 'spinach'], ['dinner']);
    expect(isBreakfast(frittata)).toBe(false);
    expect(fitsMeal(frittata, 'dinner')).toBe(true);
  });

  test('sides and desserts are not a meal on their own', () => {
    expect(fitsMeal(SIDE, 'dinner')).toBe(false);
    expect(fitsMeal(SIDE, 'lunch')).toBe(false);
    expect(fitsMeal(recipe('d', 'Apple crisp', ['apple', 'oats'], ['dessert']), 'dinner')).toBe(false);
  });

  test('your own untagged recipes count for lunch and dinner', () => {
    const mine = recipe('mine', 'Grandma’s chicken and rice', ['chicken', 'rice']);
    expect(fitsMeal(mine, 'lunch')).toBe(true);
    expect(fitsMeal(mine, 'dinner')).toBe(true);
    expect(fitsMeal(mine, 'breakfast')).toBe(false);
  });

  test('Tonight shows only the picked meal; no meal picked shows everything', () => {
    const titles = (meal?: 'breakfast' | 'lunch' | 'dinner') =>
      suggest(ALL, fridge(), DEFAULT_PROFILE, [], { canBuy: 0, meal }, START).map((s) => s.recipe.id);
    expect(titles('dinner')).not.toContain('oatmeal');
    expect(titles('dinner')).toContain('tikka');
    expect(titles('breakfast')).toEqual(expect.arrayContaining(['oatmeal', 'pancakes']));
    expect(titles('breakfast')).not.toContain('tikka');
    expect(titles()).toEqual(expect.arrayContaining(['oatmeal', 'tikka']));
  });
});

describe('week plan: dinners only', () => {
  test('never plans breakfasts or sides on its own', () => {
    const plan = planWeek(ALL, fridge(), DEFAULT_PROFILE, [], { days: 7, canBuy: 0 }, START);
    const ids = plan.days.map((d) => d.recipeId);
    expect(ids.every(Boolean)).toBe(true);
    expect(ids).not.toContain('oatmeal');
    expect(ids).not.toContain('pancakes');
    expect(ids).not.toContain('broccoli');
    expect(plan.days.some((d) => d.breakfast)).toBe(false);
  });

  test('keeps a breakfast you chose yourself, and says it is breakfast for dinner', () => {
    const plan = planWeek(ALL, fridge(), DEFAULT_PROFILE, [], { days: 7, canBuy: 0, fixed: { '2026-12-14': 'oatmeal' } }, START);
    expect(plan.days[0].recipeId).toBe('oatmeal');
    expect(plan.days[0].breakfast).toBe(true);
    // The other nights are still dinners.
    expect(plan.days.slice(1).every((d) => d.recipeId && !d.breakfast)).toBe(true);
  });
});

describe('week plan: breakfast for dinner', () => {
  const breakfastNights = (days: { breakfast?: boolean }[]) => days.filter((d) => d.breakfast).length;

  test('plans exactly one breakfast night', () => {
    const plan = planWeek(ALL, fridge(), DEFAULT_PROFILE, [], { days: 7, canBuy: 0, breakfastNight: true }, START);
    expect(breakfastNights(plan.days)).toBe(1);
    const night = plan.days.find((d) => d.breakfast)!;
    expect(['oatmeal', 'pancakes']).toContain(night.recipeId);
    expect(plan.days.every((d) => d.recipeId)).toBe(true);
  });

  test('still one breakfast night when no breakfast is the best fit', () => {
    // Nothing for breakfast is about to expire: the breakfast goes on the last night.
    const calm = fridge().map((i) => ({ ...i, expiresAt: '2027-02-01' }));
    const plan = planWeek(ALL, calm, DEFAULT_PROFILE, [], { days: 7, canBuy: 0, breakfastNight: true }, START);
    expect(breakfastNights(plan.days)).toBe(1);
  });

  test('a breakfast you already chose is the breakfast night', () => {
    const plan = planWeek(ALL, fridge(), DEFAULT_PROFILE, [], { days: 7, canBuy: 0, breakfastNight: true, fixed: { '2026-12-17': 'pancakes' } }, START);
    expect(breakfastNights(plan.days)).toBe(1);
    expect(plan.days[3].recipeId).toBe('pancakes');
  });

  test('no breakfast night when no breakfast can be made', () => {
    const noBreakfast = fridge().filter((i) => !['oats', 'apple', 'banana', 'milk', 'egg'].includes(i.name));
    const plan = planWeek(ALL, noBreakfast, DEFAULT_PROFILE, [], { days: 7, canBuy: 0, breakfastNight: true }, START);
    expect(breakfastNights(plan.days)).toBe(0);
  });
});
