import {
  buildCollections,
  cuisineFamily,
  cuisineRegion,
  entryStatus,
  MIN_COLLECTION,
  MIN_CUISINE,
  newBankIds,
  RULES,
  sortEntries,
  type CollectionInput,
} from '../src/domain/collections';
import { categorize } from '../src/domain/shelfLife';
import { searchCollections } from '../src/domain/search';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Recipe } from '../src/domain/types';

const TODAY = new Date('2026-12-13T12:00:00Z');

let nextId = 1;
function item(name: string, daysLeft: number): InventoryItem {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + daysLeft);
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-01',
    expiresAt: d.toISOString().slice(0, 10),
    expiryEstimated: true,
  };
}

function recipe(id: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 30,
    kind: 'recipe',
    tags: [],
    ingredients: [{ name: 'chicken breast', use: 'all' }],
    steps: ['Cook.'],
    source: 'bank',
    ...extra,
  };
}

function many(n: number, prefix: string, extra: Partial<Recipe>): Recipe[] {
  return Array.from({ length: n }, (_, i) => recipe(`${prefix}-${i}`, extra));
}

const base: Omit<CollectionInput, 'recipes'> = {
  inventory: [],
  staples: DEFAULT_STAPLES,
  allergies: [],
  expiryWarnDays: 3,
  today: TODAY,
};

const ids = (cs: ReturnType<typeof buildCollections>) => cs.map((c) => c.id);

test('rules match on existing recipe fields', () => {
  const rule = (id: string) => RULES.find((r) => r.id === id)!.test;
  expect(rule('weeknight-20')(recipe('a', { minutes: 20 }))).toBe(true);
  expect(rule('weeknight-20')(recipe('a', { minutes: 25 }))).toBe(false);
  expect(rule('one-pan')(recipe('a', { tags: ['sheet-pan'] }))).toBe(true);
  expect(rule('one-pan')(recipe('Lemon chicken skillet'))).toBe(true);
  expect(rule('one-pan')(recipe('a', { tags: ['dinner'] }))).toBe(false);
  expect(rule('high-protein')(recipe('a', { nutrition: { kcal: 500, protein: 35, carbs: 1, fat: 1 } }))).toBe(true);
  expect(rule('high-protein')(recipe('a', { nutrition: { kcal: 500, protein: 12, carbs: 1, fat: 1 } }))).toBe(false);
  expect(rule('vegetarian')(recipe('a', { ingredients: [{ name: 'chickpea', use: 'all' }] }))).toBe(true);
  expect(rule('vegetarian')(recipe('a'))).toBe(false);
  expect(rule('under-500')(recipe('a', { nutrition: { kcal: 420, protein: 1, carbs: 1, fat: 1 } }))).toBe(true);
  expect(rule('under-500')(recipe('a', { tags: ['side'], nutrition: { kcal: 120, protein: 1, carbs: 1, fat: 1 } }))).toBe(false);
  // No nutrition, no guess.
  expect(rule('under-500')(recipe('a'))).toBe(false);
});

test('no-cook, no-bake desserts and microwave meals collections', () => {
  const rule = (id: string) => RULES.find((r) => r.id === id)!.test;
  expect(RULES.find((r) => r.id === 'no-bake')!.title).toBe('No-bake desserts');
  expect(RULES.find((r) => r.id === 'microwave')!.title).toBe('Microwave meals');
  expect(rule('no-cook')(recipe('a', { tags: ['no-cook'] }))).toBe(true);
  expect(rule('no-cook')(recipe('No-Cook Tuna Salad Wraps'))).toBe(true);
  expect(rule('no-bake')(recipe('a', { tags: ['no-bake'] }))).toBe(true);
  expect(rule('no-bake')(recipe('No-Bake Peanut Butter Bars'))).toBe(true);
  expect(rule('microwave')(recipe('a', { tags: ['microwave'] }))).toBe(true);
  expect(rule('microwave')(recipe('Microwave Shakshuka'))).toBe(true);
  expect(rule('microwave')(recipe('Mug Cake'))).toBe(true);
  // "Microwave to reheat" in a step doesn't make a microwave meal.
  expect(rule('microwave')(recipe('Beef chili', { steps: ['Simmer 30 minutes.', 'Microwave to reheat.'] }))).toBe(false);
  expect(rule('microwave')(recipe('Rajma with microwave rice'))).toBe(false);
  expect(rule('no-cook')(recipe('Greek salad', { steps: ['Chop.', 'Toss.'] }))).toBe(false);

  const cs = buildCollections({
    ...base,
    recipes: [
      ...many(MIN_COLLECTION, 'nc', { tags: ['no-cook'] }),
      ...many(MIN_COLLECTION, 'nb', { title: 'No-bake bars' }),
      ...many(MIN_COLLECTION - 1, 'mw', { tags: ['microwave'] }),
      ...many(20, 'reheat', { steps: ['Bake.', 'Microwave to reheat.'] }),
    ],
  });
  expect(ids(cs)).toEqual(expect.arrayContaining(['no-cook', 'no-bake']));
  expect(cs.find((c) => c.id === 'no-cook')!.entries).toHaveLength(MIN_COLLECTION);
  // Too few microwave meals, and the reheat recipes don't count.
  expect(ids(cs)).not.toContain('microwave');
});

test('collections with too few recipes are skipped', () => {
  const cs = buildCollections({ ...base, recipes: [...many(MIN_COLLECTION, 'q', { minutes: 15 }), ...many(MIN_COLLECTION - 1, 'c', { tags: ['comfort'] })] });
  expect(ids(cs)).toContain('weeknight-20');
  expect(ids(cs)).not.toContain('comfort');
});

test('another name for a cuisine counts as that cuisine, and a cuisine needs enough dishes', () => {
  expect(cuisineFamily(recipe('a', { cuisine: 'Tex-Mex' }))).toBe('mexican');
  expect(cuisineFamily(recipe('a', { cuisine: 'korean' }))).toBe('korean');
  expect(cuisineFamily(recipe('a', { cuisine: 'Jamaican' }))).toBe('jamaican');
  expect(cuisineFamily(recipe('a', { cuisine: 'Iranian' }))).toBe('persian');
  expect(cuisineRegion('jamaican')).toBe('caribbean');
  expect(cuisineRegion('ethiopian')).toBe('african');
  expect(cuisineRegion('polish')).toBe('central & eastern european');
  expect(cuisineRegion('korean')).toBeUndefined();
  const cs = buildCollections({
    ...base,
    recipes: [...many(8, 'm', { cuisine: 'mexican' }), ...many(4, 't', { cuisine: 'tex-mex' }), ...many(11, 'k', { cuisine: 'korean' })],
  });
  const mex = cs.find((c) => c.id === 'cuisine-mexican');
  expect(mex?.entries).toHaveLength(12);
  expect(mex?.title).toBe('Mexican & Tex-Mex');
  expect(ids(cs)).not.toContain('cuisine-korean');
});

test('every cuisine with enough dishes gets its own row; smaller ones share their region', () => {
  const cs = buildCollections({
    ...base,
    recipes: [
      ...many(MIN_CUISINE, 'pe', { cuisine: 'peruvian' }),
      ...many(MIN_CUISINE, 'ht', { cuisine: 'haitian' }),
      // Too few for rows of their own, enough together: "Latin American".
      ...many(5, 'ec', { cuisine: 'ecuadorian' }),
      ...many(4, 'gt', { cuisine: 'guatemalan' }),
      ...many(3, 'la', { cuisine: 'latin american' }),
      // Too few, and nothing else in the region.
      ...many(3, 'jm', { cuisine: 'jamaican' }),
    ],
  });
  const cuisines = cs.filter((c) => c.id.startsWith('cuisine-'));
  expect(cuisines.map((c) => c.id).sort()).toEqual(['cuisine-haitian', 'cuisine-latin-american', 'cuisine-peruvian']);
  expect(cs.find((c) => c.id === 'cuisine-peruvian')).toMatchObject({ title: 'Peruvian', icon: '🇵🇪' });
  const latin = cs.find((c) => c.id === 'cuisine-latin-american')!;
  expect(latin.title).toBe('Latin American');
  expect(latin.entries).toHaveLength(12);
  // Peruvian dishes are in their own row, not the region's too.
  expect(latin.entries.some((e) => e.recipe.cuisine === 'peruvian')).toBe(false);
  expect(cuisines.flatMap((c) => c.entries).some((e) => e.recipe.cuisine === 'jamaican')).toBe(false);
});

test('a small cuisine joins its region when the region has a row of its own', () => {
  const cs = buildCollections({
    ...base,
    recipes: [...many(MIN_CUISINE, 'me', { cuisine: 'middle eastern' }), ...many(4, 'lb', { cuisine: 'lebanese' })],
  });
  const me = cs.find((c) => c.id === 'cuisine-middle-eastern')!;
  expect(me.title).toBe('Middle Eastern');
  expect(me.entries).toHaveLength(MIN_CUISINE + 4);
  expect(ids(cs)).not.toContain('cuisine-lebanese');
});

test('cuisine rows go biggest first, then by name', () => {
  const cs = buildCollections({
    ...base,
    recipes: [
      ...many(MIN_CUISINE, 'ht', { cuisine: 'haitian' }),
      ...many(MIN_CUISINE + 1, 'pe', { cuisine: 'peruvian' }),
      ...many(MIN_CUISINE, 'gt', { cuisine: 'guatemalan' }),
    ],
  });
  expect(cs.filter((c) => c.id.startsWith('cuisine-')).map((c) => c.title)).toEqual(['Peruvian', 'Guatemalan', 'Haitian']);
});

test('allergens are left out of every collection', () => {
  const nutty = many(MIN_COLLECTION, 'n', { minutes: 10, ingredients: [{ name: 'peanut butter', use: 'some' }] });
  const fine = many(MIN_COLLECTION, 'f', { minutes: 10 });
  const cs = buildCollections({ ...base, allergies: ['peanuts'], recipes: [...nutty, ...fine] });
  const quick = cs.find((c) => c.id === 'weeknight-20')!;
  expect(quick.entries.map((e) => e.recipe.id).every((id) => id.startsWith('f-'))).toBe(true);
  expect(cs.flatMap((c) => c.entries).some((e) => e.recipe.id.startsWith('n-'))).toBe(false);
});

test('built-in and saved recipes are included, not just the bank', () => {
  const saved = recipe('my-quick-eggs', { source: 'user', minutes: 5, ingredients: [{ name: 'egg', use: 'some' }] });
  const cs = buildCollections({ ...base, recipes: [saved, ...BUILTIN_RECIPES, ...many(MIN_COLLECTION, 'q', { minutes: 15 })] });
  const quick = cs.find((c) => c.id === 'weeknight-20')!;
  const sources = new Set(quick.entries.map((e) => e.recipe.source ?? 'builtin'));
  expect(sources.has('user')).toBe(true);
  expect(sources.has('builtin')).toBe(true);
});

test('counts what you can make now from My Food, and sorts by it', () => {
  const pasta = recipe('pasta', { minutes: 15, ingredients: [{ name: 'spaghetti', use: 'all' }, { name: 'parmesan', use: 'some' }] });
  const tacos = recipe('tacos', { minutes: 10, ingredients: [{ name: 'tortilla', use: 'all' }, { name: 'ground beef', use: 'all' }] });
  const rest = many(MIN_COLLECTION, 'x', { minutes: 5, ingredients: [{ name: 'lobster', use: 'all' }, { name: 'caviar', use: 'some' }] });
  const inventory = [item('spaghetti', 30), item('parmesan', 20), item('tortilla', 10)];
  const quick = buildCollections({ ...base, inventory, recipes: [...rest, tacos, pasta] }).find((c) => c.id === 'weeknight-20')!;
  expect(quick.canMakeNow).toBe(1);
  const sorted = sortEntries(quick.entries, 'can-make');
  expect(sorted[0].recipe.id).toBe('pasta');
  expect(sorted[1].recipe.id).toBe('tacos'); // one thing to buy
  expect(entryStatus(sorted[0])).toBe('You can make this now');
  expect(entryStatus(sorted[1])).toBe('Need ground beef');
  expect(sortEntries(quick.entries, 'quickest')[0].recipe.minutes).toBe(5);
  expect(sortEntries(quick.entries, 'az')[0].recipe.id).toBe('pasta');
  // Sorting doesn't change the collection itself.
  expect(quick.entries[0].recipe.id).toBe('x-0');
});

test("uses what's expiring is personal and comes first", () => {
  const spinach = many(3, 's', { ingredients: [{ name: 'spinach', use: 'all' }, { name: 'feta', use: 'some' }] });
  const none = buildCollections({ ...base, recipes: spinach });
  expect(ids(none)).not.toContain('expiring');
  const cs = buildCollections({ ...base, inventory: [item('spinach', 1)], recipes: spinach });
  expect(cs[0].id).toBe('expiring');
  expect(cs[0].entries[0].usesExpiring).toEqual(['spinach']);
  expect(cs[0].blurb).toContain('spinach');
});

test('new this week uses the bank timestamps, and skips a fresh full download', () => {
  const recipes = many(20, 'b', {});
  const recent = new Map(recipes.map((r, i) => [r.id, i < 8 ? '2026-12-10T00:00:00Z' : '2026-10-01T00:00:00Z']));
  expect(newBankIds(recent, TODAY).size).toBe(8);
  expect(ids(buildCollections({ ...base, recipes, bankUpdatedAt: recent }))).toContain('new');
  // Everything just arrived: nothing is really new.
  const all = new Map(recipes.map((r) => [r.id, '2026-12-13T00:00:00Z']));
  expect(newBankIds(all, TODAY).size).toBe(0);
  expect(newBankIds(undefined, TODAY).size).toBe(0);
});

test('cuisine ids are url-safe', () => {
  const cs = buildCollections({
    ...base,
    recipes: [...many(MIN_CUISINE, 'cr', { cuisine: 'Costa Rican' }), ...many(6, 'p', { cuisine: 'polish' }), ...many(6, 'h', { cuisine: 'hungarian' })],
  });
  expect(ids(cs)).toContain('cuisine-costa-rican');
  expect(ids(cs)).toContain('cuisine-central-eastern-european');
  expect(cs.find((c) => c.id === 'cuisine-central-eastern-european')?.title).toBe('Central & Eastern European');
});

test('every collection id is unique', () => {
  const cs = buildCollections({ ...base, recipes: BUILTIN_RECIPES });
  expect(new Set(ids(cs)).size).toBe(cs.length);
});

test('desserts and baking get their own collections, and search finds them', () => {

  const rule = (id: string) => RULES.find((r) => r.id === id)!.test;
  const sweet = (title: string, extra: Partial<Recipe> = {}) =>
    recipe(title, { title, ingredients: [{ name: 'butter', use: 'some' }], ...extra });
  expect(rule('dessert')(sweet('Fudgy brownies'))).toBe(true);
  expect(rule('cookies')(sweet('Fudgy brownies'))).toBe(true);
  expect(rule('cakes')(sweet('Lemon yogurt loaf cake'))).toBe(true);
  expect(rule('pies')(sweet('Apple crisp'))).toBe(true);
  expect(rule('breads')(sweet('Rosemary focaccia'))).toBe(true);
  expect(rule('baking')(sweet('Rosemary focaccia'))).toBe(true);
  expect(rule('dessert')(sweet('Rosemary focaccia'))).toBe(false);
  // Savory look-alikes stay dinners.
  expect(rule('pies')(recipe('Chicken pot pie'))).toBe(false);
  expect(rule('cakes')(recipe('Crab cakes'))).toBe(false);
  // "Under 500 calories" is for meals: a 220-kcal slice of banana bread isn't one.
  const kcal = { kcal: 220, protein: 3, carbs: 37, fat: 7 };
  expect(rule('under-500')(sweet('Banana bread', { nutrition: kcal }))).toBe(false);

  const desserts = [
    ...many(MIN_COLLECTION, 'brownies', { title: 'Fudgy brownies', ingredients: [{ name: 'cocoa powder', use: 'some' }] }),
    ...many(MIN_COLLECTION, 'cake', { title: 'Lemon loaf cake', ingredients: [{ name: 'lemon', use: 'all' }] }),
  ];
  const cs = buildCollections({ ...base, recipes: [...BUILTIN_RECIPES, ...desserts] });
  expect(ids(cs)).toEqual(expect.arrayContaining(['dessert', 'baking', 'cookies', 'cakes']));
  expect(ids(searchCollections(cs, 'dessert'))).toContain('dessert');
  expect(ids(searchCollections(cs, 'cookies'))).toEqual(['cookies']);
  expect(ids(searchCollections(cs, 'baking'))).toContain('baking');
});
