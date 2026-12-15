// Dessert leftover remixes: the rest of a cake becomes trifle or cake truffles,
// cookies become ice cream sandwiches, day-old bread, banana bread or cinnamon rolls
// become bread pudding or French toast, and plain rice becomes rice pudding. A sweet
// leftover only goes into something sweet; a savory one never goes into a dessert.

import { categorize } from '../src/domain/shelfLife';
import { cookingChanges, covers, flavorFits, leftoverFlavor, remixIdeas, standInsFor } from '../src/domain/remix';
import { isSweet } from '../src/domain/recipeTypes';
import { sweetRescues } from '../src/domain/sweetRescue';
import { gearIds } from '../src/domain/equipment';
import { normalizeName } from '../src/domain/normalize';
import { waitAhead } from '../src/domain/waitTime';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { REMIX_RECIPES } from '../src/data/remixRecipes';
import type { InventoryItem, Profile, Recipe, RecipeIngredient } from '../src/domain/types';

const TODAY = new Date('2026-12-14T12:00:00');

let nextId = 1;
function item(name: string, daysLeft = 7, extra: Partial<InventoryItem> = {}): InventoryItem {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + daysLeft);
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: d.toISOString().slice(0, 10),
    expiryEstimated: true,
    ...extra,
  };
}
const leftover = (dish: string, servings = 4) => item(`leftover ${dish}`, 3, { category: 'leftovers', count: servings });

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

// Bank recipes, with the ingredient names the published bank uses.
const ing = (name: string, optional = false): RecipeIngredient => ({ name, use: 'some', optional });
const bank = (id: string, title: string, tags: string[], names: (string | [string, true])[]): Recipe => ({
  id,
  title,
  kind: 'recipe',
  minutes: 45,
  tags,
  source: 'bank',
  servings: 6,
  ingredients: names.map((n) => (Array.isArray(n) ? ing(n[0], true) : ing(n))),
  steps: ['Make it.'],
});
const breadPudding = bank('cinnamon-bread-pudding-with-vanilla-sauce', 'Cinnamon bread pudding with vanilla sauce', ['baking', 'comfort', 'dessert', 'vegetarian'], [
  'french bread', 'whole milk', 'large egg', 'granulated sugar', 'ground cinnamon', 'vanilla extract', 'salt', 'unsalted butter', 'heavy cream', 'cornstarch', ['raisin', true],
]);
const frenchToast = bank('french-toast', 'Classic French toast', ['breakfast', 'comfort', 'kid-friendly', 'quick', 'vegetarian'], [
  'thick-sliced brioche', 'egg', 'milk', 'sugar', 'ground cinnamon', 'vanilla extract', 'salt', 'butter', 'maple syrup',
]);
const frenchToastSticks = bank('griddle-french-toast-sticks', 'Griddle French toast sticks', ['breakfast', 'quick', 'vegetarian'], [
  'brioche loaf', 'egg', 'milk', 'sugar', 'ground cinnamon', 'vanilla extract', 'salt', 'butter', ['maple syrup', true],
]);
const strata = bank('spinach-and-mushroom-breakfast-strata', 'Spinach and mushroom breakfast strata', ['breakfast', 'casserole', 'make-ahead', 'vegetarian'], [
  'day-old french bread', 'butter', 'olive oil', 'cremini mushroom', 'yellow onion', 'garlic', 'baby spinach', 'gruyere', 'egg', 'whole milk',
]);
const panzanella = bank('panzanella', 'Panzanella', ['lunch', 'salad', 'vegan', 'vegetarian'], [
  'day-old crusty bread', 'olive oil', 'ripe tomato', 'cucumber', 'red onion', 'fresh basil', 'red wine vinegar', 'garlic',
]);
const gyros = bank('chicken-gyros', 'Chicken gyros', ['dinner'], ['pita bread', 'chicken thigh', 'cucumber', 'greek yogurt']);
const tomatoSoup = bank('tomato-soup', 'Creamy tomato soup', ['dinner', 'soup'], ['crushed tomatoes', 'onion', 'heavy cream', ['crusty bread', true]]);
const BANK = [breadPudding, frenchToast, frenchToastSticks, strata, panzanella, gyros, tomatoSoup];
const RECIPES = [...BUILTIN_RECIPES, ...BANK];

/** A fridge with what these remixes need besides the leftover. */
const fridge = () => [
  item('milk'), item('egg'), item('heavy cream'), item('strawberries'), item('instant vanilla pudding mix', 300),
  item('chocolate chips', 300), item('ice cream', 60), item('tomato'), item('cucumber'), item('basil'), item('cornstarch', 300),
  item('ground cinnamon', 300), item('maple syrup', 300), item('spinach'), item('mushrooms'), item('gruyere'),
];
const ideasFor = (dish: string, recipes = RECIPES, inventory = fridge()) =>
  remixIdeas(leftover(dish), recipes, inventory, profile, [], { today: TODAY, maxMissing: 3 }).map((x) => x.recipe.id);
const byId = (id: string) => BUILTIN_RECIPES.find((r) => r.id === id)!;

describe('what a leftover bake stands in for', () => {
  test('cake, brownies, cookies and loaf cakes', () => {
    expect(standInsFor('chocolate cake')).toEqual(['cake']);
    expect(standInsFor('vanilla cupcakes')).toEqual(['cake']);
    expect(standInsFor('fudgy brownies')).toEqual(['brownie', 'cake']);
    expect(standInsFor('chocolate chip cookies')).toEqual(['cookie']);
    // Banana bread and a lemon loaf slice like cake and soak like bread.
    expect(standInsFor('banana bread')).toEqual(expect.arrayContaining(['cake', 'bread', 'brioche']));
    const loaf = byId('copycat-lemon-loaf');
    expect(standInsFor('iced lemon loaf (starbucks-style)', loaf)).toEqual(expect.arrayContaining(['cake', 'bread']));
  });

  test('breads, rolls, croissants, muffins, cinnamon rolls and donuts are bread', () => {
    for (const dish of ['no-knead bread', 'sourdough loaf', 'dinner rolls', 'croissants', 'brioche', 'blueberry muffins', 'cinnamon rolls', 'glazed donuts', 'garlic bread', 'cornbread']) {
      expect([dish, standInsFor(dish)]).toEqual([dish, expect.arrayContaining(['bread', 'brioche'])]);
      expect([dish, standInsFor(dish)]).toEqual([dish, expect.not.arrayContaining(['cake'])]);
    }
  });

  test('bakes that do not cube or crumble well, and dishes that only sound like bakes, stand in for nothing', () => {
    for (const dish of ['new york cheesecake', 'tres leches cake', 'soft pretzels', 'banana pudding', 'cinnamon bread pudding', 'classic french toast', 'lemon bars', 'chocolate mug cake'])
      expect([dish, standInsFor(dish)]).toEqual([dish, []]);
    // Still savory as before.
    expect(standInsFor('crab cakes')).toEqual([]);
    expect(standInsFor('chicken pot pie')).toEqual(expect.not.arrayContaining(['cake', 'bread']));
    expect(standInsFor('egg muffins')).toEqual([]);
    // Plain rice is still rice, not bread.
    expect(standInsFor('rice')).toEqual(['cooked rice']);
    expect(standInsFor('spring rolls')).toEqual([]);
  });

  test('a leftover loaf covers a loaf, not pita, garlic bread or a gluten-free loaf', () => {
    const s = standInsFor('sourdough loaf');
    for (const need of ['french bread', 'day-old crusty bread', 'day-old french bread', 'thick-sliced brioche', 'brioche loaf', 'bread', 'challah'])
      expect([need, covers(s, need)]).toEqual([need, true]);
    for (const need of ['pita bread', 'naan bread', 'garlic bread', 'gluten-free bread', 'banana bread', 'bread flour', 'breadcrumb', 'hamburger bun', 'brioche bun'])
      expect([need, covers(s, need)]).toEqual([need, false]);
  });

  test('leftover cake covers any cake a recipe asks for, but not cake flour or a vegan cake', () => {
    const s = standInsFor('yellow sheet cake');
    expect(covers(s, 'pound cake')).toBe(true);
    expect(covers(s, 'angel food cake')).toBe(true);
    expect(covers(s, 'cake flour')).toBe(false);
    expect(covers(s, 'vegan cake')).toBe(false);
  });
});

describe('sweet, plain or savory', () => {
  test('the recipe a leftover came from decides; otherwise its name', () => {
    expect(leftoverFlavor('banana bread')).toBe('sweet');
    expect(leftoverFlavor('iced lemon loaf (starbucks-style)', byId('copycat-lemon-loaf'))).toBe('sweet');
    expect(leftoverFlavor('rice')).toBe('plain');
    expect(leftoverFlavor('jasmine rice')).toBe('plain');
    expect(leftoverFlavor('no-knead bread')).toBe('plain');
    expect(leftoverFlavor('dinner rolls')).toBe('plain');
    expect(leftoverFlavor('croissants')).toBe('plain');
    expect(leftoverFlavor('chicken fried rice')).toBe('savory');
    expect(leftoverFlavor('cilantro lime rice')).toBe('savory');
    expect(leftoverFlavor('garlic bread')).toBe('savory');
  });

  test('French toast and pancakes are sweet; chicken and waffles is not', () => {
    expect(isSweet(frenchToast)).toBe(true);
    expect(isSweet(breadPudding)).toBe(true);
    expect(isSweet(strata)).toBe(false);
    expect(isSweet({ ...frenchToast, title: 'Chicken and waffles', tags: [] })).toBe(false);
    expect(isSweet({ ...frenchToast, title: 'Buttermilk pancakes', tags: [] })).toBe(true);
    expect(flavorFits('plain', strata) && flavorFits('plain', breadPudding)).toBe(true);
    expect(flavorFits('sweet', strata)).toBe(false);
    expect(flavorFits('savory', breadPudding)).toBe(false);
  });
});

describe('remix ideas for sweet leftovers', () => {
  test('leftover cake → trifle and cake truffles, nothing savory', () => {
    const ideas = ideasFor('chocolate cake');
    expect(ideas.slice(0, 2).sort()).toEqual(['remix-cake-trifle', 'remix-cake-truffles']);
    for (const id of ideas) expect(isSweet(RECIPES.find((r) => r.id === id)!)).toBe(true);
  });

  test('leftover cookies → ice cream sandwiches', () => {
    expect(ideasFor('chocolate chip cookies')[0]).toBe('remix-cookie-ice-cream-sandwiches');
    // The guide's check: the Crumbl-style cookies, saved as leftovers.
    expect(ideasFor('thick chocolate chip cookies (crumbl-style)')).toEqual(['remix-cookie-ice-cream-sandwiches']);
  });

  test('leftover banana bread → bread pudding, French toast or trifle, not strata or panzanella', () => {
    const ideas = ideasFor('banana bread');
    expect(ideas).toEqual(expect.arrayContaining(['cinnamon-bread-pudding-with-vanilla-sauce', 'french-toast', 'griddle-french-toast-sticks', 'remix-cake-trifle']));
    expect(ideas).not.toContain('spinach-and-mushroom-breakfast-strata');
    expect(ideas).not.toContain('panzanella');
  });

  test('a homemade loaf goes either way: strata and panzanella as well as bread pudding', () => {
    const ideas = ideasFor('no-knead bread');
    expect(ideas).toEqual(expect.arrayContaining(['spinach-and-mushroom-breakfast-strata', 'panzanella', 'cinnamon-bread-pudding-with-vanilla-sauce', 'french-toast']));
    // Not pita gyros, and not a soup that only serves bread on the side.
    expect(ideas).not.toContain('chicken-gyros');
    expect(ideas).not.toContain('tomato-soup');
    // Not a cake remix either: bread isn't cake.
    expect(ideas).not.toContain('remix-cake-trifle');
  });

  test('leftover garlic bread → panzanella or strata, never bread pudding', () => {
    const ideas = ideasFor('garlic bread');
    expect(ideas).toEqual(expect.arrayContaining(['panzanella', 'spinach-and-mushroom-breakfast-strata']));
    expect(ideas).not.toContain('cinnamon-bread-pudding-with-vanilla-sauce');
    expect(ideas).not.toContain('french-toast');
  });

  test("a bakery copycat's leftovers remix too: lemon loaf → trifle and French toast", () => {
    const ideas = ideasFor('iced lemon loaf (starbucks-style)');
    expect(ideas).toEqual(expect.arrayContaining(['remix-cake-trifle', 'french-toast']));
    expect(ideas).not.toContain('copycat-lemon-loaf');
  });

  test('cinnamon rolls → bread pudding and French toast, not trifle', () => {
    const ideas = ideasFor('cinnamon rolls (cinnabon-style)');
    expect(ideas).toEqual(expect.arrayContaining(['cinnamon-bread-pudding-with-vanilla-sauce', 'french-toast']));
    expect(ideas).not.toContain('remix-cake-trifle');
  });

  test('allergies still rule: no ideas from a cake with eggs for someone allergic to them', () => {
    const noEgg = { ...profile, allergies: ['egg'] };
    const l = leftover('iced lemon loaf (starbucks-style)');
    expect(remixIdeas(l, RECIPES, fridge(), noEgg, [], { today: TODAY })).toEqual([]);
  });

  test('"cookies" in the fridge are the cookie a recipe asks for', () => {
    expect(normalizeName('chocolate chip cookies')).toBe('chocolate chip cookie');
    expect(normalizeName('fudgy brownies')).toBe('fudgy brownie');
    expect(normalizeName('berries')).toBe('berry');
    expect(normalizeName('cherries')).toBe('cherry');
  });
});

describe('rice: plain rice → rice pudding, savory rice never', () => {
  test('plain rice puts rice pudding first', () => {
    expect(ideasFor('rice')[0]).toBe('remix-rice-pudding');
    expect(ideasFor('jasmine rice')).toContain('remix-rice-pudding');
    // And still the savory remixes.
    expect(ideasFor('rice')).toContain('fried-rice');
  });

  test('chicken fried rice, a burrito bowl or cilantro lime rice never become rice pudding', () => {
    for (const dish of ['chicken fried rice', 'chicken burrito bowl', 'cilantro lime rice']) {
      const ideas = ideasFor(dish);
      expect([dish, ideas]).toEqual([dish, expect.not.arrayContaining(['remix-rice-pudding'])]);
      expect([dish, ideas.length]).toEqual([dish, expect.any(Number)]);
    }
    expect(ideasFor('chicken fried rice').length).toBeGreaterThan(0);
  });
});

describe('cooking a sweet remix uses up the leftover', () => {
  test('the trifle uses the leftover cake you picked it for', () => {
    const cake = leftover('chocolate cake', 6);
    const inv = [cake, ...fridge()];
    const changes = cookingChanges(inv, byId('remix-cake-trifle'), DEFAULT_STAPLES, RECIPES, TODAY, 1, cake.id);
    expect(changes.find((c) => c.id === cake.id)).toMatchObject({ kind: 'remove' });
  });

  test('rice pudding never uses up leftover fried rice', () => {
    const friedRice = leftover('chicken fried rice', 3);
    const inv = [friedRice, item('milk')];
    const changes = cookingChanges(inv, byId('remix-rice-pudding'), DEFAULT_STAPLES, RECIPES, TODAY);
    expect(changes.find((c) => c.id === friedRice.id)).toBeUndefined();
    // Plain leftover rice is fair game.
    const rice = leftover('rice', 3);
    const withRice = cookingChanges([rice, item('milk')], byId('remix-rice-pudding'), DEFAULT_STAPLES, RECIPES, TODAY);
    expect(withRice.find((c) => c.id === rice.id)).toBeDefined();
  });
});

describe('stale bread and soft bananas in My Food', () => {
  test('bread about to go stale shows bread pudding in "Sweet ways to use it up"', () => {
    const inv = [item('bread', 1), item('milk', 10), item('egg', 10), item('heavy cream', 10), item('cornstarch', 300), item('ground cinnamon', 300)];
    const ideas = sweetRescues(RECIPES, inv, profile, [], TODAY);
    const pudding = ideas.find((s) => s.recipe.id === breadPudding.id);
    expect(pudding).toBeDefined();
    expect(pudding!.usesExpiring).toContain('bread');
  });
});

describe('the sweet remix recipes', () => {
  const SWEET = ['remix-cake-trifle', 'remix-cake-truffles', 'remix-cookie-ice-cream-sandwiches'];

  test.each(SWEET)('%s', (id) => {
    const r = REMIX_RECIPES.find((x) => x.id === id)!;
    expect(r).toBeDefined();
    expect(r.tags).toEqual(expect.arrayContaining(['remix', 'leftovers', 'dessert', 'no-bake']));
    for (const x of r.ingredients) {
      expect(x.amount).toBeTruthy();
      expect(normalizeName(x.name)).toBe(x.name);
    }
    const n = r.nutrition!;
    expect(Math.abs(4 * n.protein + 4 * n.carbs + 9 * n.fat - n.kcal) / n.kcal).toBeLessThan(0.05);
    expect(r.activeMinutes).toBeLessThan(r.minutes);
    // The chill or freeze is in the minutes, and no special pan is needed.
    expect(waitAhead(r)).toBeNull();
    expect(gearIds(r)).toEqual([]);
  });

  test('the bank has no trifle, cake truffles or ice cream sandwiches to duplicate', () => {
    // Bread pudding, French toast, strata and panzanella are in the bank, so they aren't built in.
    expect(BUILTIN_RECIPES.some((r) => /bread pudding|french toast|strata|panzanella/i.test(r.title))).toBe(false);
  });
});
