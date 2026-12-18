// Everyday names for the same food that used to miss each other, so food you have went
// on the shopping list or into suggestions: lemon juice for a recipe's lemon, chicken stock
// for chicken broth, prawns for shrimp. And the other way: a carton of egg whites isn't eggs.
// Each row is [what you have, what the recipe asks for, does it count].

import { ingredientMatches } from '../src/domain/normalize';
import { findItemFor, itemMatches } from '../src/domain/inventory';
import { categorize } from '../src/domain/shelfLife';
import type { InventoryItem } from '../src/domain/types';

type Row = [string, string, boolean];

const check = (rows: Row[]) =>
  test.each(rows)('have %s, recipe asks for %s → %s', (have, want, ok) => {
    expect(ingredientMatches(have, want)).toBe(ok);
    // The same in My Food, where an item also has to be the right kind of food: bottled
    // lemon juice is filed with condiments, lemons with fruit.
    expect(itemMatches({ name: have, location: 'fridge' }, want)).toBe(ok);
  });

describe('lemon and lime juice do for the fruit', () => {
  check([
    ['lemon juice', 'lemon', true],
    ['lemon juice', 'lemons', true],
    ['bottled lemon juice', 'lemon', true],
    ['lemon juice', 'juice of 1 lemon', true],
    ['lemon juice', 'lemon, juiced', true],
    ['lime juice', 'lime', true],
    ['lime juice', 'limes', true],
    ['lime', 'juice of 2 limes', true],
    ['lemons', 'fresh lemon juice', true],
    // The zest and the pieces need the fruit.
    ['lemon juice', 'lemon zest', false],
    ['lemon juice', 'zest of 1 lemon', false],
    ['lemon juice', 'lemon wedges', false],
    ['lemon juice', 'lemon slices', false],
    ['lime juice', 'lime wedges', false],
    ['lemon juice', 'lemon, zested and juiced', false],
    // Recipes mostly mean oranges to eat.
    ['orange juice', 'orange', false],
  ]);
});

describe('two names for one food', () => {
  check([
    ['chicken broth', 'chicken stock', true],
    ['chicken stock', 'chicken broth', true],
    ['vegetable broth', 'vegetable stock', true],
    ['beef stock', 'beef broth', true],
    ['beef broth', 'chicken broth', false],
    ['ground beef', 'hamburger meat', true],
    ['ground beef', 'ground chuck', true],
    ['shrimp', 'prawns', true],
    ['prawns', 'shrimp', true],
    ['chili powder', 'chile powder', true],
    ['ketchup', 'tomato ketchup', true],
    ['bbq sauce', 'barbecue sauce', true],
    ['balsamic', 'balsamic vinegar', true],
    ['ginger root', 'ginger', true],
    ['fresh ginger root', 'fresh ginger', true],
    ['bacon', 'bacon slices', true],
    ['bacon', 'bacon strips', true],
    ['romaine', 'lettuce', true],
    ['sourdough', 'bread', true],
    ['jalapenos', 'jalapeño pepper', true],
    ['jalapeño', 'jalapeno peppers', true],
  ]);
});

describe('the plain food covers its everyday kinds, in My Food as in staples', () => {
  check([
    ['olive oil', 'extra virgin olive oil', true],
    ['sugar', 'granulated sugar', true],
    ['flour', 'all-purpose flour', true],
    ['white vinegar', 'distilled white vinegar', true],
    ['butter', 'unsalted butter', true],
    ['vanilla extract', 'pure vanilla extract', true],
    // Not another food named after it.
    ['flour', 'whole wheat flour', false],
    ['sugar', 'brown sugar', false],
    ['olive oil', 'sesame oil', false],
  ]);
});

describe('parts are not the whole', () => {
  check([
    ['egg whites', 'eggs', false],
    ['liquid egg whites', 'egg', false],
    ['eggs', 'egg whites', true],
    ['eggs', 'liquid egg whites', true],
    ['egg whites', 'egg whites', true],
  ]);
});

test('lemon juice in My Food keeps lemons off the shopping suggestions', () => {
  const juice: InventoryItem = {
    id: 1,
    name: 'Lemon juice',
    category: categorize('lemon juice'),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: '2027-03-01',
    expiryEstimated: true,
  };
  const today = new Date('2026-12-18T12:00:00');
  expect(findItemFor([juice], 'lemon', today)).toBe(juice);
  expect(findItemFor([juice], 'lemon zest', today)).toBeUndefined();
});
