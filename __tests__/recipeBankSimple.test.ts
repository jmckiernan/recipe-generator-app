// Recipe bank generator, simple dishes (recipe-bank-simple): the honest ingredient
// count it holds the writer to, the versions it keeps, and the tags, allergens and
// brand tips it stores on each row.

import { checkSimple, deriveTags, highProteinTitle, tidyAmount, validateSet } from '../scripts/recipe-bank/validate';
import { outcomeFromMessage } from '../scripts/recipe-bank/claude';
import { RECIPE_SYSTEM, SIMPLE_RECIPE_SYSTEM, recipePrompt, systemFor } from '../scripts/recipe-bank/prompts';
import { coverageReport } from '../scripts/recipe-bank/run';
import type { Brief, GeneratedRecipe, GeneratedSet, SimpleSpec } from '../scripts/recipe-bank/schema';
import { parseBankRecipe } from '../src/sync/bank';
import { simpleCount } from '../src/domain/simpleMeals';

type Ing = GeneratedRecipe['ingredients'][number];
const ing = (name: string, over: Partial<Ing> = {}): Ing => ({ name, use: 'some', optional: false, amount: '1 cup', contains: [], ...over });

/** Pesto spaghetti: 2 ingredients + oil, salt and pasta water. */
const pasta = (over: Partial<GeneratedRecipe> = {}): GeneratedRecipe => ({
  title: 'Pesto spaghetti',
  minutes: 15,
  activeMinutes: 10,
  kind: 'recipe',
  cuisine: 'Italian',
  tags: ['dinner'],
  servings: 2,
  mainProtein: '',
  ingredients: [
    ing('spaghetti', { amount: '8 oz', use: 'half', contains: ['wheat'] }),
    ing('pesto', { amount: '⅓ cup', use: 'half', contains: ['pine nut', 'dairy'] }),
    ing('kosher salt', { amount: '1 tbsp' }),
    ing('water', { amount: '4 quarts' }),
    ing('olive oil', { amount: '1 tsp' }),
  ],
  steps: [
    'Bring the water to a boil with the kosher salt and cook the spaghetti until just al dente. Save 1 cup of the pasta water.',
    'Off the heat, toss the spaghetti with the pesto, the olive oil and splashes of pasta water until glossy.',
  ],
  nutrition: { kcal: 600, protein: 16, carbs: 80, fat: 24 }, // 64 + 320 + 216
  ...over,
});

const spec = (over: Partial<SimpleSpec> = {}): SimpleSpec => ({ ingredients: ['spaghetti', 'pesto'], brands: { pesto: 'Rana' }, ...over });

const brief = (simple: SimpleSpec = spec(), over: Partial<Brief> = {}): Brief => ({
  slug: 'pesto-spaghetti',
  title: 'Pesto spaghetti',
  meal: 'dinner',
  protein: 'vegetable',
  cuisine: 'italian',
  minutes: 15,
  idea: 'Loosen the pesto with starchy pasta water so it clings.',
  simple,
  ...over,
});

/** The high-protein version: chickpea pasta for the spaghetti (one swap). */
const hpPasta = (over: Partial<GeneratedRecipe> = {}): GeneratedRecipe =>
  pasta({
    title: 'High-protein pesto spaghetti',
    ingredients: [ing('chickpea pasta', { amount: '8 oz' }), ...pasta().ingredients.slice(1)],
    steps: [
      'Bring the water to a boil with the kosher salt and cook the chickpea pasta until just al dente. Save 1 cup of the pasta water.',
      'Off the heat, toss the chickpea pasta with the pesto, the olive oil and splashes of pasta water until glossy.',
    ],
    nutrition: { kcal: 610, protein: 28, carbs: 70, fat: 24 }, // 112 + 280 + 216
    ...over,
  });

const set = (over: Partial<GeneratedSet> = {}): GeneratedSet => ({ recipe: pasta(), quick: null, highProtein: null, ...over });

describe('the ingredient count', () => {
  test('exactly the planned ingredients pass; salt, pepper, oil and water are free', () => {
    expect(checkSimple(spec(), pasta())).toEqual([]);
    const peppered = pasta({ ingredients: [...pasta().ingredients, ing('black pepper', { amount: '½ tsp' })] });
    expect(checkSimple(spec(), peppered)).toEqual([]);
  });

  test('anything else fails, butter and garlic included', () => {
    const more = pasta({ ingredients: [...pasta().ingredients, ing('butter', { amount: '1 tbsp' }), ing('garlic', { amount: '1 clove' })] });
    expect(checkSimple(spec(), more)).toEqual(["adds butter, garlic, which isn't one of its 2 ingredients"]);
  });

  test('a left-out ingredient fails', () => {
    const plain = pasta({ ingredients: pasta().ingredients.filter((i) => i.name !== 'pesto') });
    expect(checkSimple(spec(), plain)).toEqual(['leaves out pesto']);
  });

  test('names are matched loosely, but two cheeses for one are two ingredients', () => {
    const basil = pasta({ ingredients: [...pasta().ingredients.filter((i) => i.name !== 'pesto'), ing('basil pesto')] });
    expect(checkSimple(spec(), basil)).toEqual([]);
    const eggs = pasta({ ingredients: [ing('egg'), ing('cheddar cheese'), ing('parmesan cheese')] });
    expect(checkSimple({ ingredients: ['egg', 'cheese'] }, eggs)).toEqual(['counts 3 ingredients, not 2']);
  });

  test('nothing optional but the planned garnish (flaky salt is free)', () => {
    const garnished = pasta({ ingredients: [...pasta().ingredients, ing('parmesan', { optional: true }), ing('flaky sea salt', { optional: true })] });
    expect(checkSimple(spec({ optional: 'grated parmesan' }), garnished)).toEqual([]);
    expect(checkSimple(spec(), garnished)).toEqual(['adds optional parmesan']);
    const basil = pasta({ ingredients: [...pasta().ingredients, ing('basil leaves', { optional: true })] });
    expect(checkSimple(spec({ optional: 'grated parmesan' }), basil)).toEqual(['adds optional basil leaf']);
  });

  test('a main recipe that breaks the count rejects the whole set', () => {
    const r = validateSet(brief(), set({ recipe: pasta({ ingredients: [...pasta().ingredients, ing('butter', { amount: '2 tbsp' })] }) }));
    expect(r.entries).toEqual([]);
    expect(r.rejected.join(' | ')).toMatch(/adds butter/);
  });
});

describe('versions', () => {
  test('never a quick version, and no note asking for one', () => {
    const r = validateSet(brief(), set({ quick: pasta({ title: '10-minute pesto spaghetti', minutes: 10 }) }));
    expect(r.entries.map((e) => e.id)).toEqual(['pesto-spaghetti']);
    expect(r.notes).toEqual(['quick version dropped: simple dishes have none']);
    const slow = validateSet(brief(), set({ recipe: pasta({ minutes: 45 }) }));
    expect(slow.notes).toEqual([]);
  });

  test('a high-protein version may swap one ingredient for a higher-protein form', () => {
    const r = validateSet(brief(), set({ highProtein: hpPasta() }));
    expect(r.notes).toEqual([]);
    expect(r.entries.map((e) => [e.id, e.variant])).toEqual([
      ['pesto-spaghetti', null],
      ['pesto-spaghetti-high-protein', 'high-protein'],
    ]);
    expect(simpleCount(r.entries[1].recipe)).toBe(2);
  });

  test.each<[string, GeneratedRecipe, RegExp]>([
    ['adds an ingredient', hpPasta({ ingredients: [...pasta().ingredients, ing('parmesan', { amount: '1 cup' })] }), /it has 3 ingredients, the recipe 2/],
    [
      'swaps two',
      hpPasta({ ingredients: [ing('chickpea pasta'), ing('cottage cheese'), ...pasta().ingredients.slice(2)] }),
      /it changes 2 ingredients \(chickpea pasta, cottage cheese\)/,
    ],
    ['adds an optional garnish', hpPasta({ ingredients: [...hpPasta().ingredients, ing('parmesan', { optional: true })] }), /it adds an optional ingredient/],
  ])('a high-protein version that %s is dropped', (_label, hp, why) => {
    const r = validateSet(brief(), set({ highProtein: hp }));
    expect(r.entries.map((e) => e.id)).toEqual(['pesto-spaghetti']);
    expect(r.notes.join(' | ')).toMatch(why);
  });
});

describe('rows', () => {
  test('carry the brand tip and what packaged foods contain, and the phone keeps both', () => {
    const [main] = validateSet(brief(), set()).entries;
    const byName = Object.fromEntries(main.recipe.ingredients.map((i) => [i.name, i]));
    expect(byName.pesto.brand).toBe('Rana');
    // The model's words, in the allergy filter's words, plus what the app knows pesto hides.
    expect(byName.pesto.contains).toEqual(expect.arrayContaining(['pine nut', 'milk', 'cashew']));
    expect(byName.spaghetti.contains).toEqual(['wheat flour']);
    expect(byName['olive oil']).toEqual({ name: 'olive oil', use: 'some', optional: false, amount: '1 tsp' });

    const phone = parseBankRecipe({ id: main.id, recipe: main.recipe, status: 'published', variant_of: null, variant: null, updated_at: '' })!;
    expect(phone.ingredients.find((i) => i.name === 'pesto')).toEqual(expect.objectContaining({ brand: 'Rana', contains: expect.arrayContaining(['pine nut']) }));
    expect(simpleCount(phone)).toBe(2);
  });

  test('tags read what packaged foods hide', () => {
    const dish = (...names: string[]) => pasta({ ingredients: names.map((n) => ing(n)), nutrition: { kcal: 300, protein: 10, carbs: 40, fat: 11 } });
    const diet = (r: GeneratedRecipe) => deriveTags(r, 'dinner').filter((t) => ['vegetarian', 'vegan', 'seafood'].includes(t));
    expect(diet(dish('spaghetti', 'pecorino romano'))).toEqual(['vegetarian']);
    expect(diet(dish('cooked rice', 'kimchi'))).toEqual([]);
    expect(diet(dish('chocolate chip', 'marshmallow'))).toEqual([]);
    expect(diet(dish('strawberry', 'dark chocolate'))).toEqual(['vegetarian']);
    expect(diet(dish('oyster mushroom', 'soy sauce'))).toEqual(['vegan', 'vegetarian']);
    expect(diet(dish('green cabbage', 'fish sauce'))).toEqual([]);
    expect(diet(dish('spaghetti', 'oil-packed anchovy'))).toEqual(['seafood']);
    expect(diet(dish('mortadella', 'focaccia'))).toEqual([]);
  });
});

describe('limits and tidying', () => {
  test('a batch of candy or snacks can serve up to 48; a dinner cannot', () => {
    const fudge = pasta({ servings: 24, nutrition: { kcal: 120, protein: 1, carbs: 14, fat: 7 } }); // 4 + 56 + 63
    expect(validateSet(brief(spec(), { meal: 'dessert' }), set({ recipe: fudge })).rejected).toEqual([]);
    expect(validateSet(brief(spec(), { meal: 'snack' }), set({ recipe: fudge })).rejected).toEqual([]);
    expect(validateSet(brief(spec(), { meal: 'dinner' }), set({ recipe: fudge })).rejected.join(' | ')).toMatch(/servings 24 is not realistic/);
  });

  test('a side of pickles can be very light; a dinner cannot', () => {
    const light = pasta({ nutrition: { kcal: 16, protein: 0, carbs: 4, fat: 0 } });
    expect(validateSet(brief(spec(), { meal: 'side' }), set({ recipe: light })).rejected).toEqual([]);
    expect(validateSet(brief(spec(), { meal: 'dinner' }), set({ recipe: light })).rejected.join(' | ')).toMatch(/16 kcal per serving is not realistic/);
  });

  test('the planned title wins over the writer\'s capitals', () => {
    const [main, hp] = validateSet(brief(), set({ recipe: pasta({ title: 'Pesto Spaghetti' }), highProtein: hpPasta({ title: 'High-Protein Pesto Spaghetti' }) })).entries;
    expect(main.recipe.title).toBe('Pesto spaghetti');
    expect(hp.recipe.title).toBe('High-protein pesto spaghetti');
  });

  test('high-protein titles keep names capitalized', () => {
    expect(highProteinTitle('Salmon ochazuke')).toBe('High-protein salmon ochazuke');
    expect(highProteinTitle('Boursin pasta')).toBe('High-protein Boursin pasta');
    expect(highProteinTitle('Greek yogurt bark')).toBe('High-protein Greek yogurt bark');
  });

  test('an amount never repeats the ingredient name', () => {
    expect(tidyAmount('1 cup kosher salt', 'salt')).toBe('1 cup kosher');
    expect(tidyAmount('2 cups chicken broth', 'chicken broth')).toBe('2 cups');
    expect(tidyAmount('6 large eggs', 'egg')).toBe('6 large');
    expect(tidyAmount('a pinch of salt', 'salt')).toBe('a pinch of');
    expect(tidyAmount('1 lb', 'shrimp')).toBe('1 lb');
    expect(tidyAmount('to taste', 'salt')).toBe('to taste');
    expect(tidyAmount('salt', 'salt')).toBeUndefined();
    expect(tidyAmount('  ', 'salt')).toBeUndefined();
  });
});

describe('prompts', () => {
  test('long waits stay out of minutes, so the app can show them', () => {
    expect(SIMPLE_RECIPE_SYSTEM).toMatch(/stays out of minutes/);
    expect(SIMPLE_RECIPE_SYSTEM).toMatch(/"up to"/);
  });

  test('simple dishes get their own rules and their exact ingredients', () => {
    expect(systemFor(brief())).toBe(SIMPLE_RECIPE_SYSTEM);
    expect(systemFor({ ...brief(), simple: undefined })).toBe(RECIPE_SYSTEM);
    expect(SIMPLE_RECIPE_SYSTEM).toMatch(/quick: always null/);
    const prompt = recipePrompt(brief(spec({ optional: 'grated parmesan' })));
    expect(prompt).toContain('Ingredients that count (use exactly these 2, by these names):\n- spaghetti\n- pesto (for example Rana)');
    expect(prompt).toContain('Optional garnish you may add (mark it optional): grated parmesan');
    expect(recipePrompt(brief())).toContain('Optional ingredients: none.');
    expect(recipePrompt({ ...brief(), simple: undefined })).not.toContain('Ingredients that count');
  });

  test('replies written before ingredients had "contains" still read', () => {
    const old = JSON.parse(JSON.stringify(set({ highProtein: hpPasta() }))) as { recipe: { ingredients: Record<string, unknown>[] }; highProtein: { ingredients: Record<string, unknown>[] } };
    for (const i of [...old.recipe.ingredients, ...old.highProtein.ingredients]) delete i.contains;
    const out = outcomeFromMessage('pesto-spaghetti', { content: [{ type: 'text', text: JSON.stringify(old), citations: null }], stop_reason: 'end_turn' });
    expect(out).toMatchObject({ ok: true });
    if (out.ok) expect(out.set.recipe.ingredients[0].contains).toEqual([]);
  });
});

test('the coverage report shows a simple plan by ingredient count', () => {
  const b = (slug: string, n: number, meal: Brief['meal']): Brief =>
    brief({ ingredients: ['a', 'b', 'c', 'd'].slice(0, n), brands: n === 2 ? { a: 'Brand' } : undefined, optional: n === 4 ? 'e' : undefined }, { slug, meal });
  const report = coverageReport([b('one', 2, 'dinner'), b('two', 2, 'snack'), b('three', 3, 'dessert'), b('four', 4, 'breakfast')], 350);
  expect(report).toContain('4 of 350 simple dishes planned');
  expect(report).toContain('Ingredients that count: 2-ingredient 2 (50%), 3-ingredient 1 (25%), 4-ingredient 1 (25%)');
  expect(report).toContain('Meal: breakfast 1 (25%), dessert 1 (25%), dinner 1 (25%), snack 1 (25%)');
  expect(report).toContain('With a brand tip: 2; with an optional garnish: 1');
});
