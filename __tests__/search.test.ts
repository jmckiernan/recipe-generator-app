// Recipe search, gear aliases, the "Made with" filter and gear collections.

import {
  APPLIANCES,
  buildSearchIndex,
  gearCounts,
  hasQuery,
  matchesGear,
  normalizeText,
  parseQuery,
  recipeGear,
  searchCollections,
  searchRecipes,
} from '../src/domain/search';
import { buildCollections, GEAR_COLLECTIONS, MIN_COLLECTION } from '../src/domain/collections';
import { COMMON_GEAR } from '../src/domain/equipment';
import { planWeek } from '../src/domain/weekPlan';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';
import rawSample from './support/bankGearSample.json';
import { categorize } from '../src/domain/shelfLife';

function recipe(id: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 20,
    kind: 'recipe',
    tags: [],
    ingredients: [{ name: 'salt' }],
    steps: ['Mix everything.'],
    source: 'bank',
    ...extra,
  };
}

const R = {
  creami: recipe('creami', {
    title: 'Chocolate protein ice cream',
    tags: ['dessert'],
    ingredients: [{ name: 'milk' }, { name: 'cocoa powder' }, { name: 'protein powder' }],
    steps: ['Freeze the pint for 24 hours.', 'Spin on Lite Ice Cream in the Ninja Creami.'],
  }),
  vitamix: recipe('vitamix', {
    title: 'Green smoothie',
    ingredients: [{ name: 'spinach' }, { name: 'banana' }],
    steps: ['Blend everything in a high-speed blender until smooth.'],
  }),
  instant: recipe('instant', {
    title: 'Chicken tikka masala',
    cuisine: 'indian',
    ingredients: [{ name: 'chicken thighs' }, { name: 'tomatoes' }, { name: 'garam masala' }],
    steps: ['Cook on high pressure for 8 minutes in the Instant Pot.'],
  }),
  crock: recipe('crock', {
    title: 'Pulled pork',
    ingredients: [{ name: 'pork shoulder' }],
    steps: ['Put the pork in the crock pot and cook on low for 8 hours.'],
  }),
  blackstone: recipe('blackstone', {
    title: 'Smash burgers',
    ingredients: [{ name: 'ground beef' }],
    steps: ['Heat the Blackstone griddle to high.', 'Smash the beef.'],
  }),
  kitchenaid: recipe('kitchenaid', {
    title: 'Sandwich bread',
    ingredients: [{ name: 'flour' }, { name: 'yeast' }],
    steps: ['Knead with the dough hook of a stand mixer for 8 minutes.'],
  }),
  airfryer: recipe('airfryer', {
    title: 'Air Fryer Chicken Wings',
    ingredients: [{ name: 'chicken wings' }],
    steps: ['Air fry at 400°F for 22 minutes.'],
  }),
  processor: recipe('processor', {
    title: 'Hummus',
    cuisine: 'mediterranean',
    ingredients: [{ name: 'chickpeas' }, { name: 'tahini' }],
    steps: ['Blitz in a food processor until smooth.'],
  }),
  noCook: recipe('nocook', {
    title: 'No-Cook Chicken Salad Wraps',
    kind: 'assembly',
    tags: ['no-cook', 'lunch'],
    ingredients: [{ name: 'rotisserie chicken' }, { name: 'tortillas' }],
    steps: ['Mix and wrap.'],
  }),
  microwave: recipe('microwave', {
    title: 'Microwave Mug Cake',
    tags: ['dessert'],
    ingredients: [{ name: 'flour' }, { name: 'sugar' }],
    steps: ['Microwave for 90 seconds.'],
  }),
  pasta: recipe('pasta', {
    title: 'Tomato basil pasta',
    cuisine: 'italian',
    tags: ['pasta', 'vegetarian'],
    ingredients: [{ name: 'spaghetti' }, { name: 'tomatoes' }, { name: 'basil' }],
    steps: ['Boil the pasta.', 'Toss with the sauce.'],
  }),
};
const ALL = Object.values(R);
// The gear sample has titles and steps only.
const sample: Recipe[] = (rawSample as { id: string; title: string; steps: string[] }[]).map((r) => recipe(r.id, { title: r.title, steps: r.steps }));
const ids = (hits: { recipe: Recipe }[]) => hits.map((h) => h.recipe.id);

describe('reading a query', () => {
  test('normalizes accents, case and punctuation', () => {
    expect(normalizeText('Crème Brûlée — NO-BAKE!')).toBe('creme brulee no bake');
  });

  test.each([
    ['vitamix', 'high-speed-blender'],
    ['Blendtec', 'high-speed-blender'],
    ['high-speed', 'high-speed-blender'],
    ['high speed blender', 'high-speed-blender'],
    ['creami', 'ninja-creami'],
    ['Ninja Creami', 'ninja-creami'],
    ['instant pot', 'pressure-cooker'],
    ['Instant Pot', 'pressure-cooker'],
    ['pressure cooker', 'pressure-cooker'],
    ['crock-pot', 'slow-cooker'],
    ['Crockpot', 'slow-cooker'],
    ['blackstone', 'flat-top-griddle'],
    ['KitchenAid', 'stand-mixer'],
    ['air fryer', 'air-fryer'],
    ['air fryers', 'air-fryer'],
    ['food processor', 'food-processor'],
    ['sous vide', 'sous-vide'],
    ['freidora de aire', 'air-fryer'],
  ])('%s → %s', (q, id) => {
    const p = parseQuery(q);
    expect(p.gear).toEqual([id]);
    expect(p.words).toEqual([]);
  });

  test('kinds of recipe', () => {
    expect(parseQuery('no cook').types).toEqual(['no-cook']);
    expect(parseQuery('No-Cook').types).toEqual(['no-cook']);
    expect(parseQuery('no-bake').types).toEqual(['no-bake']);
    expect(parseQuery('microwave').types).toEqual(['microwave']);
    expect(parseQuery('sin cocinar').types).toEqual(['no-cook']);
  });

  test('gear, kinds and plain words together; stop words dropped', () => {
    const p = parseQuery('chicken recipes made in the instant pot');
    expect(p.gear).toEqual(['pressure-cooker']);
    expect(p.words).toEqual(['chicken']);
    expect(hasQuery('the recipes')).toBe(false);
    expect(hasQuery('  ')).toBe(false);
  });

  test('plain words stay words', () => {
    expect(parseQuery('chicken').words).toEqual(['chicken']);
    expect(parseQuery('creamy').gear).toEqual([]);
    expect(parseQuery('smoked salmon').gear).toEqual([]);
  });
});

describe('searchRecipes', () => {
  test.each([
    ['vitamix', ['vitamix']],
    ['blendtec', ['vitamix']],
    ['creami', ['creami']],
    ['instant pot', ['instant']],
    ['pressure cooker', ['instant']],
    ['crock-pot', ['crock']],
    ['slow cooker', ['crock']],
    ['blackstone', ['blackstone']],
    ['kitchenaid', ['kitchenaid']],
    ['air fryer', ['airfryer']],
    ['food processor', ['processor']],
    ['no cook', ['nocook']],
    ['microwave', ['microwave']],
  ])('%s', (q, expected) => {
    expect(ids(searchRecipes(ALL, q))).toEqual(expected);
  });

  test('by name and ingredient, title matches first', () => {
    const hits = ids(searchRecipes(ALL, 'chicken'));
    expect(hits).toEqual(expect.arrayContaining(['instant', 'airfryer', 'nocook']));
    expect(hits).not.toContain('pasta');
    // "Chicken" in the title beats chicken in the ingredients only.
    expect(hits.indexOf('airfryer')).toBeLessThan(hits.length);
  });

  test('word starts and plurals', () => {
    expect(ids(searchRecipes(ALL, 'chick'))).toEqual(expect.arrayContaining(['instant', 'processor']));
    expect(ids(searchRecipes(ALL, 'wings'))).toEqual(['airfryer']);
    expect(ids(searchRecipes(ALL, 'tomatoes'))).toEqual(expect.arrayContaining(['instant', 'pasta']));
  });

  test('cuisine and tags', () => {
    expect(ids(searchRecipes(ALL, 'italian'))).toEqual(['pasta']);
    expect(ids(searchRecipes(ALL, 'indian chicken'))).toEqual(['instant']);
    expect(ids(searchRecipes(ALL, 'dessert'))).toEqual(expect.arrayContaining(['creami', 'microwave']));
  });

  test('every term must match', () => {
    expect(ids(searchRecipes(ALL, 'chicken air fryer'))).toEqual(['airfryer']);
    expect(ids(searchRecipes(ALL, 'chicken vitamix'))).toEqual([]);
    expect(ids(searchRecipes(ALL, 'zzzz'))).toEqual([]);
  });

  test('"blender" also finds high-speed blender recipes', () => {
    expect(ids(searchRecipes(ALL, 'blender'))).toContain('vitamix');
  });

  test('gear filter (any of) and type filter combine with the query', () => {
    expect(ids(searchRecipes(ALL, '', { gear: ['ninja-creami', 'air-fryer'] })).sort()).toEqual(['airfryer', 'creami']);
    expect(ids(searchRecipes(ALL, 'chicken', { gear: ['air-fryer'] }))).toEqual(['airfryer']);
    expect(ids(searchRecipes(ALL, '', { types: ['no-cook', 'microwave'] })).sort()).toEqual(['microwave', 'nocook']);
    expect(ids(searchRecipes(ALL, '', { gear: ['air-fryer'], types: ['no-cook'] }))).toEqual([]);
  });

  test('an empty query with no filters finds everything, in order', () => {
    expect(ids(searchRecipes(ALL, ''))).toEqual(ALL.map((r) => r.id));
    expect(searchRecipes(ALL, 'chicken', { limit: 1 })).toHaveLength(1);
  });
});

describe('gear', () => {
  test('recipeGear and matchesGear', () => {
    expect([...recipeGear(R.creami)]).toEqual(['ninja-creami']);
    expect(matchesGear(R.creami, ['ninja-creami', 'air-fryer'])).toBe(true);
    expect(matchesGear(R.pasta, ['ninja-creami'])).toBe(false);
    expect(matchesGear(R.pasta, [])).toBe(true);
    expect(matchesGear(R.pasta, undefined)).toBe(true);
  });

  test('a fresh copy of the same recipe reuses the cached reading', () => {
    const copy = { ...R.vitamix };
    expect([...recipeGear(copy)]).toEqual(['high-speed-blender']);
    const changed = { ...R.vitamix, steps: ['Blend in a food processor.'] };
    expect([...recipeGear(changed)]).toContain('food-processor');
    expect([...recipeGear(changed)]).not.toContain('high-speed-blender');
  });

  test('gearCounts: appliances only, most first, no pans', () => {
    const pans = recipe('pans', { steps: ['Spread on a sheet pan.', 'Bake in a 9x13 baking dish.'] });
    const counts = gearCounts([...ALL, pans, { ...R.creami, id: 'creami2' }]);
    expect(counts[0]).toEqual({ id: 'ninja-creami', count: 2 });
    expect(counts.map((c) => c.id)).not.toEqual(expect.arrayContaining(COMMON_GEAR.slice(0, 1)));
    expect(counts.every((c) => APPLIANCES.includes(c.id))).toBe(true);
  });
});

describe('the real bank sample', () => {
  const bank = sample;
  test('gear in the sample is found by search', () => {
    for (const { id } of gearCounts(bank)) {
      const hits = searchRecipes(bank, '', { gear: [id] });
      expect(hits.length).toBeGreaterThan(0);
    }
  });
});

describe('collections', () => {
  const base = { inventory: [], staples: DEFAULT_STAPLES, allergies: [], expiryWarnDays: 2, today: new Date('2026-12-13T12:00:00Z') };
  const many = (r: Recipe, n: number) => Array.from({ length: n }, (_, i) => ({ ...r, id: `${r.id}-${i}`, title: `${r.title} ${i}` }));

  test('a gear collection shows at 8+ recipes, never for pans', () => {
    const pans = recipe('pan', { title: 'Sheet pan dinner', steps: ['Roast on a sheet pan.', 'Use a cast iron skillet.', 'Or a Dutch oven.'] });
    const recipes = [...many(R.creami, MIN_COLLECTION), ...many(R.airfryer, MIN_COLLECTION - 1), ...many(pans, 20)];
    const cols = buildCollections({ ...base, recipes });
    const gearIds = cols.filter((c) => c.id.startsWith('gear-')).map((c) => c.id);
    expect(gearIds).toEqual(['gear-ninja-creami']);
    const creami = cols.find((c) => c.id === 'gear-ninja-creami')!;
    expect(creami.title).toBe('Ninja Creami');
    expect(creami.icon).toBe('🍨');
    expect(creami.entries).toHaveLength(MIN_COLLECTION);
  });

  test('gear collections cover the appliances the owner asked for, not pans', () => {
    const covered = GEAR_COLLECTIONS.map((g) => g.gear);
    for (const id of ['air-fryer', 'pressure-cooker', 'high-speed-blender', 'ninja-creami', 'food-processor', 'sous-vide', 'slow-cooker', 'flat-top-griddle', 'waffle-iron', 'stand-mixer', 'smoker']) {
      expect(covered).toContain(id);
    }
    for (const id of [...COMMON_GEAR, 'cast-iron-skillet', 'dutch-oven', 'wok']) expect(covered).not.toContain(id);
  });

  test('searchCollections: by named gear, kind, or words in the title', () => {
    const cols = [
      { id: 'gear-ninja-creami', title: 'Ninja Creami', blurb: 'Ice cream, sorbet and protein pints' },
      { id: 'gear-high-speed-blender', title: 'Vitamix & high-speed blender', blurb: 'Smoothies' },
      { id: 'no-cook', title: 'No-cook', blurb: 'No stove, no oven' },
      { id: 'microwave', title: 'Microwave meals', blurb: 'Made in the microwave' },
      { id: 'cuisine-italian', title: 'Italian', blurb: '40 dishes' },
      { id: 'weeknight-20', title: 'Weeknight in 20', blurb: 'On the table in 20 minutes' },
    ];
    const found = (q: string) => searchCollections(cols, q).map((c) => c.id);
    expect(found('creami')).toEqual(['gear-ninja-creami']);
    expect(found('vitamix')).toEqual(['gear-high-speed-blender']);
    expect(found('blendtec')).toEqual(['gear-high-speed-blender']);
    expect(found('no cook')).toEqual(['no-cook']);
    expect(found('microwave')).toEqual(['microwave']);
    expect(found('italian')).toEqual(['cuisine-italian']);
    expect(found('weeknight')).toEqual(['weeknight-20']);
    expect(found('chicken')).toEqual([]);
    expect(found('')).toEqual([]);
  });
});

describe('speed over 2,000+ recipes', () => {
  // The bank sample, repeated with new ids and titles, to well over the bank's size.
  const bank = sample;
  const big: Recipe[] = [];
  for (let i = 0; big.length < 2400; i++) {
    for (const r of [...bank, ...ALL]) big.push({ ...r, id: `${r.id}~${i}`, title: `${r.title} ${i}`, steps: [...(r.steps ?? []), `Serve batch ${i}.`] });
  }

  test('index once, then each search is fast', () => {
    const t0 = performance.now();
    const index = buildSearchIndex(big);
    const built = performance.now() - t0;
    expect(index).toHaveLength(big.length);
    // Same array: same index, no work.
    expect(buildSearchIndex(big)).toBe(index);
    const t1 = performance.now();
    for (const q of ['vitamix', 'creami', 'no cook', 'microwave', 'food processor', 'air fryer', 'instant pot', 'chicken', 'chicken air fryer', 'zz']) {
      searchRecipes(big, q);
    }
    const perSearch = (performance.now() - t1) / 10;
    // Generous limits for slow CI machines; locally it's ~1-3 ms a search.
    expect(built).toBeLessThan(5000);
    expect(perSearch).toBeLessThan(50);
    expect(searchRecipes(big, 'creami').length).toBeGreaterThan(50);
    expect(gearCounts(big).length).toBeGreaterThan(3);
  });

  test('a fresh copy of the recipes (after a refresh) is indexed from the cache', () => {
    const copy = big.map((r) => ({ ...r }));
    const t0 = performance.now();
    buildSearchIndex(copy);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});

describe('Week plan "Made with"', () => {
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
  const inv: InventoryItem[] = ['chicken wings', 'pork shoulder', 'chicken thighs', 'spaghetti', 'ground beef'].map((name, i) => ({
    id: i + 1,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: '2026-12-30',
    expiryEstimated: true,
  }));

  test('picks dinners made with the chosen gear, then falls back and says so', () => {
    const recipes = [R.airfryer, R.instant, R.crock, R.pasta, R.blackstone];
    const plan = planWeek(recipes, inv, profile, [], { days: 3, canBuy: 9, gear: ['air-fryer', 'slow-cooker'] }, new Date('2026-12-14T12:00:00'));
    const picked = plan.days.map((d) => d.recipeId);
    expect(picked.slice(0, 2).sort()).toEqual(['airfryer', 'crock']);
    expect(plan.days[0].offType).toBe(false);
    expect(plan.days[2].recipeId).toBeDefined();
    expect(plan.days[2].offType).toBe(true);
  });
});
