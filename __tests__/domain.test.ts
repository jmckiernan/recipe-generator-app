import { parseQuickAdd } from '../src/domain/quickAdd';
import { categorize, daysUntil, estimateExpiry, shouldSuggestFreezing } from '../src/domain/shelfLife';
import { changesForCooking, itemMatches, totalAmount, amountAfterUse } from '../src/domain/inventory';
import { countedIngredients, expiringItems, suggest, unlockSuggestions } from '../src/domain/matcher';
import { adjacentSuggestions, buildTaste, violatesAllergies } from '../src/domain/taste';
import { ingredientIs, ingredientMatches, staplesCover } from '../src/domain/normalize';
import { swapsListedFor } from '../src/domain/swaps';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';

const TODAY = new Date('2026-11-07T12:00:00');

let nextId = 1;
function item(name: string, daysLeft: number, extra: Partial<InventoryItem> = {}): InventoryItem {
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-11-01',
    expiresAt: addDays(daysLeft),
    expiryEstimated: true,
    ...extra,
  };
}
function addDays(n: number): string {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
}

const profile: Profile = {
  likes: [],
  dislikes: [],
  allergies: [],
  staples: DEFAULT_STAPLES,
  favoriteRestaurants: [],
  favoriteSites: [], favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
};

describe('quick add parser', () => {
  it('parses counts, halves, and containers', () => {
    const out = parseQuickAdd('2 onions, milk, half a bag of spinach and a dozen eggs');
    expect(out).toEqual([
      { name: 'onion', count: 2, qtyLevel: 'full' },
      { name: 'milk', count: 1, qtyLevel: 'full' },
      { name: 'spinach', count: 1, qtyLevel: 'half' },
      { name: 'egg', count: 12, qtyLevel: 'full' },
    ]);
  });
  it('handles number words and newlines', () => {
    expect(parseQuickAdd('three tomatoes\nchicken thighs')).toEqual([
      { name: 'tomato', count: 3, qtyLevel: 'full' },
      { name: 'chicken thigh', count: 1, qtyLevel: 'full' },
    ]);
  });
  // The shopping list's add box reads with it too.
  it.each(['half and half', 'half & half', 'half-and-half', 'Half & Half', "half 'n' half"])('keeps %s as one food, half and half', (text) => {
    expect(parseQuickAdd(text)).toEqual([{ name: 'half and half', count: 1, qtyLevel: 'full' }]);
  });
  it('reads half and half among other foods, with counts and amounts', () => {
    expect(parseQuickAdd('half and half, coffee')).toEqual([
      { name: 'half and half', count: 1, qtyLevel: 'full' },
      { name: 'coffee', count: 1, qtyLevel: 'full' },
    ]);
    expect(parseQuickAdd('2 cartons of half-and-half and a dozen eggs')).toEqual([
      { name: 'half and half', count: 2, qtyLevel: 'full' },
      { name: 'egg', count: 12, qtyLevel: 'full' },
    ]);
    // "Half a" is still how much is left.
    expect(parseQuickAdd('half a carton of half & half')).toEqual([{ name: 'half and half', count: 1, qtyLevel: 'half' }]);
  });
  it('still splits other foods on "and"', () => {
    expect(parseQuickAdd('milk and eggs').map((e) => e.name)).toEqual(['milk', 'egg']);
    expect(parseQuickAdd('half a bag of spinach and half a carton of milk')).toEqual([
      { name: 'spinach', count: 1, qtyLevel: 'half' },
      { name: 'milk', count: 1, qtyLevel: 'half' },
    ]);
    // Foods that go together, but are two foods.
    expect(parseQuickAdd('salt and pepper').map((e) => e.name)).toEqual(['salt', 'pepper']);
    expect(parseQuickAdd('salt and pepper and chips').map((e) => e.name)).toEqual(['salt', 'pepper', 'chip']);
    expect(parseQuickAdd('bread and butter').map((e) => e.name)).toEqual(['bread', 'butter']);
    expect(parseQuickAdd('sour cream and onions').map((e) => e.name)).toEqual(['sour cream', 'onion']);
    expect(parseQuickAdd('chips and salsa').map((e) => e.name)).toEqual(['chip', 'salsa']);
  });
  it.each(['mac and cheese', 'Mac & Cheese', 'mac-and-cheese', "mac 'n' cheese", 'mac n cheese'])('keeps %s as one food, mac and cheese', (text) => {
    expect(parseQuickAdd(text)).toEqual([{ name: 'mac and cheese', count: 1, qtyLevel: 'full' }]);
  });
  it.each([
    ['macaroni and cheese', 'macaroni and cheese'],
    ['salt and vinegar chips', 'salt and vinegar chip'],
    ['salt & vinegar kettle chips', 'salt and vinegar kettle chip'],
    ['salt and pepper chips', 'salt and pepper chip'],
    ['sour cream and onion chips', 'sour cream and onion chip'],
    ['sour cream & onion dip', 'sour cream and onion dip'],
    ['cheddar and sour cream chips', 'cheddar and sour cream chip'],
    ['cookies and cream ice cream', 'cookies and cream ice cream'],
    ['bread and butter pickles', 'bread and butter pickle'],
    ['sweet-and-sour sauce', 'sweet and sour sauce'],
  ])('keeps %s as one food', (text, name) => {
    expect(parseQuickAdd(text)).toEqual([{ name, count: 1, qtyLevel: 'full' }]);
  });
  it('reads foods with "and" in their names among other foods', () => {
    expect(parseQuickAdd('2 boxes of mac and cheese and milk')).toEqual([
      { name: 'mac and cheese', count: 2, qtyLevel: 'full' },
      { name: 'milk', count: 1, qtyLevel: 'full' },
    ]);
    expect(parseQuickAdd('Half & Half, salt and vinegar chips and eggs').map((e) => e.name)).toEqual([
      'half and half',
      'salt and vinegar chip',
      'egg',
    ]);
  });
  // A half gallon is the size of the carton or jug, not how much is left.
  it.each(['half gallon of milk', 'a half gallon of milk', 'half-gallon of milk', 'half a gallon of milk', '1/2 gallon of milk', '½ gal milk', 'milk half gallon'])(
    '%s is milk, full',
    (text) => {
      expect(parseQuickAdd(text)).toEqual([{ name: 'milk', count: 1, qtyLevel: 'full', size: 'half gallon' }]);
    },
  );
  it('counts half gallons, and still reads half of one', () => {
    expect(parseQuickAdd('2 half gallons of milk')).toEqual([{ name: 'milk', count: 2, qtyLevel: 'full', size: 'half gallon' }]);
    expect(parseQuickAdd('half gallon half and half, eggs')).toEqual([
      { name: 'half and half', count: 1, qtyLevel: 'full', size: 'half gallon' },
      { name: 'egg', count: 1, qtyLevel: 'full' },
    ]);
    expect(parseQuickAdd('half of a half gallon of milk')).toEqual([{ name: 'milk', count: 1, qtyLevel: 'half', size: 'half gallon' }]);
    expect(parseQuickAdd('half a carton of milk')).toEqual([{ name: 'milk', count: 1, qtyLevel: 'half' }]);
  });
});

describe('shelf life', () => {
  it('categorizes common foods', () => {
    expect(categorize('chicken thigh')).toBe('poultry');
    expect(categorize('turkey')).toBe('deli');
    expect(categorize('cheddar cheese')).toBe('cheese');
    expect(categorize('spinach')).toBe('leafy');
    expect(categorize('onion')).toBe('hardy_produce');
  });
  it('estimates expiry and freezer extends it', () => {
    expect(estimateExpiry('poultry', 'fridge', '2026-11-07')).toBe('2026-11-09');
    expect(daysUntil(estimateExpiry('poultry', 'freezer', '2026-11-07'), TODAY)).toBeGreaterThan(200);
  });
  it('suggests freezing meat that is about to expire, not lettuce', () => {
    expect(shouldSuggestFreezing('poultry', 'fridge', addDays(1), 2, TODAY)).toBe(true);
    expect(shouldSuggestFreezing('leafy', 'fridge', addDays(1), 2, TODAY)).toBe(false);
  });
});

describe('partial quantities (half an onion)', () => {
  it('cooking a recipe that uses half an onion leaves half', () => {
    const onion = item('onion', 10);
    const recipe: Recipe = {
      id: 'x', title: 'x', kind: 'recipe', minutes: 10, tags: [],
      ingredients: [{ name: 'onion', use: 'half' }, { name: 'salt', use: 'some' }],
      steps: [],
    };
    const changes = changesForCooking([onion], recipe, DEFAULT_STAPLES, TODAY);
    expect(changes).toEqual([{ id: onion.id, kind: 'update', name: 'onion', count: 1, qtyLevel: 'half' }]);
  });
  it('using all of the last unit removes the item', () => {
    const onion = item('onion', 10, { qtyLevel: 'half' });
    expect(amountAfterUse(onion, 'half')).toEqual({ id: onion.id, kind: 'remove', name: 'onion' });
  });
  it('3 onions minus half = 2 + half', () => {
    const onion = item('onion', 10, { count: 3 });
    expect(totalAmount(onion)).toBe(3);
    expect(amountAfterUse(onion, 'half')).toMatchObject({ count: 3, qtyLevel: 'half' });
  });
  it('does not cook with expired food', () => {
    const old = item('chicken', -1);
    const recipe = BUILTIN_RECIPES.find((r) => r.id === 'chicken-stir-fry')!;
    expect(changesForCooking([old], recipe, DEFAULT_STAPLES, TODAY)).toEqual([]);
  });
});

describe('matcher', () => {
  const fridge = [
    item('bread', 5),
    item('turkey', 1),
    item('lettuce', 3),
    item('egg', 20, { count: 6 }),
    item('spinach', 1, { qtyLevel: 'half' }),
    item('cheddar cheese', 15),
  ];

  it('staples do not count toward ingredient limits', () => {
    const gc = BUILTIN_RECIPES.find((r) => r.id === 'grilled-cheese')!;
    expect(countedIngredients(gc, DEFAULT_STAPLES)).toEqual(['bread', 'cheese']);
  });

  it('ranks recipes using expiring food first', () => {
    const s = suggest(BUILTIN_RECIPES, fridge, profile, [], { canBuy: 0 }, TODAY);
    expect(s.length).toBeGreaterThan(0);
    const top = s.slice(0, 2).map((x) => x.recipe.id);
    // Turkey (1 day) and half bag of spinach (1 day) are the urgent items.
    expect(top.some((id) => id === 'turkey-sandwich' || id === 'scrambled-eggs-spinach')).toBe(true);
    expect(s.every((x) => x.missing.length === 0)).toBe(true);
  });

  it('respects the 2-ingredient filter', () => {
    const s = suggest(BUILTIN_RECIPES, fridge, profile, [], { canBuy: 0, maxIngredients: 2 }, TODAY);
    for (const x of s) expect(countedIngredients(x.recipe, DEFAULT_STAPLES).length).toBeLessThanOrEqual(2);
  });

  it('respects the time filter', () => {
    const s = suggest(BUILTIN_RECIPES, fridge, profile, [], { canBuy: 3, maxMinutes: 10 }, TODAY);
    for (const x of s) expect(x.recipe.minutes).toBeLessThanOrEqual(10);
  });

  it('allows buying N missing ingredients', () => {
    const none = suggest(BUILTIN_RECIPES, fridge, profile, [], { canBuy: 0 }, TODAY);
    const two = suggest(BUILTIN_RECIPES, fridge, profile, [], { canBuy: 2 }, TODAY);
    expect(two.length).toBeGreaterThan(none.length);
    expect(two.every((x) => x.missing.length <= 2)).toBe(true);
  });

  it('never suggests allergens, even with matching inventory', () => {
    const p = { ...profile, allergies: ['dairy', 'gluten'] };
    const s = suggest(BUILTIN_RECIPES, fridge, p, [], { canBuy: 3 }, TODAY);
    for (const x of s) expect(violatesAllergies(x.recipe, ['dairy', 'gluten'])).toBe(false);
    expect(s.find((x) => x.recipe.id === 'grilled-cheese')).toBeUndefined();
    expect(s.find((x) => x.recipe.id === 'turkey-sandwich')).toBeUndefined();
  });

  it('lists expiring items within the warning window', () => {
    expect(expiringItems(fridge, 2, TODAY).map((i) => i.name).sort()).toEqual(['spinach', 'turkey']);
  });

  it('suggests ingredients that unlock recipes', () => {
    const u = unlockSuggestions(BUILTIN_RECIPES, fridge, profile, TODAY);
    expect(u.length).toBeGreaterThan(0);
    expect(u[0].unlocks.length).toBeGreaterThanOrEqual(u[u.length - 1].unlocks.length);
  });
});

describe('taste', () => {
  it('likes onions → suggests shallots with a reason', () => {
    const t = buildTaste({ ...profile, likes: ['onion'] }, []);
    const adj = adjacentSuggestions(t, []);
    expect(adj[0]).toMatchObject({ name: 'shallot', because: 'onion' });
  });
  it('a like named like a built-in ("constructors", "__proto__") suggests nothing and does not throw', () => {
    for (const like of ['constructor', 'constructors', '__proto__', 'toString', 'valueOf']) {
      const t = buildTaste({ ...profile, likes: [like, 'onion'] }, []);
      expect([like, adjacentSuggestions(t, []).map((a) => a.name)]).toEqual([like, expect.arrayContaining(['shallot'])]);
    }
  });
  it('ratings shift the score', () => {
    const t = buildTaste(profile, [{ recipeId: 'a', stars: 5, tags: ['mexican'], ingredients: ['tortilla'] }]);
    expect(t.tag.get('mexican')).toBe(2);
  });
  it('matches names loosely', () => {
    expect(ingredientMatches('red onion', 'onion')).toBe(true);
    expect(ingredientMatches('cheddar cheese', 'cheese')).toBe(true);
    expect(ingredientMatches('chicken thigh', 'chicken')).toBe(true);
    expect(ingredientMatches('onion', 'green onion')).toBe(false);
  });
});

describe('compound ingredient names', () => {
  it('does not confuse compounds with their last word', () => {
    expect(ingredientMatches('peanut butter', 'butter')).toBe(false);
    expect(ingredientMatches('garlic powder', 'garlic')).toBe(false);
    expect(ingredientMatches('bell pepper', 'pepper')).toBe(false);
    expect(ingredientMatches('green bell pepper', 'bell pepper')).toBe(true);
    expect(ingredientMatches('sweet potato', 'potato')).toBe(false);
  });
  it('a name ending in a compound is that compound', () => {
    // Words in front don't make it the last word's food again.
    expect(ingredientMatches('butter', 'creamy peanut butter')).toBe(false);
    expect(ingredientMatches('creamy peanut butter', 'butter')).toBe(false);
    expect(ingredientMatches('cream', 'coffee ice cream')).toBe(false);
    expect(ingredientMatches('milk', 'canned coconut milk')).toBe(false);
    expect(ingredientMatches('pepper', 'green bell pepper')).toBe(false);
    // The compound covers its more specific kinds, and they cover it.
    expect(ingredientMatches('peanut butter', 'creamy peanut butter')).toBe(true);
    expect(ingredientMatches('chicken broth', 'low-sodium chicken broth')).toBe(true);
    expect(ingredientMatches('bell pepper', 'green bell pepper')).toBe(true);
    expect(ingredientMatches('green bell pepper', 'bell pepper')).toBe(true);
  });
  it('products named after a pantry food are their own food', () => {
    for (const [have, recipe] of [['milk', 'sweetened condensed milk'], ['milk', 'evaporated milk'], ['sugar', 'powdered sugar'], ['sugar', 'brown sugar'], ['sugar', 'cinnamon sugar'], ['flour', 'self-rising flour'], ['flour', 'almond flour'], ['honey', 'hot honey'], ['butter', 'cookie butter'], ['cheese', 'cottage cheese'], ['mustard', 'honey mustard'], ['rice flour', 'glutinous rice flour'], ['sesame oil', 'oil'], ['canned butter beans', 'butter']]) {
      expect([have, recipe, ingredientMatches(have, recipe)]).toEqual([have, recipe, false]);
    }
    expect(ingredientMatches('sesame oil', 'toasted sesame oil')).toBe(true);
    // Goat cheese is its own cheese: a block of cheddar doesn't stand in for it.
    expect(ingredientMatches('cheese', 'goat cheese')).toBe(false);
    expect(ingredientMatches('rice', 'jasmine rice')).toBe(true);
  });
  it('a food named after another food is not it', () => {
    for (const [have, recipe] of [['lemon curd', 'lemon'], ['corn tortillas', 'corn'], ['flour tortillas', 'flour'], ['egg noodles', 'eggs'], ['potato chips', 'potatoes'], ['butter lettuce', 'butter'], ['banana peppers', 'banana'], ['spaghetti squash', 'spaghetti'], ['garlic and herb cheese spread', 'garlic'], ['Boursin', 'cheese'], ['shrimp paste', 'shrimp'], ['red pepper paste', 'pepper'], ['lime leaves', 'lime'], ['chicken gyoza', 'chicken'], ['apple juice', 'apples']]) {
      expect([have, recipe, ingredientMatches(have, recipe)]).toEqual([have, recipe, false]);
    }
  });
  it('a cut, part, form or kind of a food is that food', () => {
    for (const [have, recipe] of [['chicken thighs', 'chicken'], ['pork chops', 'pork'], ['garlic cloves', 'garlic'], ['garlic paste', 'garlic'], ['broccoli crowns', 'broccoli'], ['mint leaves', 'mint'], ['parmesan cheese', 'parmesan'], ['shredded cheddar cheese', 'cheddar'], ['penne pasta', 'penne'], ['cayenne pepper', 'cayenne'], ['romaine lettuce', 'romaine'], ['udon noodles', 'udon'], ['vanilla extract', 'vanilla'], ['cheddar cheese', 'cheese']]) {
      expect([have, recipe, ingredientMatches(have, recipe)]).toEqual([have, recipe, true]);
    }
  });
  it('a whole chicken is not its parts', () => {
    expect(ingredientMatches('chicken thighs', 'whole chicken')).toBe(false);
    expect(ingredientMatches('chicken breast', 'whole chicken')).toBe(false);
    expect(ingredientMatches('chicken', 'whole chicken')).toBe(true);
    expect(ingredientMatches('whole chicken', 'chicken')).toBe(true);
    expect(ingredientMatches('whole milk', 'milk')).toBe(true);
  });
  it('fresh garlic and bell peppers are not treated as staples', () => {
    const stir = BUILTIN_RECIPES.find((r) => r.id === 'chicken-stir-fry')!;
    expect(countedIngredients(stir, DEFAULT_STAPLES)).toContain('bell pepper');
    const shrimp = BUILTIN_RECIPES.find((r) => r.id === 'garlic-butter-shrimp')!;
    expect(countedIngredients(shrimp, DEFAULT_STAPLES)).toEqual(['shrimp', 'garlic']);
  });
});

describe('a whole food covers its parts and forms', () => {
  it('covers cloves, juice, zest, leaves, florets and "<cheese> cheese"', () => {
    for (const [have, recipe] of [['garlic', 'garlic cloves'], ['garlic', 'garlic heads'], ['head of garlic', 'garlic cloves'], ['lemon', 'lemon juice'], ['lemons', 'fresh lemon juice'], ['lemon', 'lemon zest'], ['lemon', 'lemon wedges'], ['meyer lemon', 'lemon juice'], ['lime', 'lime zest'], ['lime', 'lime juice'], ['orange', 'orange juice'], ['parmesan', 'parmesan cheese'], ['grated parmesan', 'parmesan cheese'], ['cheddar', 'shredded cheddar cheese'], ['monterey jack', 'monterey jack cheese'], ['feta', 'crumbled feta cheese'], ['basil', 'basil leaves'], ['thyme', 'thyme sprigs'], ['fresh mint', 'mint leaves'], ['cilantro', 'cilantro sprigs'], ['celery', 'celery stalks'], ['broccoli', 'broccoli florets'], ['romaine', 'romaine hearts'], ['penne', 'penne pasta'], ['eggs', 'egg yolks'], ['ajo', 'garlic cloves'], ['albahaca', 'basil leaves']]) {
      expect([have, recipe, ingredientMatches(have, recipe)]).toEqual([have, recipe, true]);
    }
  });
  it('one way: the part is the whole food, the whole food is not the part', () => {
    expect(ingredientMatches('garlic cloves', 'garlic')).toBe(true);
    expect(ingredientIs('garlic cloves', 'garlic')).toBe(true);
    expect(ingredientIs('garlic', 'garlic cloves')).toBe(false);
    // A recipe's lemon is mostly there for its juice, so bottled lemon juice covers it; it
    // gives no zest, wedges or slices, though.
    expect(ingredientMatches('lemon juice', 'lemon')).toBe(true);
    expect(ingredientMatches('lemon juice', 'lemon zest')).toBe(false);
    // Only eggs as they are give yolks.
    expect(ingredientMatches('hard-boiled eggs', 'egg yolks')).toBe(false);
    expect(ingredientMatches('liquid egg whites', 'egg yolks')).toBe(false);
  });
  it('meat does not promise a cut', () => {
    // A judgment call: "chicken" in My Food doesn't say which cut you have. Thighs still count as chicken.
    for (const [have, recipe] of [['chicken', 'chicken thighs'], ['chicken', 'chicken breasts'], ['chicken', 'chicken wings'], ['pork', 'pork chops'], ['beef', 'beef short ribs'], ['salmon', 'salmon fillets'], ['turkey', 'turkey breast']]) {
      expect([have, recipe, ingredientMatches(have, recipe)]).toEqual([have, recipe, false]);
    }
  });
  it('does not cover a product made from it', () => {
    for (const [have, recipe] of [['garlic', 'garlic powder'], ['garlic', 'garlic salt'], ['garlic', 'garlic bread'], ['garlic', 'chili garlic sauce'], ['ajo', 'garlic powder'], ['lemon', 'lemon curd'], ['lemon', 'lemon pepper'], ['lemon', 'lemon extract'], ['lime', 'lime leaves'], ['lime', 'kaffir lime leaves'], ['orange', 'orange marmalade'], ['potato', 'potato chips'], ['potatoes', 'potato starch'], ['apples', 'apple juice'], ['pineapple', 'pineapple juice'], ['tomato', 'tomato paste'], ['corn', 'corn tortillas'], ['basil', 'basil pesto'], ['parmesan', 'parmesan crisps'], ['artichoke', 'artichoke hearts'], ['chicken', 'chicken broth'], ['eggs', 'egg noodles'], ['goat', 'goat cheese'], ['cream', 'cream cheese'], ['coriander', 'coriander leaves'], ['lemon', 'lime juice']]) {
      expect([have, recipe, ingredientMatches(have, recipe)]).toEqual([have, recipe, false]);
    }
  });
  it('counts lemons for lemon juice, though bottled juice is filed with condiments', () => {
    expect(itemMatches({ name: 'lemons' }, 'fresh lemon juice')).toBe(true);
    expect(itemMatches({ name: 'orange' }, 'orange juice')).toBe(true);
    expect(itemMatches({ name: 'lemon juice', group: 'condiments' }, 'lemon juice')).toBe(true);
    expect(itemMatches({ name: 'lemon' }, 'lemon curd')).toBe(false);
  });
  it('cooking a recipe with the part uses up the whole food', () => {
    const garlic = item('garlic', 20);
    const lemons = item('lemon', 10, { count: 2 });
    const recipe: Recipe = {
      id: 'x', title: 'x', kind: 'recipe', minutes: 10, tags: [],
      ingredients: [{ name: 'garlic cloves', use: 'half' }, { name: 'lemon juice', use: 'all' }],
      steps: [],
    };
    expect(changesForCooking([garlic, lemons], recipe, DEFAULT_STAPLES, TODAY)).toEqual([
      { id: garlic.id, kind: 'update', name: 'garlic', count: 1, qtyLevel: 'half' },
      { id: lemons.id, kind: 'update', name: 'lemon', count: 1, qtyLevel: 'full' },
    ]);
  });
  it('keeps the swaps for lemon juice to lemon juice', () => {
    // A recipe's whole lemon isn't offered vinegar.
    expect(swapsListedFor('lemon').map((s) => s.id)).not.toContain('lemon-juice-vinegar');
    expect(swapsListedFor('lemon juice').map((s) => s.id)).toContain('lemon-juice-vinegar');
  });
});

describe('a food named with its kind word', () => {
  it('is the same food with or without the kind word, both ways', () => {
    for (const [a, b] of [['vanilla', 'vanilla extract'], ['vanilla', 'pure vanilla extract'], ['worcestershire', 'worcestershire sauce'], ['panko', 'panko breadcrumbs'], ['marinara', 'jarred marinara sauce'], ['hoisin', 'hoisin sauce'], ['romaine', 'romaine lettuce'], ['cayenne', 'cayenne pepper'], ['jalapeños', 'jalapeno peppers'], ['pita', 'pita bread'], ['sourdough', 'sourdough bread'], ['brioche', 'brioche loaf'], ['ranch', 'ranch dressing'], ['graham', 'graham crackers'], ['udon', 'udon noodles'], ['pecorino', 'pecorino romano']]) {
      expect([a, b, ingredientMatches(a, b), ingredientMatches(b, a)]).toEqual([a, b, true, true]);
    }
    expect(ingredientIs('cayenne', 'cayenne pepper')).toBe(true);
    expect(itemMatches({ name: 'worcestershire' }, 'worcestershire sauce')).toBe(true);
    expect(itemMatches({ name: 'vanilla' }, 'pure vanilla extract')).toBe(true);
  });
  it('a bare name does not promise a shape: buns, rolls and beans stay one way', () => {
    // A judgment call: "brioche" may be a loaf and "vanilla" the extract. Brioche buns are still brioche.
    for (const [a, b] of [['brioche', 'brioche buns'], ['ciabatta', 'ciabatta rolls'], ['vanilla', 'vanilla beans']]) {
      expect([a, b, ingredientMatches(a, b), ingredientMatches(b, a)]).toEqual([a, b, false, true]);
    }
  });
  it('does not cover another food named after it', () => {
    for (const [have, recipe] of [['banana', 'banana peppers'], ['butter', 'butter lettuce'], ['vanilla', 'vanilla ice cream'], ['ranch', 'ranch seasoning'], ['teriyaki', 'teriyaki chicken'], ['pita', 'pita chips'], ['sourdough', 'sourdough starter'], ['graham', 'graham flour'], ['serrano ham', 'serrano peppers'], ['jamon serrano', 'serrano peppers'], ['jamón serrano', 'serrano peppers']]) {
      expect([have, recipe, ingredientMatches(have, recipe)]).toEqual([have, recipe, false]);
    }
  });
});

describe('staples', () => {
  const covered = (name: string, staples = DEFAULT_STAPLES) => staplesCover(staples, name);

  it('cover the same food and its everyday kinds', () => {
    for (const name of ['butter', 'unsalted butter', 'butter, softened', 'all-purpose flour', 'flour, plus more for dusting', 'granulated sugar', 'white vinegar', 'distilled white vinegar', 'black pepper', 'freshly ground black pepper', 'kosher salt', 'flaky sea salt', 'warm water', 'reserved pasta water', 'extra-virgin olive oil', 'oil', 'low-sodium soy sauce', 'crushed red pepper flakes']) {
      expect([name, covered(name)]).toEqual([name, true]);
    }
  });

  it('do not cover a different food that shares a word', () => {
    for (const name of ['peanut butter', 'creamy peanut butter', 'cookie butter', 'butter lettuce', 'canned butter beans', 'almond flour', 'self-rising flour', 'flour tortillas', 'green bell pepper', 'shishito peppers', 'cayenne pepper', 'roasted red peppers', 'hot pepper jelly', 'brown sugar', 'powdered sugar', 'cinnamon sugar', 'sugar snap peas', 'balsamic vinegar', 'apple cider vinegar', 'coconut water', 'water chestnuts', 'garlic and herb cheese spread']) {
      expect([name, covered(name)]).toEqual([name, false]);
    }
    // A word of the staple isn't its food: olive oil isn't olives.
    expect(covered('olives', ['olive oil'])).toBe(false);
    expect(covered('vanilla', ['vanilla extract'])).toBe(true);
  });

  it('cover the parts and forms of staples people add', () => {
    const mine = ['eggs', 'garlic', 'lemon', 'rice', 'pasta', 'paprika', 'onion'];
    for (const name of ['egg yolks', 'hard-boiled eggs', 'garlic cloves', 'minced garlic', 'lemon juice', 'lemon zest', 'jasmine rice', 'penne pasta', 'sweet paprika', 'frozen diced onion']) {
      expect([name, covered(name, mine)]).toEqual([name, true]);
    }
    for (const name of ['egg noodles', 'garlic bread', 'chili garlic sauce', 'rice noodles', 'rice paper', 'microwave jasmine rice', 'smoked paprika', 'pickled red onion', 'onion powder']) {
      expect([name, covered(name, mine)]).toEqual([name, false]);
    }
  });

  it('cover a food named with its kind word', () => {
    const mine = ['vanilla', 'worcestershire', 'cayenne'];
    for (const name of ['vanilla extract', 'pure vanilla extract', 'worcestershire sauce', 'cayenne pepper', 'ground cayenne pepper']) {
      expect([name, covered(name, mine)]).toEqual([name, true]);
    }
    for (const name of ['vanilla beans', 'vanilla ice cream', 'black pepper']) {
      expect([name, covered(name, mine)]).toEqual([name, false]);
    }
  });

  it('cover a pair only when they have both, a choice when they have either', () => {
    expect(covered('salt and pepper')).toBe(true);
    expect(covered('salt and pepper to taste')).toBe(true);
    expect(covered('flaky salt or parsley')).toBe(true);
    expect(covered('frozen pepper and onion blend', [...DEFAULT_STAPLES, 'onion'])).toBe(false);
    expect(covered('half and half')).toBe(false);
  });

  it('a recipe with a different food keeps it on the list', () => {
    const wrap: Recipe = { id: 'w', title: 'Wrap', kind: 'quick', minutes: 5, tags: [], steps: [], source: 'builtin', ingredients: [{ name: 'flour tortilla' }, { name: 'peanut butter' }, { name: 'butter' }, { name: 'shishito pepper' }] };
    expect(countedIngredients(wrap, DEFAULT_STAPLES)).toEqual(['flour tortilla', 'peanut butter', 'shishito pepper']);
  });
});
