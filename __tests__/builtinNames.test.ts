// A food can be called anything, including a word every JavaScript object answers to:
// "constructor", "__proto__", "toString". The app's tables are plain objects, so a name
// like that has to find nothing in them, like any food they don't list, rather than
// Object's own machinery: no crash, and never "function Object() { [native code] }" as
// the name of something in your fridge.

import { amountValue, numberWord } from '../src/domain/typedAmount';
import { applySwaps } from '../src/domain/swaps';
import { BUILTIN_RECIPES, DEFAULT_STAPLES } from '../src/data/recipes';
import { coreName, matchName, normalizeName, singularize, stapleCovers, staplesCover } from '../src/domain/normalize';
import { buildCollections, cuisineFamily, MIN_CUISINE } from '../src/domain/collections';
import { isStaple, suggest, unlockSuggestions } from '../src/domain/matcher';
import { listSuggestions } from '../src/domain/shopping';
import { localizeAmount } from '../src/domain/units';
import { parseNote } from '../src/domain/noteParser';
import { parseQuickAdd } from '../src/domain/quickAdd';
import { parseUserIngredients } from '../src/domain/userRecipe';
import { recipeCost } from '../src/domain/cost';
import { recipeMacros, scaleAmount } from '../src/domain/nutrition';
import { setLanguage } from '../src/i18n/core';
import { splitAmount } from '../src/domain/delivery';
import { voiceEntries } from '../src/domain/voiceAdd';
import type { InventoryItem, Profile, Recipe } from '../src/domain/types';

/**
 * Names every object has, as someone might type them, each with a made-up food that differs
 * in its first letter only: the same ending, so the plural rules treat both alike.
 */
const NAMES: [string, string][] = [
  ['constructor', 'qonstructor'],
  ['constructors', 'qonstructors'],
  ['Constructor', 'Qonstructor'],
  ['__proto__', '__qroto__'],
  ['toString', 'qoString'],
  ['valueOf', 'qalueOf'],
  ['hasOwnProperty', 'qasOwnProperty'],
];

const TODAY = new Date('2026-12-15T12:00:00');

const item = (name: string, id = 1): InventoryItem => ({
  id,
  name,
  category: 'other',
  location: 'fridge',
  count: 2,
  qtyLevel: 'full',
  purchasedAt: '2026-12-10',
  expiresAt: '2026-12-17',
  expiryEstimated: true,
});

const profile = (name: string): Profile => ({
  likes: [name, 'onion'],
  dislikes: [name],
  allergies: [name],
  staples: [...DEFAULT_STAPLES, name],
  favoriteRestaurants: [],
  favoriteSites: [],
  favoriteCreators: [],
  myStores: [],
  goal: 'maintain',
  expiryWarnDays: 2,
  notifyHour: 16,
  notifyMinute: 0,
});

/** A recipe of your own with the food in it, and its amount as typed. */
const mine = (name: string, amount: string): Recipe => ({
  id: 'mine',
  title: 'Toast',
  minutes: 10,
  kind: 'recipe',
  tags: ['dinner'],
  steps: ['Toast it.'],
  servings: 2,
  source: 'user',
  ingredients: [
    { name, use: 'all', amount },
    { name: 'bread', use: 'some', amount: '2 slices' },
  ],
});

describe('a food named like something every object has', () => {
  test('keeps its name', () => {
    expect(normalizeName('constructor')).toBe('constructor');
    expect(normalizeName('2 constructors')).toBe('constructor');
    expect(coreName('Constructors')).toBe('constructor');
    expect(matchName('constructor')).toBe('constructor');
    expect(singularize('__proto__')).toBe('__proto__');
    expect(singularize('toString')).toBe('tostring');
  });

  test('is added to My Food as typed, said or written', () => {
    const typed = [
      { name: 'constructor', count: 2, qtyLevel: 'full' },
      { name: 'constructor cheese', count: 1, qtyLevel: 'full' },
    ];
    expect(parseQuickAdd('2 constructors, constructor cheese')).toEqual(typed);
    expect(voiceEntries('two constructors and a constructor cheese')).toEqual(typed);
    expect(parseNote('2 constructors\nconstructor cheese', { today: TODAY }).map((i) => [i.name, i.count])).toEqual([
      ['constructor', 2],
      ['constructor cheese', 1],
    ]);
  });

  test('is not a number', () => {
    expect(numberWord('constructor')).toBeUndefined();
    expect(amountValue('constructor')).toBeNaN();
    // A delivery order reads "constructor cheese" as a food, with no quantity.
    expect(splitAmount('constructor cheese')).toEqual({ name: 'constructor cheese' });
    expect(splitAmount('2 constructors')).toEqual({ name: 'constructors', quantity: 2 });
  });

  test('as a staple, covers itself and not salt', () => {
    for (const staple of ['constructor', 'constructors']) {
      expect([staple, stapleCovers(staple, 'salt'), staplesCover([staple], 'constructor')]).toEqual([staple, false, true]);
      expect([staple, isStaple('salt', [staple]), isStaple('constructor', [staple])]).toEqual([staple, false, true]);
    }
  });

  test('in a recipe of your own, costs and counts like a food the app has no numbers for', () => {
    expect(parseUserIngredients('2 constructors\n1 cup constructor cheese').map((i) => [i.name, i.amount])).toEqual([
      ['constructor', '2'],
      ['constructor cheese', '1 cup'],
    ]);
    // The food itself, then amounts that name it on foods the app has prices for (flour by the cup, beef by the pound).
    const lines = [['#', '2 #'], ['fresh #s', '1 cup'], ['flour', '2 #'], ['flour', '1 # flour'], ['ground beef', '2 # (8 oz each)']];
    for (const [name, made] of NAMES) {
      for (const [food, amount] of lines) {
        const real = mine(food.replace('#', name), amount.replace('#', name));
        const other = mine(food.replace('#', made), amount.replace('#', made));
        expect([name, food, amount, recipeCost(real), recipeMacros(real)]).toEqual([name, food, amount, recipeCost(other), recipeMacros(other)]);
      }
    }
    expect(scaleAmount('1 constructor flour', 4)).toBe('4 constructor flour');
  });

  test('a swap for another ingredient keeps it', () => {
    const swapped = applySwaps(mine('constructor', '1'), { bread: { id: 'x', use: ['tortilla'] } as never });
    expect(swapped.ingredients.map((i) => i.name)).toEqual(['constructor', 'tortilla']);
  });

  test('in Spanish too, its amount reads as typed and it is no number', () => {
    setLanguage('es');
    try {
      expect(localizeAmount('2 constructor')).toBe('2 constructor');
      expect(localizeAmount('2 cups')).toBe('2 tazas');
      expect(numberWord('constructor')).toBeUndefined();
      expect(numberWord('quince')).toBe(15);
    } finally {
      setLanguage('en');
    }
  });

  test('as an imported recipe’s cuisine, is a cuisine of its own', () => {
    expect(cuisineFamily({ ...mine('bread', '1'), cuisine: 'Constructor' })).toBe('constructor');
    expect(cuisineFamily({ ...mine('bread', '1'), cuisine: '__proto__' })).toBe('__proto__');
    // Enough recipes of it make a collection, titled as typed.
    const cuisine = (name: string) => {
      const recipes = BUILTIN_RECIPES.slice(0, MIN_CUISINE).map((r) => ({ ...r, cuisine: name }));
      const all = buildCollections({ recipes, inventory: [], staples: DEFAULT_STAPLES, allergies: [], expiryWarnDays: 2, today: TODAY });
      return all.filter((c) => c.id.startsWith('cuisine-')).map((c) => [c.id, c.title]);
    };
    expect(cuisine('Constructor')).toEqual([['cuisine-constructor', 'Constructor']]);
    expect(cuisine('toString')).toEqual([['cuisine-tostring', 'Tostring']]);
  });

  test('Tonight and the shopping list treat it like a food they have never heard of', () => {
    const ids = (s: { recipe: Recipe }[]) => s.map((x) => x.recipe.id);
    for (const [name, made] of NAMES) {
      const run = (food: string) => {
        const recipes = [...BUILTIN_RECIPES.slice(0, 80), mine(food, `2 ${food}`)];
        const fridge = [item(food), item('onion', 2), item('egg', 3)];
        return {
          tonight: ids(suggest(recipes, fridge, profile(food), [], { canBuy: 2 }, TODAY)),
          unlocks: unlockSuggestions(recipes, fridge, profile(food), TODAY).length,
          list: listSuggestions({
            inventory: fridge,
            recipes,
            profile: profile(food),
            ratings: [],
            list: [{ id: 1, name: food, reason: '', checked: false, addedAt: '2026-12-14' }],
            usedCounts: new Map([[food, 3]]),
            today: TODAY,
          }).length,
        };
      };
      expect([name, run(name)]).toEqual([name, run(made)]);
    }
  });
});
