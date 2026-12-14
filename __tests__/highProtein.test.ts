// High protein, phase 1: trustworthy grams (amount-aware estimate, site and AI
// nutrition), the 25 g / 30 g bar, "Protein first" ranking and versions, and the
// rule-based high-protein version of any recipe.

import { estimateMacros, macroKey, recipeMacros, saneNutrition, scaleAmount } from '../src/domain/nutrition';
import { HIGH_PROTEIN_BREAKFAST_GRAMS, HIGH_PROTEIN_GRAMS, isHighProtein, matchesTypes, proteinBar } from '../src/domain/recipeTypes';
import { MAX_PROTEIN_BOOST, aiProteinTarget, proteinBoost, proteinLabel } from '../src/domain/protein';
import { MIN_PROTEIN_GAIN, worthHighProtein } from '../src/domain/proteinVersion';
import { makeVariant, parseVariantId } from '../src/domain/variants';
import { pickVersion, versionsByMain } from '../src/domain/bankVersions';
import { buildCollections } from '../src/domain/collections';
import { recipeFromHtml } from '../src/domain/recipeImport';
import { suggest } from '../src/domain/matcher';
import { planWeek } from '../src/domain/weekPlan';
import { proteinGoal } from '../server/core';
import { DEFAULT_PROFILE } from '../src/db/repo';
import type { InventoryItem, Profile, Recipe, RecipeIngredient } from '../src/domain/types';

const ing = (name: string, amount?: string, extra: Partial<RecipeIngredient> = {}): RecipeIngredient => ({ name, use: 'all', amount, ...extra });
const recipe = (over: Partial<Recipe>): Recipe => ({
  id: 'r',
  title: 'R',
  minutes: 20,
  kind: 'recipe',
  tags: ['dinner'],
  ingredients: [],
  steps: ['Cook.'],
  servings: 2,
  ...over,
});
const protein = (r: Recipe) => estimateMacros(r).protein;

describe('the protein estimate', () => {
  test('goes by the amount and the servings, not "all / half / some"', () => {
    const forTwo = recipe({ servings: 2, ingredients: [ing('shrimp', '1 lb')] });
    const forSix = recipe({ servings: 6, ingredients: [ing('shrimp', '1 lb')] });
    expect(protein(forTwo)).toBeGreaterThanOrEqual(42);
    expect(protein(forTwo)).toBeLessThanOrEqual(48);
    expect(protein(forSix)).toBe(Math.round(protein(forTwo) / 3));
  });

  test('reads weights, cups, counts, cans and blocks', () => {
    const one = (name: string, amount: string, servings = 1) => protein(recipe({ servings, ingredients: [ing(name, amount)] }));
    expect(one('egg', '2 large')).toBe(13);
    expect(one('cooked chicken', '1 cup, shredded')).toBeGreaterThan(one('chicken', '4 oz'));
    expect(one('salmon', '2 (6 oz) fillets', 2)).toBe(one('salmon', '6 oz'));
    expect(one('salmon', '4 fillets (6 oz each)', 4)).toBe(one('salmon', '6 oz'));
    // A can's label weight counts the liquid: half a can is half of one can.
    expect(one('chickpea', '½ can (15 oz)', 1) * 2).toBeCloseTo(one('chickpea', '1 can (15 oz)', 1), -1);
    expect(one('chickpea', '2 cans (15 oz each), drained', 4)).toBeLessThanOrEqual(10);
    expect(one('extra-firm tofu', '1 block (14 oz)', 4)).toBeGreaterThan(8);
  });

  test('counts only the meat on bone-in cuts, and dried beans as dried', () => {
    const thighs = (amount: string) => protein(recipe({ servings: 4, ingredients: [ing('chicken thigh', amount)] }));
    expect(thighs('2 lb, bone-in')).toBeLessThan(thighs('2 lb'));
    const lentils = (amount: string) => protein(recipe({ servings: 4, ingredients: [ing('lentil', amount)] }));
    expect(lentils('1 cup dried')).toBeGreaterThan(lentils('1 cup cooked'));
  });

  test('falls back to the rough guess when the amount says nothing', () => {
    const r = recipe({ ingredients: [ing('chicken breast', 'a handful')] });
    expect(protein(r)).toBe(protein(recipe({ ingredients: [ing('chicken breast')] })));
  });

  test('finds the right food in the table', () => {
    expect(macroKey('bone-in chicken thigh')).toBe('chicken thigh');
    expect(macroKey('liquid egg whites')).toBe('egg white');
    expect(macroKey('large egg whites')).toBe('egg white');
    expect(macroKey('large eggs')).toBe('egg');
    expect(macroKey('egg noodles')).toBe('egg noodle');
    expect(macroKey('egg roll wrapper')).toBe('wrapper');
    expect(macroKey('turkey stock')).toBe('stock');
    expect(macroKey('pinto beans')).toBe('bean');
    expect(macroKey('green beans')).toBe('green bean');
    expect(macroKey('pork tenderloin')).toBe('pork tenderloin');
    expect(macroKey('canned tuna')).toBe('tuna');
  });
});

describe('scaling an amount', () => {
  test.each([
    ['1 lb', '1½ lb'],
    ['½ lb', '¾ lb'],
    ['1½ cups, shredded', '2¼ cups, shredded'],
    ['4 large', '6 large'],
    ['3 large', '5 large'],
    ['2 (6 oz) fillets', '3 (6 oz) fillets'],
    ['1 can (15 oz)', '1½ cans (15 oz)'],
    ['4 medium (about 8 oz each)', '6 medium (about 8 oz each)'],
    ['2 lb (about 6 thighs)', '3 lb (about 9 thighs)'],
    ['2 chicken breasts (about 1½ lb)', '3 chicken breasts (about 2¼ lb)'],
  ])('%s × 1.5 → %s', (from, to) => {
    expect(scaleAmount(from, 1.5)).toBe(to);
  });

  test('nothing to scale', () => {
    expect(scaleAmount('a handful', 1.5)).toBeUndefined();
  });
});

describe('nutrition from a site or the AI', () => {
  test('kept only when all four numbers are there and add up', () => {
    expect(saneNutrition({ kcal: '420 calories', protein: '35 g', carbs: '30 g', fat: '18 g' })).toEqual({ kcal: 420, protein: 35, carbs: 30, fat: 18 });
    expect(saneNutrition({ kcal: 420, protein: 35, carbs: 30 })).toBeUndefined();
    expect(saneNutrition({ kcal: 100, protein: 60, carbs: 60, fat: 30 })).toBeUndefined(); // 750 kcal of macros
    expect(saneNutrition({ kcal: 9000, protein: 35, carbs: 30, fat: 18 })).toBeUndefined();
    expect(saneNutrition({ kcal: -5, protein: 35, carbs: 30, fat: 18 })).toBeUndefined();
    expect(saneNutrition(undefined)).toBeUndefined();
  });

  const page = (nutrition: object) => `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Chicken bowl',
    recipeIngredient: ['1 lb chicken breast', '2 cups rice'],
    recipeInstructions: ['Cook it.'],
    recipeYield: '4',
    nutrition: { '@type': 'NutritionInformation', ...nutrition },
  })}</script>`;

  test('a site import keeps the published numbers', () => {
    const r = recipeFromHtml(
      page({ calories: '520 kcal', proteinContent: '38 g', carbohydrateContent: '55 g', fatContent: '14 g' }),
      'https://example.com/bowl',
    )!;
    expect(r.nutrition).toEqual({ kcal: 520, protein: 38, carbs: 55, fat: 14 });
    expect(recipeMacros(r).protein).toBe(38);
  });

  test('and drops numbers that are incomplete', () => {
    const r = recipeFromHtml(page({ calories: '520 kcal' }), 'https://example.com/bowl')!;
    expect(r.nutrition).toBeUndefined();
  });
});

describe('what counts as high protein', () => {
  const withProtein = (grams: number, over: Partial<Recipe> = {}) =>
    recipe({ nutrition: { kcal: 400, protein: grams, carbs: 30, fat: 10 }, ...over });

  test('30 g a serving, 25 g at breakfast', () => {
    expect(HIGH_PROTEIN_GRAMS).toBe(30);
    expect(HIGH_PROTEIN_BREAKFAST_GRAMS).toBe(25);
    const breakfast = { tags: ['breakfast'] };
    expect(proteinBar(withProtein(26, breakfast))).toBe(25);
    expect(isHighProtein(withProtein(26, breakfast))).toBe(true);
    expect(isHighProtein(withProtein(26))).toBe(false);
    expect(isHighProtein(withProtein(30))).toBe(true);
  });

  test('grams decide, not tags or names', () => {
    const tagged = recipe({ tags: ['dinner', 'high-protein'], title: 'Protein pasta', ingredients: [ing('chicken', '2 oz'), ing('pasta', '8 oz')] });
    expect(matchesTypes(tagged, ['high-protein'])).toBe(false);
    const untagged = recipe({ ingredients: [ing('chicken breast', '1½ lb'), ing('rice', '1 cup')] });
    expect(matchesTypes(untagged, ['high-protein'])).toBe(true);
  });

  test('the card label marks estimates', () => {
    expect(proteinLabel(withProtein(38))).toBe('38 g protein');
    expect(proteinLabel(recipe({ servings: 2, ingredients: [ing('shrimp', '1 lb')] }))).toMatch(/^≈\d+ g protein$/);
  });
});

describe('Protein first: ranking', () => {
  const today = new Date('2026-12-14T12:00:00');
  const item = (name: string, expiresAt = '2026-12-30'): InventoryItem =>
    ({ id: 1, name, category: 'veg', location: 'fridge', count: 1, qtyLevel: 'full', purchasedAt: '2026-12-10', expiresAt, expiryEstimated: true }) as InventoryItem;
  const base: Profile = { ...DEFAULT_PROFILE, staples: [] };
  const lean = recipe({ id: 'lean', title: 'Veggie rice', minutes: 10, ingredients: [ing('rice', '1 cup'), ing('carrot', '2')] });
  const strong = recipe({ id: 'strong', title: 'Chicken and rice', minutes: 30, ingredients: [ing('rice', '1 cup'), ing('chicken breast', '1 lb')] });
  const inv = [item('rice'), item('carrot'), item('chicken breast')];

  test('the boost: nothing for low protein, full at the bar, capped past it', () => {
    expect(proteinBoost(recipe({ nutrition: { kcal: 300, protein: 8, carbs: 40, fat: 5 } }))).toBe(0);
    expect(proteinBoost(recipe({ nutrition: { kcal: 500, protein: 30, carbs: 40, fat: 5 } }))).toBe(MAX_PROTEIN_BOOST);
    expect(proteinBoost(recipe({ nutrition: { kcal: 900, protein: 70, carbs: 40, fat: 5 } }))).toBe(MAX_PROTEIN_BOOST);
    const half = proteinBoost(recipe({ nutrition: { kcal: 400, protein: 20, carbs: 40, fat: 5 } }));
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(MAX_PROTEIN_BOOST);
    // Breakfast is full at 25 g.
    expect(proteinBoost(recipe({ tags: ['breakfast'], nutrition: { kcal: 350, protein: 25, carbs: 30, fat: 10 } }))).toBe(MAX_PROTEIN_BOOST);
  });

  test('high-protein dishes rank higher, and nothing is hidden', () => {
    const off = suggest([lean, strong], inv, base, [], { canBuy: 0 }, today).map((s) => s.recipe.id);
    const on = suggest([lean, strong], inv, { ...base, proteinFirst: true }, [], { canBuy: 0 }, today).map((s) => s.recipe.id);
    expect(off).toEqual(['lean', 'strong']);
    expect(on).toEqual(['strong', 'lean']);
  });

  test('food that expires today still comes first', () => {
    const expiring = [item('rice'), item('carrot', '2026-12-14'), item('chicken breast')];
    const on = suggest([lean, strong], expiring, { ...base, proteinFirst: true }, [], { canBuy: 0 }, today).map((s) => s.recipe.id);
    expect(on[0]).toBe('lean');
  });

  test('the week plan uses the high-protein version of a bank dish', () => {
    const main = recipe({ id: 'curry', title: 'Chicken curry', source: 'bank', ingredients: [ing('chicken thigh', '8 oz'), ing('rice', '1 cup')], nutrition: { kcal: 600, protein: 22, carbs: 60, fat: 20 } });
    const hp = { ...main, id: 'curry-high-protein', title: 'High-protein chicken curry', variantOf: 'curry', variant: 'high-protein' as const, nutrition: { kcal: 680, protein: 41, carbs: 58, fat: 22 } };
    const versions = versionsByMain([hp]);
    const plan = planWeek([main], [item('chicken thigh'), item('rice')], { ...base, proteinFirst: true }, [], { days: 1, canBuy: 0, versions }, today);
    expect(plan.days.map((d) => d.recipeId)).toEqual(['curry-high-protein']);
  });
});

describe('Protein first: bank versions and collections', () => {
  const main = recipe({ id: 'chili', title: 'Turkey chili', source: 'bank', nutrition: { kcal: 450, protein: 24, carbs: 40, fat: 14 } });
  const hp = { ...main, id: 'chili-high-protein', variantOf: 'chili', variant: 'high-protein' as const, nutrition: { kcal: 520, protein: 40, carbs: 40, fat: 15 } };
  const versions = versionsByMain([hp]).get('chili');

  test('a dish under the bar shows its high-protein version', () => {
    expect(pickVersion(main, versions, {})).toBe(main);
    expect(pickVersion(main, versions, { proteinFirst: true })).toBe(hp);
    expect(pickVersion(main, versions, { types: ['high-protein'] })).toBe(hp);
  });

  test('a dish already high in protein stays as written', () => {
    const strong = { ...main, nutrition: { kcal: 500, protein: 36, carbs: 40, fat: 14 } };
    expect(pickVersion(strong, versions, { proteinFirst: true })).toBe(strong);
  });

  test('the High-protein collection comes first of the fixed ones', () => {
    const recipes = Array.from({ length: 8 }, (_, i) =>
      recipe({ id: `d${i}`, title: `Skillet chicken ${i}`, tags: ['dinner', 'one-pan'], nutrition: { kcal: 500, protein: 40, carbs: 30, fat: 15 } }),
    );
    const input = { recipes, inventory: [], staples: [], allergies: [], expiryWarnDays: 2 };
    const fixed = (on: boolean) => buildCollections({ ...input, proteinFirst: on }).map((c) => c.id).filter((id) => ['one-pan', 'high-protein'].includes(id));
    expect(fixed(false)).toEqual(['one-pan', 'high-protein']);
    expect(fixed(true)).toEqual(['high-protein', 'one-pan']);
  });
});

describe('the high-protein version', () => {
  test('more of the dish\'s own protein, with the amount written out', () => {
    const r = recipe({ id: 'stir', title: 'Chicken stir-fry', servings: 4, ingredients: [ing('chicken breast', '1 lb'), ing('broccoli', '2 cups'), ing('rice', '1 cup')] });
    const classic = makeVariant(r, 'classic');
    const v = makeVariant(r, 'high-protein');
    expect(v.recipe.id).toBe('stir~high-protein');
    expect(v.recipe.title).toBe('Chicken stir-fry (high-protein)');
    expect(v.recipe.ingredients.find((i) => i.name === 'chicken breast')?.amount).toBe('1½ lb');
    expect(v.changes[0]).toBe('Use half again as much chicken breast');
    expect(v.macros.protein).toBeGreaterThanOrEqual(classic.macros.protein + MIN_PROTEIN_GAIN);
    expect(worthHighProtein(classic.macros, v.macros)).toBe(true);
    expect(parseVariantId('stir~high-protein')).toEqual({ baseId: 'stir', style: 'high-protein' });
  });

  test('swaps that add protein: Greek yogurt for sour cream, chickpea pasta for pasta', () => {
    const r = recipe({ title: 'Creamy pasta', servings: 4, ingredients: [ing('pasta', '12 oz'), ing('sour cream', '1 cup'), ing('spinach', '2 cups')] });
    const names = makeVariant(r, 'high-protein').recipe.ingredients.map((i) => i.name);
    expect(names).toEqual(expect.arrayContaining(['chickpea pasta', 'greek yogurt']));
    expect(names).not.toContain('pasta');
  });

  test('egg dishes get egg whites and cottage cheese, never an allergen or a dislike', () => {
    const eggs = recipe({ title: 'Scrambled eggs', tags: ['breakfast'], servings: 2, ingredients: [ing('egg', '4 large'), ing('butter', '1 tbsp')] });
    const v = makeVariant(eggs, 'high-protein');
    expect(v.recipe.ingredients.map((i) => i.name)).toEqual(expect.arrayContaining(['egg white', 'cottage cheese']));
    expect(v.macros.protein).toBeGreaterThanOrEqual(25);
    const noDairy = makeVariant(eggs, 'high-protein', ['dairy']).recipe.ingredients.map((i) => i.name);
    expect(noDairy).not.toContain('cottage cheese');
    const disliked = makeVariant(eggs, 'high-protein', [], undefined, ['cottage cheese']).recipe.ingredients.map((i) => i.name);
    expect(disliked).toContain('egg white');
    expect(disliked).not.toContain('cottage cheese');
  });

  test('no shopping trip just for a swap: you have sour cream and no yogurt, so it\'s a tip', () => {
    const r = recipe({ title: 'Loaded potatoes', servings: 2, ingredients: [ing('potato', '2'), ing('sour cream', '½ cup')] });
    const have = (n: string) => ['potato', 'sour cream'].includes(n);
    const v = makeVariant(r, 'high-protein', [], have);
    expect(v.recipe.ingredients.map((i) => i.name)).toContain('sour cream');
    expect(v.changes).toContain('Swap in greek yogurt if you have it');
  });

  test('applies its change to real nutrition', () => {
    const r = recipe({ servings: 4, ingredients: [ing('ground turkey', '1 lb'), ing('black bean', '1 can (15 oz)')], nutrition: { kcal: 400, protein: 24, carbs: 30, fat: 14 } });
    const v = makeVariant(r, 'high-protein');
    const est = estimateMacros(r).protein;
    const plain = makeVariant({ ...r, nutrition: undefined }, 'high-protein');
    expect(v.macros.protein).toBe(24 + plain.macros.protein - est);
    expect(v.recipe.nutrition).toEqual(v.macros);
  });

  test('sides and desserts get none', () => {
    const side = recipe({ title: 'Roasted broccoli', tags: ['side'], ingredients: [ing('broccoli', '1 lb'), ing('parmesan', '¼ cup')] });
    const v = makeVariant(side, 'high-protein');
    expect(v.changes).toEqual([]);
    expect(worthHighProtein(makeVariant(side, 'classic').macros, v.macros)).toBe(false);
  });
});

describe('AI ideas aim for the bar', () => {
  test('the target: 30 g, 25 g at breakfast', () => {
    expect(aiProteinTarget(undefined)).toBe(30);
    expect(aiProteinTarget('dinner')).toBe(30);
    expect(aiProteinTarget('breakfast')).toBe(25);
  });

  test('the prompt says it only when asked for', () => {
    expect(proteinGoal({})).toBe('');
    expect(proteinGoal({ proteinFirst: true })).toMatch(/at least 30 g of protein a serving/);
    expect(proteinGoal({ proteinFirst: true, meal: 'breakfast' })).toMatch(/at least 25 g/);
    expect(proteinGoal({ types: 'a soup; high protein' })).toMatch(/at least 30 g/);
  });
});
