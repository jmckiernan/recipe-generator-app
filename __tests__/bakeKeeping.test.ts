// Shelf life for baked goods: a bake's leftovers keep on the bake's own clock (cookies
// 5 days on the counter, banana bread 4, cheesecake 5 in the fridge), Freeze it offers
// bakes about to go, and drop-cookie dough can go in the freezer for later.

import { BUILTIN_RECIPES } from '../src/data/recipes';
import {
  bakeKeeping,
  doughName,
  DOUGH_FREEZER_DAYS,
  freezerDaysFor,
  freezesAsDough,
  itemKeeping,
  keepTime,
  stored,
  suggestFreezingBake,
} from '../src/domain/bakeKeeping';
import { isBaking, isDessert } from '../src/domain/recipeTypes';
import { addDays, shouldSuggestFreezing, toISODate } from '../src/domain/shelfLife';
import { classify } from '../src/domain/taxonomy';
import { migrate } from '../src/db/schema';
import { addFrozenDough, addLeftovers, freezeItem, listItems } from '../src/db/repo';
import { setLanguage, t } from '../src/i18n';
import type { Recipe, RecipeIngredient } from '../src/domain/types';
import { nodeDb } from './support/nodeDb';

const byId = (id: string) => BUILTIN_RECIPES.find((r) => r.id === id)!;
const ing = (name: string, optional = false): RecipeIngredient => ({ name, use: 'some', optional });
const dish = (title: string, opts: { tags?: string[]; ingredients?: RecipeIngredient[] } = {}): Recipe => ({
  id: title.toLowerCase().replace(/\W+/g, '-'),
  title,
  kind: 'recipe',
  minutes: 45,
  tags: opts.tags ?? ['dessert'],
  ingredients: opts.ingredients ?? [ing('flour'), ing('sugar'), ing('butter')],
  steps: [],
});
const keepOf = (title: string, opts?: Parameters<typeof dish>[1]) => {
  const k = bakeKeeping(dish(title, opts));
  return k && `${k.kind} ${k.where} ${k.days} ${k.freezerDays}`;
};

describe('the bake clock', () => {
  test('the plan: cookies 5 days on the counter, banana bread 4, cheesecake 5 in the fridge', () => {
    expect(bakeKeeping(byId('bake-chocolate-chip-cookies'))).toEqual({ kind: 'cookies', where: 'pantry', days: 5, freezerDays: 90 });
    expect(bakeKeeping(byId('bake-banana-bread'))).toEqual({ kind: 'quickBread', where: 'pantry', days: 4, freezerDays: 90 });
    expect(bakeKeeping(byId('copycat-original-cheesecake'))).toEqual({ kind: 'cheesecake', where: 'fridge', days: 5, freezerDays: 60 });
  });

  test('the other built-in bakes', () => {
    expect(bakeKeeping(byId('bake-blueberry-muffins'))).toMatchObject({ kind: 'muffins', where: 'pantry', days: 3, freezerDays: 90 });
    expect(bakeKeeping(byId('bake-cocoa-brownies'))).toMatchObject({ kind: 'brownies', where: 'pantry', days: 4 });
    expect(bakeKeeping(byId('bake-apple-crisp'))).toMatchObject({ kind: 'fruitPie', where: 'fridge', days: 4 });
    expect(bakeKeeping(byId('bake-strawberry-shortcake'))).toMatchObject({ kind: 'creamCake', where: 'fridge', days: 3, freezerDays: 0 });
    expect(bakeKeeping(byId('bake-frozen-yogurt-bark'))).toMatchObject({ kind: 'frozen', where: 'freezer' });
    expect(bakeKeeping(byId('copycat-banana-pudding'))).toMatchObject({ kind: 'pudding', where: 'fridge', freezerDays: 0 });
    // Cream cheese frosting goes in the fridge.
    expect(bakeKeeping(byId('copycat-cinnamon-rolls'))).toMatchObject({ kind: 'sweetRolls', where: 'fridge', days: 5 });
  });

  test('every built-in bake and dessert has a clock, and nothing creamy sits on the counter', () => {
    const sweets = BUILTIN_RECIPES.filter((r) => isBaking(r) || isDessert(r));
    expect(sweets.length).toBeGreaterThan(15);
    for (const r of sweets) {
      const k = bakeKeeping(r);
      expect(k).toBeDefined();
      expect(k!.days).toBeGreaterThan(0);
      const creamy = r.ingredients.some((i) => !i.optional && /\b(cream cheese|mascarpone|whipped cream)\b/.test(i.name));
      if (creamy) expect([r.id, k!.where]).toEqual([r.id, 'fridge']);
    }
  });

  test('the last word says what it is, the longer name on a tie', () => {
    expect(keepOf('Classic pumpkin pie')).toBe('custardPie fridge 4 60');
    expect(keepOf('Banana cream pie')).toBe('creamPie fridge 3 0');
    expect(keepOf('Key lime pie')).toBe('creamPie fridge 3 0');
    expect(keepOf('Homemade apple pie')).toBe('fruitPie fridge 4 90');
    expect(keepOf('Key lime pie bars')).toBe('chilledBars fridge 4 60');
    expect(keepOf('Brownie cheesecake')).toBe('cheesecake fridge 5 60');
    expect(keepOf('Cinnamon bread pudding')).toBe('breadPudding fridge 4 60');
    expect(keepOf('Whoopie pies')).toBe('cake pantry 3 90');
    expect(keepOf('Lemon loaf with lemon glaze')).toBe('quickBread pantry 4 90');
    expect(keepOf('Cake truffles from leftover cake')).toBe('truffles fridge 7 60');
    expect(keepOf('Shortbread')).toBe('crispCookies pantry 14 90');
    expect(keepOf('Puff pastry apple turnovers')).toBe('fruitPie fridge 4 90');
    expect(keepOf('Homemade salted caramel sauce')).toBe('sauce fridge 7 60');
  });

  test('frozen stays frozen, and a crisp needs a fruit', () => {
    expect(keepOf('Frozen yogurt berry bark')).toBe('frozen freezer 60 60');
    expect(keepOf('Frozen chocolate-dipped banana pops')).toBe('frozen freezer 60 60');
    expect(keepOf('Hot fudge sundaes')).toBe('frozen freezer 60 60');
    expect(keepOf('Ice cream sandwiches from leftover cookies')).toBe('frozen freezer 60 60');
    expect(keepOf('Apple crisp')).toBe('fruitPie fridge 4 90');
    expect(keepOf('Cinnamon sugar tortilla crisps')).toBe('candy pantry 7 90');
  });

  test('cream cheese, whipped cream and custard need the fridge', () => {
    expect(keepOf('Cheesecake brownies')).toBe('brownies fridge 5 90');
    expect(keepOf('Carrot cake', { ingredients: [ing('carrot'), ing('flour'), ing('cream cheese')] })).toBe('cake fridge 5 90');
    // Whipped cream weeps in 3 days and doesn't freeze.
    expect(keepOf('Chocolate cake', { ingredients: [ing('flour'), ing('cocoa powder'), ing('whipped cream')] })).toBe('cake fridge 3 0');
    // Served on the side, it doesn't count.
    expect(keepOf('Classic butter pound cake', { ingredients: [ing('butter'), ing('flour'), ing('whipped cream', true)] })).toBe('quickBread pantry 4 90');
  });

  test("a dessert with no bake word goes in the fridge, and isn't frozen", () => {
    expect(keepOf('Chocolate-dipped strawberries')).toBe('other fridge 3 0');
    expect(keepOf('Bananas foster')).toBe('other fridge 3 0');
  });

  test('savory bakes keep like bread only when they are bread', () => {
    const savory = { tags: ['baking', 'side'] };
    expect(keepOf('Cheddar chive drop biscuits', savory)).toBe('scones pantry 2 90');
    expect(keepOf('Rosemary garlic focaccia', savory)).toBe('bread pantry 3 90');
    // Meat, eggs and pot pies keep on the usual leftovers clock.
    expect(keepOf('Sausage pancake muffins', { tags: ['baking', 'breakfast'], ingredients: [ing('pork sausage'), ing('flour'), ing('egg')] })).toBeUndefined();
    expect(keepOf('Green chile relleno muffin cups', { tags: ['baking', 'breakfast'], ingredients: [ing('egg'), ing('green chile')] })).toBeUndefined();
    expect(keepOf('Skillet turkey pot pie', { tags: ['baking', 'dinner'], ingredients: [ing('turkey'), ing('flour')] })).toBeUndefined();
    expect(keepOf('Honey roasted carrots', { tags: ['side'] })).toBeUndefined();
  });

  test('stored: where it keeps, or the freezer when asked and it freezes', () => {
    const cookies = bakeKeeping(byId('bake-chocolate-chip-cookies'))!;
    expect(stored(cookies)).toEqual({ where: 'pantry', days: 5 });
    expect(stored(cookies, true)).toEqual({ where: 'freezer', days: 90 });
    const shortcake = bakeKeeping(byId('bake-strawberry-shortcake'))!;
    expect(stored(shortcake, true)).toEqual({ where: 'fridge', days: 3 });
    const bark = bakeKeeping(byId('bake-frozen-yogurt-bark'))!;
    expect(stored(bark)).toEqual({ where: 'freezer', days: 60 });
  });

  test('keepTime says days, or months from 30 days', () => {
    expect(keepTime(5)).toEqual({ unit: 'days', count: 5 });
    expect(keepTime(30)).toEqual({ unit: 'months', count: 1 });
    expect(keepTime(90)).toEqual({ unit: 'months', count: 3 });
  });
});

describe('foods in My Food', () => {
  test('leftovers of a bake keep like the bake', () => {
    expect(itemKeeping({ name: 'leftover banana bread', category: 'leftovers' })).toMatchObject({ kind: 'quickBread' });
    expect(itemKeeping({ name: 'leftover banana cream pie', category: 'leftovers' })).toMatchObject({ kind: 'creamPie', freezerDays: 0 });
    expect(freezerDaysFor({ name: 'leftover classic new york cheesecake', category: 'leftovers' })).toBe(60);
  });

  test('cookie dough is a bake wherever it was filed; store-bought bakes and dinners are not', () => {
    expect(itemKeeping({ name: 'chocolate chip cookie dough', category: 'other' })).toMatchObject({ kind: 'cookieDough', freezerDays: 90 });
    expect(itemKeeping({ name: 'blueberry muffins', category: 'bread' })).toBeUndefined();
    expect(itemKeeping({ name: 'leftover chicken pot pie', category: 'leftovers' })).toBeUndefined();
    expect(itemKeeping({ name: 'leftover yorkshire pudding', category: 'leftovers' })).toBeUndefined();
    expect(itemKeeping({ name: 'leftover beef stew', category: 'leftovers' })).toBeUndefined();
  });

  test('Freeze it for a bake about to go: from the counter too, but not cream pies or what is frozen', () => {
    const today = new Date('2026-12-15T12:00:00');
    const soon = '2026-12-16';
    const item = (name: string, location: 'pantry' | 'fridge' | 'freezer', expiresAt = soon) => ({ name, category: 'leftovers' as const, location, expiresAt });
    expect(suggestFreezingBake(item('leftover chocolate chip cookies', 'pantry'), 2, today)).toBe(true);
    expect(suggestFreezingBake(item('leftover blueberry muffins', 'pantry'), 2, today)).toBe(true);
    expect(suggestFreezingBake(item('leftover chocolate chip cookies', 'pantry', '2026-12-25'), 2, today)).toBe(false);
    expect(suggestFreezingBake(item('leftover chocolate chip cookies', 'freezer'), 2, today)).toBe(false);
    expect(suggestFreezingBake(item('leftover banana cream pie', 'fridge'), 2, today)).toBe(false);
    expect(suggestFreezingBake({ name: 'chocolate chip cookie dough', category: 'other', location: 'fridge', expiresAt: soon }, 2, today)).toBe(true);
    // Not a bake: the usual rule decides.
    expect(suggestFreezingBake(item('leftover beef stew', 'fridge'), 2, today)).toBeUndefined();
  });

  test('bread and pastries on the counter can be frozen; other pantry food still not', () => {
    const today = new Date('2026-12-15T12:00:00');
    expect(shouldSuggestFreezing('bread', 'pantry', '2026-12-16', 2, today)).toBe(true);
    expect(shouldSuggestFreezing('grain', 'pantry', '2026-12-16', 2, today)).toBe(false);
    expect(shouldSuggestFreezing('fruit', 'pantry', '2026-12-16', 2, today)).toBe(false);
  });

  test('cookie dough and muffins file where they keep', () => {
    // Raw dough isn't a year in the pantry with the chocolate, or a nut butter.
    expect(classify('chocolate chip cookie dough')).toBe('other');
    expect(classify('peanut butter cookie dough')).toBe('other');
    expect(classify('cookie dough ice cream')).toBe('ice_cream');
    expect(classify('blueberry muffins')).toBe('pastries');
    expect(classify('cinnamon muffins')).toBe('pastries');
    expect(classify('english muffins')).toBe('bread');
    expect(classify('sausage egg muffins')).not.toBe('pastries');
    expect(classify('muffin mix')).not.toBe('pastries');
  });
});

describe('cookie dough for later', () => {
  test('drop cookies freeze as dough; bars, no-bakes and macaroons do not', () => {
    expect(freezesAsDough(byId('bake-chocolate-chip-cookies'))).toBe(true);
    expect(freezesAsDough(byId('copycat-chocolate-chip-cookies'))).toBe(true);
    expect(freezesAsDough(dish('Soft snickerdoodles'))).toBe(true);
    expect(freezesAsDough(byId('bake-cocoa-brownies'))).toBe(false);
    expect(freezesAsDough(dish('No-bake chocolate peanut butter oat cookies', { tags: ['dessert', 'no-bake'] }))).toBe(false);
    expect(freezesAsDough(dish('Coconut macaroons'))).toBe(false);
    expect(freezesAsDough(byId('bake-banana-bread'))).toBe(false);
  });

  test('the dough is named after the cookie', () => {
    expect(doughName(byId('bake-chocolate-chip-cookies'))).toBe('chocolate chip cookie dough');
    expect(doughName(dish('Soft Snickerdoodles'))).toBe('snickerdoodle cookie dough');
    expect(doughName(dish('Thick chocolate chip cookies (Crumbl-style)'))).toBe('thick chocolate chip cookie dough');
    expect(doughName(dish('Chewy oatmeal raisin cookies'))).toBe('oatmeal raisin cookie dough');
    expect(DOUGH_FREEZER_DAYS).toBe(90);
  });
});

describe('saving', () => {
  const today = toISODate(new Date());
  async function setUp() {
    const db = nodeDb();
    await migrate(db);
    return db;
  }

  test("a bake's leftovers go where they keep, until the bake's date", async () => {
    const db = await setUp();
    await addLeftovers(db, byId('bake-chocolate-chip-cookies'), 6);
    await addLeftovers(db, byId('copycat-original-cheesecake'), 4);
    const items = await listItems(db);
    expect(items.find((i) => i.name === 'leftover chocolate chip cookies')).toMatchObject({ location: 'pantry', category: 'leftovers', count: 6, expiresAt: addDays(today, 5) });
    expect(items.find((i) => i.name.endsWith('cheesecake (cheesecake factory-style)'))).toMatchObject({ location: 'fridge', expiresAt: addDays(today, 5) });
  });

  test('frozen leftovers keep months; a dinner keeps the usual 4 days in the fridge', async () => {
    const db = await setUp();
    await addLeftovers(db, byId('bake-blueberry-muffins'), 5, { freeze: true });
    await addLeftovers(db, byId('caramelized-onion-pasta'), 2);
    const items = await listItems(db);
    expect(items.find((i) => i.name === 'leftover blueberry muffins')).toMatchObject({ location: 'freezer', expiresAt: addDays(today, 90) });
    expect(items.find((i) => i.name === 'leftover caramelized onion pasta')).toMatchObject({ location: 'fridge', expiresAt: addDays(today, 4) });
  });

  test('frozen dough is saved with how to bake it', async () => {
    const db = await setUp();
    await addFrozenDough(db, byId('bake-chocolate-chip-cookies'), 12, 'Bake from frozen.');
    const [dough] = await listItems(db);
    expect(dough).toMatchObject({ name: 'chocolate chip cookie dough', location: 'freezer', count: 12, expiresAt: addDays(today, 90), notes: 'Bake from frozen.' });
  });

  test('Freeze it uses the bake clock: cheesecake 2 months, not the 3 for leftovers', async () => {
    const db = await setUp();
    await addLeftovers(db, byId('copycat-original-cheesecake'), 4);
    await addLeftovers(db, byId('caramelized-onion-pasta'), 2);
    for (const i of await listItems(db)) await freezeItem(db, i);
    const items = await listItems(db);
    expect(items.find((i) => i.name.includes('cheesecake'))).toMatchObject({ location: 'freezer', expiresAt: addDays(today, 60) });
    expect(items.find((i) => i.name.includes('onion pasta'))).toMatchObject({ location: 'freezer', expiresAt: addDays(today, 90) });
  });
});

describe('the words', () => {
  afterEach(() => setLanguage('en'));

  test('English', () => {
    expect(
      t('plan.keep.keepsFrozen', { time: t('plan.keep.days', { count: 5 }), where: t('plan.keep.where.pantry'), frozen: t('plan.keep.months', { count: 3 }) }),
    ).toBe('These keep 5 days on the counter in a sealed container, or 3 months in the freezer.');
    expect(t('plan.keep.noFreeze', { time: t('plan.keep.days', { count: 3 }), where: t('plan.keep.where.fridge') })).toBe(
      "These keep 3 days in the fridge, covered. They don't freeze well.",
    );
    expect(t('plan.keep.saved', { count: 6, time: t('plan.keep.months', { count: 3 }), where: t('plan.keep.where.freezer') })).toBe(
      "Saved 6 servings, good for 3 months in the freezer. They'll show up on Tonight before they go.",
    );
    expect(t('plan.keep.doughBalls', { count: 12 })).toBe('12 balls');
  });

  test('Spanish', () => {
    setLanguage('es');
    expect(
      t('plan.keep.keepsFrozen', { time: t('plan.keep.days', { count: 5 }), where: t('plan.keep.where.pantry'), frozen: t('plan.keep.months', { count: 3 }) }),
    ).toBe('Se conservan 5 días a temperatura ambiente, en un recipiente cerrado, o 3 meses en el congelador.');
    expect(t('plan.keep.months', { count: 1 })).toBe('1 mes');
    expect(t('plan.keep.doughSaved', { count: 1 })).toBe('Guardaste 1 bolita de masa en el congelador.');
  });
});
