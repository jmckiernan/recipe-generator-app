// Pans for a bigger or smaller bake (src/domain/pans.ts): the recipe's pan from its steps,
// the pan to use at another size, how the time changes, and half an egg.

import { bakesInOven, halfEggs, needsHalfEgg, panLabel, panNotes, panPlan, PANS, recipePan } from '../src/domain/pans';
import { displayAmount } from '../src/domain/units';
import { cookChecklist } from '../src/domain/cookMode';
import { BUILTIN_RECIPES } from '../src/data/recipes';
import { setLanguage } from '../src/i18n';
import type { Recipe } from '../src/domain/types';

const builtin = (id: string) => {
  const r = BUILTIN_RECIPES.find((x) => x.id === id);
  if (!r) throw new Error(`no built-in ${id}`);
  return r;
};

/** A dessert bake with these steps. */
const bake = (steps: string[], over: Partial<Recipe> = {}): Recipe => ({
  id: 'test-bake',
  title: 'Test cake',
  minutes: 60,
  kind: 'recipe',
  tags: ['dessert', 'baking'],
  servings: 9,
  ingredients: [
    { name: 'all-purpose flour', use: 'some', amount: '1 cup' },
    { name: 'egg', use: 'some', amount: '1 large' },
  ],
  steps,
  ...over,
} as Recipe);

const panOf = (step: string, over: Partial<Recipe> = {}) => {
  const p = recipePan(bake([step, 'Bake 30 minutes.'], over));
  return p && `${p.count > 1 ? `${p.count}x ` : ''}${p.pan.id}`;
};

describe("the recipe's pan", () => {
  test('built-in bakes', () => {
    expect(recipePan(builtin('bake-cocoa-brownies'))?.pan.id).toBe('square-8');
    expect(recipePan(builtin('bake-banana-bread'))?.pan.id).toBe('loaf-9x5');
    expect(recipePan(builtin('copycat-original-cheesecake'))?.pan.id).toBe('springform-9');
    expect(recipePan(builtin('bake-blueberry-muffins'))?.pan.id).toBe('muffin-12');
    expect(recipePan(builtin('copycat-cinnamon-rolls'))?.pan.id).toBe('rect-9x13');
    expect(recipePan(builtin('bake-chocolate-chip-cookies'))?.pan.family).toBe('sheet');
  });

  test('reads the ways recipes write sizes', () => {
    expect(panOf('Grease a 9 x 13 inch baking dish.')).toBe('rect-9x13');
    expect(panOf('Butter a 9-by-13-inch pan.')).toBe('rect-9x13');
    expect(panOf('Line an 8½x4½-inch loaf pan.')).toBe('loaf-8x4');
    expect(panOf('Grease a 9x5" loaf pan.')).toBe('loaf-9x5');
    expect(panOf('Butter an 8x8-inch (2-quart) baking dish.')).toBe('square-8');
    expect(panOf('Pour into an 8-inch square (or other broiler-safe) pan.')).toBe('square-8');
    expect(panOf('Grease and flour two 9-inch round cake pans.')).toBe('2x round-9');
    expect(panOf('Butter 6 (6-oz) ramekins.')).toBe('6x ramekin');
    expect(panOf('Line a 12-cup muffin tin with liners.')).toBe('muffin-12');
    expect(panOf('Line a mini muffin pan.')).toBe('muffin-mini');
    expect(panOf('Wrap the outside of a 9-inch springform pan in foil.')).toBe('springform-9');
    expect(panOf('Fit the dough into a 9-inch deep-dish pie plate.')).toBe('pie-9-deep');
    expect(panOf('Grease a 10-inch cast-iron skillet.')).toBe('skillet-10');
    expect(panOf('Generously butter a bundt pan.')).toBe('bundt-12');
    expect(panOf('Line a rimmed baking sheet with parchment.')).toBe('sheet-half');
  });

  test('a skillet on the stove is not a pan to resize', () => {
    const stirFry = bake(['Heat oil in a 12-inch skillet over high heat.', 'Stir-fry 3 minutes.'], { tags: ['quick'], title: 'Beef stir-fry' });
    expect(recipePan(stirFry)).toBeUndefined();
    const fosters = bake(['Melt the butter in a 10-inch skillet.', 'Flambé the rum and spoon it over ice cream.'], { title: 'Bananas foster' });
    expect(bakesInOven(fosters)).toBe(false);
    expect(recipePan(fosters)).toBeUndefined();
  });

  test('every pan in the table has a size', () => {
    for (const p of PANS) expect(p.size).toBeGreaterThan(0);
  });
});

describe('the pan at another size', () => {
  const brownies = builtin('bake-cocoa-brownies');

  test('brownies doubled go into a 9x13 and bake about as long', () => {
    const plan = panPlan(brownies, 2);
    expect(plan).toMatchObject({ kind: 'swap', use: { pan: { id: 'rect-9x13' }, count: 1 }, time: 'sameBigger' });
  });

  test('a 9x13 halved goes into an 8x8', () => {
    const plan = panPlan(builtin('copycat-cinnamon-rolls'), 0.5);
    expect(plan && 'use' in plan && plan.use.pan.id).toBe('square-8');
  });

  test('a loaf doubled is two loaves; halved, two small ones that bake faster', () => {
    const bread = builtin('bake-banana-bread');
    expect(panPlan(bread, 2)).toMatchObject({ use: { pan: { id: 'loaf-9x5' }, count: 2 }, time: 'twoRacks' });
    expect(panPlan(bread, 0.5)).toMatchObject({ use: { pan: { id: 'loaf-mini' } }, time: 'muchShorter' });
  });

  test('muffins count cups and tins', () => {
    const muffins = builtin('bake-blueberry-muffins');
    expect(panPlan(muffins, 2)).toMatchObject({ kind: 'cups', cups: 24, tins: 2, time: 'perRound' });
    expect(panPlan(muffins, 0.5)).toMatchObject({ kind: 'cups', cups: 6, tins: 1, time: 'usual' });
  });

  test('cookies bake in more rounds; halved, nothing changes', () => {
    const cookies = builtin('bake-chocolate-chip-cookies');
    expect(panPlan(cookies, 2)).toMatchObject({ kind: 'rounds', time: 'perRound' });
    expect(panPlan(cookies, 0.5)).toBeUndefined();
  });

  test('layer cakes stay in layers', () => {
    const cake = bake(['Grease two 9-inch round cake pans.', 'Bake 30 minutes.'], { title: 'Layer cake' });
    expect(panPlan(cake, 2)).toMatchObject({ use: { pan: { id: 'round-9' }, count: 4 } });
    expect(panPlan(cake, 0.5)).toMatchObject({ use: { pan: { id: 'round-6' }, count: 2 } });
  });

  test("a pie doubles into two pies but doesn't halve", () => {
    const pie = bake(['Fit the crust into a 9-inch pie plate.', 'Bake 50 minutes.'], { title: 'Apple pie' });
    expect(panPlan(pie, 2)).toMatchObject({ use: { pan: { id: 'pie-9' }, count: 2 } });
    expect(panPlan(pie, 0.5)).toBeUndefined();
  });

  test('about the same size, or no pan, says nothing', () => {
    expect(panPlan(brownies, 1.05)).toBeUndefined();
    expect(panPlan(bake(['Stir everything together.']), 2)).toBeUndefined();
  });

  test('a no-bake gets the pan but no bake time', () => {
    const bars = bake(['Press into an 8x8-inch pan.', 'Chill 2 hours until firm.'], { title: 'No-bake peanut butter bars', tags: ['dessert', 'no-bake'] });
    const plan = panPlan(bars, 2);
    expect(plan).toMatchObject({ use: { pan: { id: 'rect-9x13' } } });
    expect(plan?.time).toBeUndefined();
  });
});

describe('pan words', () => {
  afterEach(() => setLanguage('en'));

  test('English, Spanish and metric', () => {
    const p = { pan: PANS.find((x) => x.id === 'square-8')!, count: 1 };
    expect(panLabel(p, 'us')).toBe('an 8x8-inch pan');
    expect(panLabel({ pan: PANS.find((x) => x.id === 'rect-9x13')!, count: 2 }, 'us')).toBe('two 9x13-inch pans');
    expect(panLabel(p, 'metric')).toBe('a 20x20 cm pan');
    setLanguage('es');
    expect(panLabel(p, 'us')).toBe('un molde de 8x8 pulgadas');
  });

  test('the notes for doubled brownies', () => {
    expect(panNotes(builtin('bake-cocoa-brownies'), 2, 'us')).toEqual([
      'Pan: use a 9x13-inch pan instead of an 8x8-inch pan.',
      expect.stringMatching(/^Time: about the usual/),
    ]);
  });

  test('no notes at the recipe size', () => {
    expect(panNotes(builtin('bake-cocoa-brownies'), 1, 'us')).toEqual([]);
  });
});

describe('half an egg', () => {
  test('a bake keeps the half; other cooking rounds to whole eggs', () => {
    expect(displayAmount('3', 'egg', 0.5, 'us', { halfEggs: true })).toBe('1½');
    expect(displayAmount('1 large', 'egg', 0.5, 'us', { halfEggs: true })).toMatch(/^½/);
    expect(displayAmount('3', 'egg', 0.5, 'us')).toBe('2');
  });

  test('says how to measure half an egg', () => {
    const cake = bake(['Grease an 8x8-inch pan.', 'Beat in the egg.', 'Bake 30 minutes.']);
    expect(needsHalfEgg(cake, 1.5)).toBe(true);
    expect(needsHalfEgg(cake, 2)).toBe(false);
    expect(panNotes(cake, 1.5, 'us').at(-1)).toMatch(/^Eggs: for half an egg/);
  });

  test('an egg wash stays one egg', () => {
    const pie = bake(['Fit the crust into a 9-inch pie plate.', 'Whisk the egg with milk and brush it over the crust.', 'Bake 50 minutes.']);
    expect(halfEggs(pie)).toBe(false);
    expect(needsHalfEgg(pie, 0.5)).toBe(false);
  });

  test('cook mode keeps the half in a bake', () => {
    const muffins = builtin('bake-blueberry-muffins');
    const eggs = cookChecklist(muffins, 0.5, {}, () => undefined, 'us').find((c) => /egg/.test(c.key));
    expect(eggs?.label).toMatch(/½/);
  });
});
