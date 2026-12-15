// Desserts and baking as a first-class meal: the Dessert meal, the baking chips,
// and the savory look-alikes that must stay dinners.

import {
  fitsMeal,
  isBaking,
  isDessert,
  isSide,
  matchesTypes,
  RECIPE_TYPES,
  typeFitsMeal,
  typesForMeal,
  type RecipeTypeId,
} from '../src/domain/recipeTypes';
import { parseQuery } from '../src/domain/search';
import { makeVariant, hasStyles } from '../src/domain/variants';
import { worthHighProtein } from '../src/domain/proteinVersion';
import { sweetRescues } from '../src/domain/sweetRescue';
import { categorize } from '../src/domain/shelfLife';
import { gearIds } from '../src/domain/equipment';
import { BAKE_RECIPES } from '../src/data/bakeRecipes';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';

const r = (title: string, tags: string[] = []): Recipe => ({
  id: title,
  title,
  minutes: 30,
  kind: 'recipe',
  tags,
  ingredients: [{ name: 'flour', use: 'some' }],
  steps: ['Mix.'],
  source: 'user',
});
const BAKE_TYPES: RecipeTypeId[] = ['cookies', 'cakes', 'pies', 'breads'];
const kinds = (x: Recipe) => RECIPE_TYPES.filter((t) => [...BAKE_TYPES, 'dessert'].includes(t.id) && t.test(x)).map((t) => t.id);

describe('desserts', () => {
  test.each([
    ['Chocolate chip cookies', ['dessert', 'cookies']],
    ['Lemon bars', ['dessert', 'cookies']],
    ['Pecan pie bars', ['dessert', 'cookies']],
    ['Carrot cake with cream cheese frosting', ['dessert', 'cakes']],
    ['Olive oil cake', ['dessert', 'cakes']],
    ['Strawberry shortcake', ['dessert', 'cakes']],
    ['Sweet potato pie', ['dessert', 'pies']],
    ['Apple crisp', ['dessert', 'pies']],
    ['Peach cobbler', ['dessert', 'pies']],
    ['Banana bread', ['dessert', 'breads']],
    ['Lemon loaf', ['dessert', 'breads']],
    ['Cinnamon rolls', ['dessert', 'breads']],
    ['Tiramisu', ['dessert']],
    ['Rice pudding', ['dessert']],
    ['Mango sorbet', ['dessert']],
  ])('%s', (title, want) => {
    expect(kinds(r(title)).sort()).toEqual([...want].sort());
  });

  test.each([
    'Chicken pot pie',
    "Shepherd's pie",
    'Crab cakes',
    'Salmon cakes with dill',
    'Potato cakes',
    'Tomato and goat cheese tart',
    'Caramelized onion galette',
    'Turkey meat loaf',
    'Yorkshire pudding',
    'Truffle fries',
    'Egg muffins',
    'Crisp apple salad',
    'Macaroni and cheese',
    'Smoked salmon bagel',
    'Biscuits and gravy',
  ])('%s is not a dessert or a bake', (title) => {
    expect(isDessert(r(title))).toBe(false);
    expect(isBaking(r(title))).toBe(false);
    expect(fitsMeal(r(title), 'dinner')).toBe(true);
  });

  test('savory muffin cups are breakfast, not dessert', () => {
    for (const title of ['20-minute green chile relleno muffin cups', 'Chorizo and potato muffin cups']) {
      expect(isDessert(r(title, ['breakfast']))).toBe(false);
      expect(fitsMeal(r(title, ['breakfast']), 'breakfast')).toBe(true);
    }
  });

  test('a flavor named after a bake is not that bake', () => {
    expect(kinds(r('Cookies and cream ice cream'))).toEqual(['dessert']);
    expect(kinds(r('Strawberry cheesecake ice cream'))).toEqual(['dessert']);
    expect(kinds(r('Key lime pie bars'))).toEqual(['dessert', 'cookies']);
    expect(kinds(r('Brownie waffles'))).toEqual(['dessert']);
  });

  test('savory bakes are baking, not dessert', () => {
    for (const title of ['Focaccia', 'Cheddar biscuits', 'Dinner rolls', 'Skillet cornbread', 'Garlic knots']) {
      expect(kinds(r(title))).toEqual(['breads']);
      expect(fitsMeal(r(title), 'dinner')).toBe(false);
    }
  });

  test('tags settle it: dessert is a dessert, lunch and dinner are mains', () => {
    expect(isDessert(r('Grandma’s special', ['dessert']))).toBe(true);
    expect(isDessert(r('Chocolate stout cake', ['dinner']))).toBe(false);
    expect(isBaking(r('Chicken and leek pie', ['dinner']))).toBe(false);
    // The bank tags no-bake desserts "side"; they're desserts all the same.
    expect(isDessert(r('No-Bake Oreo cheesecake', ['side', 'no-bake']))).toBe(true);
    // Breakfast bakes are breakfast and dessert.
    const muffins = r('Blueberry muffins', ['breakfast']);
    expect(fitsMeal(muffins, 'breakfast')).toBe(true);
    expect(fitsMeal(muffins, 'dessert')).toBe(true);
    expect(fitsMeal(muffins, 'dinner')).toBe(false);
  });

  test('desserts are never lunch or dinner, even untagged', () => {
    const cookies = r('Chocolate chip cookies');
    expect(isSide(cookies)).toBe(true);
    expect(fitsMeal(cookies, 'lunch')).toBe(false);
    expect(fitsMeal(cookies, 'dinner')).toBe(false);
    expect(fitsMeal(cookies, 'dessert')).toBe(true);
  });

  test('baking chips only show with dessert (and breads with breakfast); soups never with dessert', () => {
    expect(typeFitsMeal('cakes', 'dessert')).toBe(true);
    expect(typeFitsMeal('cakes', 'dinner')).toBe(false);
    expect(typeFitsMeal('breads', 'breakfast')).toBe(true);
    expect(typeFitsMeal('soup', 'dessert')).toBe(false);
    expect(typeFitsMeal('no-bake', 'dinner')).toBe(false);
    expect(typeFitsMeal('high-protein', 'dessert')).toBe(true);
    // "Any" meal shows every chip.
    for (const t of RECIPE_TYPES) expect(typeFitsMeal(t.id, undefined)).toBe(true);
    // Switching meal drops the picks that no longer apply.
    expect(typesForMeal(['soup', 'high-protein'], 'dessert')).toEqual(['high-protein']);
    expect(typesForMeal(['cakes', 'vegetarian'], 'dinner')).toEqual(['vegetarian']);
  });

  test('dish forms are "any of"', () => {
    expect(matchesTypes(r('Brownies'), ['cookies', 'cakes'])).toBe(true);
    expect(matchesTypes(r('Brownies'), ['pies'])).toBe(false);
    expect(matchesTypes(r('Brownies'), ['dessert', 'cookies'])).toBe(true);
  });

  test('search understands dessert words in both languages', () => {
    expect(parseQuery('dessert').types).toEqual(['dessert']);
    expect(parseQuery('postres').types).toEqual(['dessert']);
    expect(parseQuery('cookies').types).toEqual(['cookies']);
    expect(parseQuery('galletas').types).toEqual(['cookies']);
    expect(parseQuery('pie').types).toEqual(['pies']);
    expect(parseQuery('muffins').types).toEqual(['breads']);
  });
});

describe('versions of desserts and bakes', () => {
  const brownies: Recipe = {
    ...r('Fudgy brownies'),
    ingredients: [
      { name: 'butter', use: 'all', amount: '½ cup' },
      { name: 'sugar', use: 'some', amount: '1 cup' },
      { name: 'egg', use: 'all', amount: '2' },
      { name: 'flour', use: 'some', amount: '½ cup' },
      { name: 'cocoa powder', use: 'some', amount: '⅓ cup' },
    ],
  };

  test('lighter, hearty and high protein leave a dessert as it is (no olive oil for butter, no spinach, no fried egg)', () => {
    expect(hasStyles(brownies)).toBe(false);
    for (const style of ['lighter', 'hearty', 'high-protein'] as const) {
      const v = makeVariant(brownies, style);
      expect(v.recipe).toBe(brownies);
      expect(v.changes).toEqual([]);
    }
  });

  test('a cheesecake keeps its sour cream: no high-protein chip to offer', () => {
    const cheesecake: Recipe = {
      ...r('Classic New York cheesecake', ['dessert', 'baking']),
      ingredients: [
        { name: 'cream cheese', use: 'all', amount: '2 lb' },
        { name: 'sour cream', use: 'all', amount: '1 cup' },
        { name: 'egg', use: 'all', amount: '4' },
        { name: 'sugar', use: 'some', amount: '1¼ cups' },
      ],
    };
    const classic = makeVariant(cheesecake, 'classic');
    const hp = makeVariant(cheesecake, 'high-protein');
    expect(hp.recipe).toBe(cheesecake);
    expect(worthHighProtein(classic.macros, hp.macros)).toBe(false);
  });

  test('savory dinners still get their versions', () => {
    const stirFry: Recipe = { ...r('Chicken stir-fry', ['dinner']), ingredients: [{ name: 'chicken breast', use: 'all' }, { name: 'butter', use: 'some' }] };
    expect(hasStyles(stirFry)).toBe(true);
    expect(makeVariant(stirFry, 'lighter').changes.length).toBeGreaterThan(0);
  });
});

describe('built-in desserts and bakes', () => {
  test.each(BAKE_RECIPES.map((b) => [b.title, b] as const))('%s is a dessert or bake, never a dinner', (_t, b) => {
    expect(isDessert(b) || isBaking(b)).toBe(true);
    expect(fitsMeal(b, 'dinner')).toBe(false);
    expect(fitsMeal(b, 'lunch')).toBe(false);
    expect(b.steps?.length).toBeGreaterThan(0);
    expect(b.servings).toBeGreaterThan(0);
  });

  test('every baking chip has at least one built-in', () => {
    for (const id of [...BAKE_TYPES, 'dessert'] as RecipeTypeId[]) {
      expect(BAKE_RECIPES.some((b) => matchesTypes(b, [id]))).toBe(true);
    }
  });

  test('banana bread and muffins also count as breakfast', () => {
    const byId = (id: string) => BAKE_RECIPES.find((b) => b.id === id)!;
    expect(fitsMeal(byId('bake-banana-bread'), 'breakfast')).toBe(true);
    expect(fitsMeal(byId('bake-blueberry-muffins'), 'breakfast')).toBe(true);
    expect(fitsMeal(byId('bake-cocoa-brownies'), 'breakfast')).toBe(false);
  });

  test('a mixer is a nice-to-have, not required gear', () => {
    const cookies = BAKE_RECIPES.find((b) => b.id === 'bake-chocolate-chip-cookies')!;
    expect(gearIds(cookies)).toEqual(['sheet-pan']);
    expect(gearIds(BAKE_RECIPES.find((b) => b.id === 'bake-blueberry-muffins')!)).toEqual(['muffin-tin']);
  });
});

describe('sweet ways to use it up', () => {
  const TODAY = new Date('2026-11-07T12:00:00');
  let nextId = 1;
  const addDays = (n: number) => {
    const d = new Date(TODAY);
    d.setDate(d.getDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const item = (name: string, daysLeft: number): InventoryItem => ({
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-11-01',
    expiresAt: addDays(daysLeft),
    expiryEstimated: true,
  });
  const profile: Profile = {
    likes: [],
    dislikes: [],
    allergies: [],
    staples: DEFAULT_STAPLES,
    favoriteRestaurants: [],
    favoriteSites: [],
    favoriteCreators: [],
    myStores: [],
    goal: 'maintain',
    expiryWarnDays: 2,
    notifyHour: 16,
    notifyMinute: 0,
  };
  const stirFry: Recipe = {
    ...r('Chicken stir-fry', ['dinner']),
    ingredients: [
      { name: 'chicken breast', use: 'all' },
      { name: 'banana', use: 'all' },
    ],
  };
  const recipes = [...BAKE_RECIPES, stirFry];

  test('soft bananas turn into banana bread', () => {
    const ideas = sweetRescues(recipes, [item('banana', 1), item('egg', 10), item('butter', 20)], profile, [], TODAY);
    expect(ideas.map((s) => s.recipe.id)).toContain('bake-banana-bread');
    expect(ideas.every((s) => s.usesExpiring.includes('banana'))).toBe(true);
    // Desserts only: the dinner that also uses banana stays on the main list.
    expect(ideas.map((s) => s.recipe.id)).not.toContain(stirFry.id);
  });

  test('nothing expiring, no card', () => {
    expect(sweetRescues(recipes, [item('banana', 9), item('egg', 10), item('butter', 20)], profile, [], TODAY)).toEqual([]);
  });

  test('allergies still apply', () => {
    const noEgg = { ...profile, allergies: ['egg'] };
    const ideas = sweetRescues(recipes, [item('banana', 1), item('egg', 10), item('butter', 20)], noEgg, [], TODAY);
    expect(ideas.map((s) => s.recipe.id)).not.toContain('bake-banana-bread');
  });

  test('at most three ideas', () => {
    const fridge = ['banana', 'blueberry', 'strawberry', 'yogurt', 'lemon', 'heavy cream', 'apple', 'milk', 'egg', 'butter'].map((n) =>
      item(n, 1),
    );
    expect(sweetRescues(recipes, fridge, profile, [], TODAY).length).toBe(3);
  });
});
