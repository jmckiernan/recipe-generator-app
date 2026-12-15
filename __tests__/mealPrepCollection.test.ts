// The Meal prep collection: dishes that are good to cook in big batches (a rule, so new
// recipes land in it by themselves), plus the recipes you add, minus the ones you take
// out. Meal prep plans its dishes from it; only your changes are stored.

import {
  addedByYou,
  buildMealPrepCollection,
  inMealPrep,
  isBatchFriendly,
  mealPrepChange,
  MEAL_PREP_ID,
  type MealPrepChoice,
} from '../src/domain/mealPrepCollection';
import { planMealPrep } from '../src/domain/mealPrep';
import { listMealPrepChoices, setMealPrepChoice } from '../src/db/mealPrepCollection';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { BUILTIN_RECIPES } from '../src/data/recipes';
import { setLanguage, t } from '../src/i18n';
import type { InventoryItem, Profile, Recipe, RecipeIngredient } from '../src/domain/types';
import { nodeDb } from './support/nodeDb';

const TODAY = new Date('2026-12-15T12:00:00Z');

const ing = (name: string): RecipeIngredient => ({ name, use: 'some', optional: false });
function recipe(title: string, tags: string[] = ['dinner'], extra: Partial<Recipe> = {}): Recipe {
  return {
    id: title.toLowerCase().replace(/\W+/g, '-'),
    title,
    kind: 'recipe',
    minutes: 40,
    servings: 4,
    tags,
    ingredients: [ing('chicken breast'), ing('onion')],
    steps: ['Cook.'],
    source: 'bank',
    ...extra,
  };
}
let nextId = 1;
const item = (name: string): InventoryItem => ({
  id: nextId++,
  name,
  category: 'other',
  location: 'fridge',
  count: 2,
  qtyLevel: 'full',
  purchasedAt: '2026-12-10',
  expiresAt: '2026-12-30',
  expiryEstimated: true,
});
const profile: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: [],
  favoriteRestaurants: [],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};

describe('what the app picks: good to cook in big batches', () => {
  test.each([
    ['Classic beef chili with beans', ['dinner']],
    ['Brown lentil soup', ['lunch', 'soup']],
    ['Classic meat lasagna', ['dinner', 'casserole']],
    ['Slow cooker chicken tikka masala', ['dinner']],
    ['Instant Pot egg bites', ['breakfast', 'make-ahead']],
    ['Sausage breakfast burritos', ['breakfast']],
    ['Cilantro lime chicken rice bowls', ['dinner', 'bowl']],
    ['Greek chickpea salad', ['lunch', 'make-ahead']],
    ['Garlic chicken and rice', ['dinner']],
    ['Ghanaian red-red (black-eyed pea stew with fried plantains)', ['dinner', 'stew']],
    ['Instant Pot chicken and rice', ['dinner', 'one-pot']],
  ])('%s', (title, tags) => {
    expect(isBatchFriendly(recipe(title, tags))).toBe(true);
  });

  test.each([
    // Made to eat at once.
    ['Garlic butter shrimp', ['dinner']],
    ['Air fryer crispy tofu bites', ['dinner', 'bowl']],
    ['Mushroom risotto', ['dinner', 'one-pot']],
    ['Microwave egg fried rice in a mug', ['lunch']],
    ['Stand mixer pizza dough Margherita', ['dinner', 'make-ahead']],
    ['Chili cheese dogs', ['lunch']],
    ['Sesame-crusted seared tuna steaks', ['dinner']],
    // Chili as a flavor, not the dish.
    ['Sweet chili tofu stir-fry', ['dinner']],
    // Not a meal: desserts, bakes, sides and dips.
    ['Classic banana bread', ['dessert', 'baking', 'make-ahead']],
    ['Homemade hummus', ['side', 'make-ahead']],
    ['Bread machine dinner rolls', ['side', 'make-ahead']],
    // Using up a leftover isn't cooking ahead.
    ['Leftover pasta bake', ['remix', 'leftovers']],
    // A plain weeknight dinner.
    ['Pan-seared pork chops', ['dinner', 'quick']],
  ])('not %s', (title, tags) => {
    expect(isBatchFriendly(recipe(title, tags))).toBe(false);
  });

  test('a sandwich or other assembly is made fresh', () => {
    expect(isBatchFriendly(recipe('Pulled pork', ['dinner'], { kind: 'assembly' }))).toBe(false);
  });

  test("the built-in recipes tagged meal-prep are all in, and a one-pot for two isn't", () => {
    const tagged = BUILTIN_RECIPES.filter((r) => r.tags.includes('meal-prep') && r.kind === 'recipe');
    expect(tagged.length).toBeGreaterThan(5);
    for (const r of tagged) expect(isBatchFriendly(r)).toBe(true);
    expect(isBatchFriendly(recipe('Lemon pasta', ['dinner', 'one-pot'], { servings: 2 }))).toBe(false);
  });
});

describe('your changes', () => {
  const chili = recipe('Beef chili');
  const tacos = recipe('Chicken tacos');
  const peanut = recipe('Peanut chicken stew', ['dinner', 'stew'], { ingredients: [ing('chicken thigh'), ing('peanut butter')] });
  const choices = (list: MealPrepChoice[]) => new Map(list.map((c) => [c.recipeId, c.in]));

  test("the app's picks are in until you take one out; anything you add is in", () => {
    expect(inMealPrep(chili, choices([]), [])).toBe(true);
    expect(inMealPrep(tacos, choices([]), [])).toBe(false);
    expect(inMealPrep(chili, choices([{ recipeId: chili.id, in: false }]), [])).toBe(false);
    expect(inMealPrep(tacos, choices([{ recipeId: tacos.id, in: true }]), [])).toBe(true);
  });

  test('only a change from what the app picks is kept', () => {
    expect(mealPrepChange(tacos, true, [])).toBe('in');
    expect(mealPrepChange(tacos, false, [])).toBe('forget');
    expect(mealPrepChange(chili, false, [])).toBe('out');
    expect(mealPrepChange(chili, true, [])).toBe('forget');
  });

  test("an app pick with an allergen isn't in, so adding it keeps it", () => {
    expect(inMealPrep(peanut, choices([]), ['peanuts'])).toBe(false);
    expect(mealPrepChange(peanut, true, ['peanuts'])).toBe('in');
  });
});

describe('the collection, as Collections and Meal prep show it', () => {
  const chili = recipe('Beef chili');
  const soup = recipe('Lentil soup', ['lunch', 'soup'], { ingredients: [ing('lentil'), ing('carrot')] });
  const tacos = recipe('Chicken tacos');
  const salad = recipe('Garden salad', ['side', 'salad']);
  const satay = recipe('Peanut satay noodles', ['dinner'], { ingredients: [ing('noodle'), ing('peanut butter')] });
  const peanutStew = recipe('Peanut chicken stew', ['dinner', 'stew'], { ingredients: [ing('chicken thigh'), ing('peanut butter')] });
  const recipes = [chili, soup, tacos, salad, satay, peanutStew];
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const build = (choices: MealPrepChoice[], allergies: string[] = []) =>
    buildMealPrepCollection({
      recipes,
      choices,
      findRecipe: (id) => byId.get(id),
      inventory: [item('chicken breast'), item('onion')],
      staples: [],
      allergies,
      expiryWarnDays: 2,
      today: TODAY,
    });

  test("yours to change, with the app's picks to start", () => {
    const c = build([]);
    expect(c).toMatchObject({ id: MEAL_PREP_ID, mine: true, mealPrep: true, title: t('library.mealPrepCollection.title') });
    expect(c.entries.map((e) => e.recipe.title)).toEqual(['Beef chili', 'Lentil soup', 'Peanut chicken stew']);
    expect(c.canMakeNow).toBe(1);
  });

  test("what you added comes first, newest first; what you took out is gone", () => {
    const c = build([
      { recipeId: satay.id, in: true },
      { recipeId: tacos.id, in: true },
      { recipeId: soup.id, in: false },
    ]);
    expect(c.entries.map((e) => e.recipe.title)).toEqual(['Peanut satay noodles', 'Chicken tacos', 'Beef chili', 'Peanut chicken stew']);
    expect(addedByYou([{ recipeId: satay.id, in: true }, { recipeId: soup.id, in: false }])).toEqual(new Set([satay.id]));
  });

  test("allergies: the app's picks with one are left out; one you added stays, last, and says so", () => {
    const c = build([{ recipeId: satay.id, in: true }], ['peanuts']);
    expect(c.entries.map((e) => [e.recipe.title, !!e.unsafe])).toEqual([
      ['Beef chili', false],
      ['Lentil soup', false],
      ['Peanut satay noodles', true],
    ]);
  });

  test('a recipe you added that no longer exists is skipped', () => {
    expect(build([{ recipeId: 'gone', in: true }]).entries).toHaveLength(3);
  });

  test('in Spanish', () => {
    setLanguage('es');
    try {
      expect(build([]).title).toBe('Preparación de comidas');
    } finally {
      setLanguage('en');
    }
  });
});

describe('Meal prep plans its dishes from the collection', () => {
  const inv = [item('chicken breast'), item('onion'), item('ground beef'), item('black bean'), item('tortilla'), item('lentil'), item('carrot')];
  const chili = recipe('Beef chili', ['dinner'], { ingredients: [ing('ground beef'), ing('black bean')] });
  const soup = recipe('Lentil soup', ['lunch', 'soup'], { ingredients: [ing('lentil'), ing('carrot')] });
  const tacos = recipe('Chicken tacos', ['dinner'], { ingredients: [ing('chicken breast'), ing('tortilla')] });
  const all = [chili, soup, tacos];

  test('only dishes in the pool are picked', () => {
    const plan = planMealPrep(all, inv, profile, [], { dishes: 3, canBuy: 0, batches: 1, pool: [chili, soup] }, TODAY);
    expect(plan.picks.map((p) => p.recipe.title).sort()).toEqual(['Beef chili', 'Lentil soup']);
  });

  test('a dish you added comes up sooner than an app pick', () => {
    const one = (added?: Set<string>) =>
      planMealPrep(all, inv, profile, [], { dishes: 1, canBuy: 0, batches: 1, pool: all, added }, TODAY).picks[0].recipe.title;
    expect(one(new Set([tacos.id]))).toBe('Chicken tacos');
    expect(one(new Set([soup.id]))).toBe('Lentil soup');
  });

  test("whatever you added counts, even a sandwich; a dessert stays the treat's", () => {
    const wrap = recipe('Chicken wrap', ['lunch'], { kind: 'assembly', ingredients: [ing('chicken breast'), ing('tortilla')] });
    const pudding = recipe('Rice pudding', ['dessert'], { ingredients: [ing('rice'), ing('milk')] });
    const plan = planMealPrep([...all, wrap, pudding], inv, profile, [], { dishes: 3, canBuy: 2, batches: 1, pool: [wrap, pudding] }, TODAY);
    expect(plan.picks.map((p) => p.recipe.title)).toEqual(['Chicken wrap']);
  });

  test('without a pool, any main dish (the old way)', () => {
    const plan = planMealPrep(all, inv, profile, [], { dishes: 3, canBuy: 0, batches: 1 }, TODAY);
    expect(plan.picks).toHaveLength(3);
  });
});

describe('stored on this device', () => {
  async function fresh() {
    const db = nodeDb();
    await migrate(db);
    return db;
  }

  test('add, take out, and forget a change; newest first', async () => {
    const db = await fresh();
    await setMealPrepChoice(db, 'tacos', 'in');
    await setMealPrepChoice(db, 'chili', 'out');
    expect(await listMealPrepChoices(db)).toEqual([
      { recipeId: 'chili', in: false },
      { recipeId: 'tacos', in: true },
    ]);
    await setMealPrepChoice(db, 'chili', 'forget');
    await setMealPrepChoice(db, 'tacos', 'out');
    expect(await listMealPrepChoices(db)).toEqual([{ recipeId: 'tacos', in: false }]);
  });

  test('deleting one of your recipes takes it out of Meal prep too', async () => {
    const db = await fresh();
    await repo.saveRecipe(db, recipe('My stew', ['dinner', 'stew'], { source: 'user' }));
    await setMealPrepChoice(db, 'my-stew', 'in');
    await repo.deleteRecipe(db, 'my-stew');
    expect(await listMealPrepChoices(db)).toEqual([]);
  });

  test('the table survives the app starting again', async () => {
    const db = await fresh();
    await setMealPrepChoice(db, 'tacos', 'in');
    await migrate(db);
    expect(await listMealPrepChoices(db)).toEqual([{ recipeId: 'tacos', in: true }]);
  });
});
