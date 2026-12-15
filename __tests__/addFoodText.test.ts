// My Food quick add (src/domain/foodText.ts, src/lib/addFoodText.ts; also the first-run
// setup's add-food step). A typed line is split into its foods first and each food is read on
// its own, so a detail on one food ("best by Jan 4", "use soon") neither turns the whole list
// into one item nor moves to another food.

import { readFoodText, splitFoods } from '../src/domain/foodText';
import { addFoodText } from '../src/lib/addFoodText';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { nodeDb } from './support/nodeDb';
import { daysUntil } from '../src/domain/shelfLife';
import type { Location } from '../src/domain/types';

const today = new Date('2026-12-12T12:00:00');
const read = (text: string, location?: 'fridge' | 'freezer' | 'pantry') => readFoodText(text, { today, location });

// The add box's own placeholder (food.fridge.addPlaceholder).
const PLACEHOLDER = '2 onions, milk, cream cheese best by Jan 4';

describe('splitting a typed line into foods', () => {
  test.each([
    [PLACEHOLDER, ['2 onions', 'milk', 'cream cheese best by Jan 4']],
    ['milk, frozen peas', ['milk', 'frozen peas']],
    ['eggs, chicken use soon, rice', ['eggs', 'chicken use soon', 'rice']],
    ['eggs, butter, cheddar, tortillas', ['eggs', 'butter', 'cheddar', 'tortillas']],
    ['milk; eggs + butter best by 1/4', ['milk', 'eggs', 'butter best by 1/4']],
    ['milk,, eggs,', ['milk', 'eggs']],
  ])('%s', (text, parts) => {
    expect(splitFoods(text)).toEqual(parts);
  });

  test('a comma inside a date is not a break', () => {
    expect(splitFoods('cream cheese best by January 4, 2027')).toEqual(['cream cheese best by January 4, 2027']);
    expect(splitFoods('milk, cream cheese best by Jan 4th, 2027, eggs')).toEqual(['milk', 'cream cheese best by Jan 4th, 2027', 'eggs']);
    expect(splitFoods('eggs, yogurt best by June, 2027')).toEqual(['eggs', 'yogurt best by June, 2027']);
    expect(splitFoods('leche, 2 pechugas de pollo, vence el 4 de enero, 2027')).toEqual(['leche', '2 pechugas de pollo, vence el 4 de enero, 2027']);
    // A number after the comma that isn't a year starts the next food.
    expect(splitFoods('cream cheese best by Jan 4, 2 onions')).toEqual(['cream cheese best by Jan 4', '2 onions']);
  });

  test('details written after a comma stay with their food', () => {
    for (const line of [
      'cream cheese, opened, best by Jan 4',
      'Two Philadelphia cream cheese, unopened, best by January 4th 2027',
      'Daisy full fat sour cream opened, expires February 15th. 2027',
      'Beignet mix, 1 box, 1 lb 12 oz',
      "12 oz organic strawberries, Trader Joe's",
      'Costco walnuts, half bag',
      'Shrimp, frostbite, use soon',
      'Pedialyte freezer pops, 3',
    ]) {
      expect(splitFoods(line)).toEqual([line]);
    }
    expect(splitFoods('milk, cream cheese, opened, eggs')).toEqual(['milk', 'cream cheese, opened', 'eggs']);
    // Details before any food go with the first one.
    expect(splitFoods('opened, cream cheese, milk')).toEqual(['opened, cream cheese', 'milk']);
  });

  test('a brand on its own names a food; a shop does not', () => {
    expect(splitFoods('milk, Chobani')).toEqual(['milk', 'Chobani']);
    expect(splitFoods('walnuts, Costco')).toEqual(['walnuts, Costco']);
  });

  test('"and" stays inside a food that has details', () => {
    expect(splitFoods('mac and cheese best by Jan 4, milk')).toEqual(['mac and cheese best by Jan 4', 'milk']);
    expect(splitFoods('Dietz and Watson turkey use soon, eggs')).toEqual(['Dietz and Watson turkey use soon', 'eggs']);
  });
});

describe('reading each food on its own', () => {
  test('the placeholder gives 2 onions, milk, and cream cheese best by Jan 4', () => {
    expect(read(PLACEHOLDER)).toEqual([
      { name: 'onion', count: 2, qtyLevel: 'full', location: undefined },
      { name: 'milk', count: 1, qtyLevel: 'full', location: undefined },
      expect.objectContaining({ name: 'cream cheese', count: 1, expiresAt: '2027-01-04', dateKind: 'best-by', expiryEstimated: false }),
    ]);
  });

  test('a detail word on one food no longer swallows the list', () => {
    expect(read('milk, frozen peas').map((f) => f.name)).toEqual(['milk', 'frozen pea']);
    const [eggs, chicken, rice] = read('eggs, chicken use soon, rice');
    expect([eggs.name, chicken.name, rice.name]).toEqual(['egg', 'chicken', 'rice']);
    expect(chicken.useSoon).toBe(true);
    expect(eggs.useSoon).toBeFalsy();
    expect(rice.useSoon).toBeFalsy();
  });

  test('a list without details reads exactly as before', () => {
    expect(read('eggs, butter, cheddar, tortillas')).toEqual([
      { name: 'egg', count: 1, qtyLevel: 'full', location: undefined },
      { name: 'butter', count: 1, qtyLevel: 'full', location: undefined },
      { name: 'cheddar', count: 1, qtyLevel: 'full', location: undefined },
      { name: 'tortilla', count: 1, qtyLevel: 'full', location: undefined },
    ]);
    expect(read('2 onions, milk, half a bag of spinach and a dozen eggs').map((f) => `${f.count} ${f.name} ${f.qtyLevel}`)).toEqual([
      '2 onion full',
      '1 milk full',
      '1 spinach half',
      '12 egg full',
    ]);
  });

  test('a date with a comma in it stays on its food', () => {
    expect(read('cream cheese best by January 4, 2027')).toEqual([
      expect.objectContaining({ name: 'cream cheese', expiresAt: '2027-01-04', dateKind: 'best-by', expiryEstimated: false }),
    ]);
    const [milk, cream, eggs] = read('milk, cream cheese best by Jan 4th, 2027, eggs');
    expect([milk.name, cream.name, eggs.name]).toEqual(['milk', 'cream cheese', 'egg']);
    expect(cream.expiresAt).toBe('2027-01-04');
    expect(milk.expiresAt).toBeUndefined();
    expect(eggs.expiresAt).toBeUndefined();
  });

  test('count, brand, size, opened and use soon stay with the food they were written on', () => {
    const foods = read('2 Philadelphia cream cheese, unopened, best by Jan 4, eggs, 16 oz sour cream opened, chicken use soon, Costco walnuts, half bag');
    expect(foods.map((f) => f.name)).toEqual(['cream cheese', 'egg', 'sour cream', 'chicken', 'walnut']);
    const [cream, eggs, sour, chicken, walnuts] = foods;
    expect(cream).toMatchObject({ count: 2, brand: 'Philadelphia', opened: false, expiresAt: '2027-01-04', dateKind: 'best-by' });
    expect(eggs).toEqual({ name: 'egg', count: 1, qtyLevel: 'full', location: undefined });
    expect(sour).toMatchObject({ count: 1, size: '16 oz', opened: true, brand: undefined });
    expect(sour.useSoon).toBeFalsy();
    expect(chicken).toMatchObject({ count: 1, useSoon: true, opened: undefined, brand: undefined, size: undefined });
    expect(walnuts).toMatchObject({ brand: 'Costco', qtyLevel: 'half' });
  });

  test('a count on a food with details is kept', () => {
    expect(read('eggs, 2 onions use soon, 3 peppers opened')).toEqual([
      { name: 'egg', count: 1, qtyLevel: 'full', location: undefined },
      expect.objectContaining({ name: 'onion', count: 2, useSoon: true }),
      expect.objectContaining({ name: 'pepper', count: 3, opened: true }),
    ]);
    expect(read('2 onions, opened')).toEqual([expect.objectContaining({ name: 'onion', count: 2, opened: true })]);
  });

  test('one food with its details after commas is still one food', () => {
    expect(read('Two Philadelphia cream cheese, unopened, best by January 4th 2027')).toEqual([
      expect.objectContaining({ name: 'cream cheese', count: 2, brand: 'Philadelphia', opened: false, expiresAt: '2027-01-04' }),
    ]);
    expect(read('Beignet mix, 1 box, 1 lb 12 oz')).toEqual([expect.objectContaining({ name: 'beignet mix', count: 1, size: '1 lb 12 oz' })]);
    expect(read('2 pechugas de pollo, vence el 4 de enero de 2027')).toEqual([
      expect.objectContaining({ name: 'pechuga de pollo', count: 2, expiresAt: '2027-01-04', dateKind: 'use-by' }),
    ]);
  });

  test('the chosen place applies to every food', () => {
    expect(read(PLACEHOLDER, 'freezer').map((f) => f.location)).toEqual(['freezer', 'freezer', 'freezer']);
  });

  test('several lines are still read as a kitchen list', () => {
    expect(read('Freezer\nshrimp, frostbite, use soon\n\nPantry\n2 cans black beans')).toEqual([
      expect.objectContaining({ name: 'shrimp', location: 'freezer', useSoon: true }),
      expect.objectContaining({ name: 'black bean', count: 2, location: 'pantry' }),
    ]);
  });
});

describe('adding to My Food', () => {
  async function add(text: string, where?: Location) {
    const db = nodeDb();
    await migrate(db);
    const names = await addFoodText(db, text, where);
    const items = await repo.listItems(db);
    return { names, item: (name: string) => items.find((i) => i.name === name), count: items.length };
  }

  test('the placeholder adds three foods, the date only on cream cheese', async () => {
    const { names, item, count } = await add(PLACEHOLDER);
    expect(names).toEqual(['onion', 'milk', 'cream cheese']);
    expect(count).toBe(3);
    expect(item('onion')?.count).toBe(2);
    // No year written: the next Jan 4 to come.
    expect(item('cream cheese')).toMatchObject({ expiryEstimated: false, dateKind: 'best-by' });
    expect(item('cream cheese')?.expiresAt).toMatch(/-01-04$/);
    expect(item('milk')?.expiryEstimated).toBe(true);
    expect(item('onion')?.expiryEstimated).toBe(true);
  });

  test.each([
    ['milk, frozen peas', ['milk', 'frozen pea']],
    ['eggs, chicken use soon, rice', ['egg', 'chicken', 'rice']],
    ['eggs, butter, cheddar, tortillas', ['egg', 'butter', 'cheddar', 'tortilla']],
  ])('%s', async (text, expected) => {
    const { names, count } = await add(text);
    expect(names).toEqual(expected);
    expect(count).toBe(expected.length);
  });

  test('use soon is saved on chicken only', async () => {
    const { item } = await add('eggs, chicken use soon, rice');
    expect(item('chicken')?.useSoon).toBe(true);
    expect(item('egg')?.useSoon).toBe(false);
    expect(item('rice')?.useSoon).toBe(false);
  });

  test('a dated food with a comma in the date', async () => {
    const { names, item } = await add('cream cheese best by January 4, 2027');
    expect(names).toEqual(['cream cheese']);
    expect(item('cream cheese')).toMatchObject({ expiresAt: '2027-01-04', expiryEstimated: false, dateKind: 'best-by' });
  });

  test('frozen peas go in the freezer, with freezer time', async () => {
    const { item } = await add('milk, frozen peas');
    expect(item('milk')?.location).toBe('fridge');
    expect(item('frozen pea')).toMatchObject({ location: 'freezer', group: 'veg' });
    // Months, not the week peas get in the fridge.
    expect(daysUntil(item('frozen pea')!.expiresAt)).toBeGreaterThan(200);
  });

  test('a place picked in the add box still wins', async () => {
    const { item } = await add('frozen peas', 'fridge');
    expect(item('frozen pea')?.location).toBe('fridge');
  });

  test('a frozen food saved with no place goes in the freezer', async () => {
    const db = nodeDb();
    await migrate(db);
    await repo.addItem(db, { name: 'frozen pea' });
    await repo.addItem(db, { name: 'pea' });
    const items = await repo.listItems(db);
    expect(items.find((i) => i.name === 'frozen pea')).toMatchObject({ location: 'freezer', group: 'veg' });
    expect(items.find((i) => i.name === 'pea')).toMatchObject({ location: 'fridge', group: 'veg' });
  });
});
