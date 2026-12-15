// My Food quick add (src/domain/foodText.ts, src/lib/addFoodText.ts; also the first-run
// setup's add-food step). A typed line is split into its foods first and each food is read on
// its own, so a detail on one food ("best by Jan 4", "use soon") neither turns the whole list
// into one item nor moves to another food.

import { readFoodText, splitFoods } from '../src/domain/foodText';
import { parseQuickAdd } from '../src/domain/quickAdd';
import { daysUntil } from '../src/domain/shelfLife';
import { addFoodText } from '../src/lib/addFoodText';
import { migrate } from '../src/db/schema';
import * as repo from '../src/db/repo';
import { nodeDb } from './support/nodeDb';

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
    // Thawed is how a food is, not a food.
    ['ground beef, thawed', ['ground beef, thawed']],
    ['milk, chicken thighs, defrosted, eggs', ['milk', 'chicken thighs, defrosted', 'eggs']],
    ['ground beef, thawed out', ['ground beef, thawed out']],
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

  test.each(['half and half, coffee', 'half & half, coffee', 'half-and-half, coffee'])('%s is half and half and coffee', (text) => {
    expect(read(text)).toEqual([
      { name: 'half and half', count: 1, qtyLevel: 'full', location: undefined },
      { name: 'coffee', count: 1, qtyLevel: 'full', location: undefined },
    ]);
  });

  test('half and half with a detail is the creamer, not half of something', () => {
    expect(read('half and half opened, coffee')).toEqual([
      expect.objectContaining({ name: 'half and half', count: 1, qtyLevel: 'full', opened: true, group: 'milk_cream' }),
      { name: 'coffee', count: 1, qtyLevel: 'full', location: undefined },
    ]);
  });

  test('foods with "and" in their names are one food each', () => {
    expect(read('mac and cheese, milk').map((f) => f.name)).toEqual(['mac and cheese', 'milk']);
    expect(read('Mac & Cheese, salt & vinegar chips').map((f) => f.name)).toEqual(['mac and cheese', 'salt and vinegar chip']);
    expect(read('media crema, café')).toEqual([
      { name: 'media crema', count: 1, qtyLevel: 'full', location: undefined },
      { name: 'café', count: 1, qtyLevel: 'full', location: undefined },
    ]);
  });

  test('a half gallon is the size of the food it follows, not half of a food', () => {
    expect(read('milk, half gallon')).toEqual([expect.objectContaining({ name: 'milk', size: 'half gallon', qtyLevel: 'full' })]);
    // Without details it's quick add's: milk, full, in a half gallon, and "and" still splits.
    expect(read('half gallon of milk and eggs')).toEqual([
      { name: 'milk', count: 1, qtyLevel: 'full', size: 'half gallon', location: undefined },
      { name: 'egg', count: 1, qtyLevel: 'full', location: undefined },
    ]);
    // "1/2" is not a date (January 2).
    expect(read('1/2 gallon of milk, eggs')[0]).toMatchObject({ name: 'milk', size: 'half gallon', qtyLevel: 'full', expiryEstimated: true });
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

  test('a food written in another alphabet keeps its name', () => {
    expect(read('حليب')).toEqual([expect.objectContaining({ name: 'حليب', count: 1 })]);
    expect(read('Молоко, 2 яйца, 牛奶').map((f) => [f.name, f.count])).toEqual([
      ['молоко', 1],
      ['яйца', 2],
      ['牛奶', 1],
    ]);
    // Its details are read as usual.
    expect(read('حليب best by Jan 4')).toEqual([expect.objectContaining({ name: 'حليب', expiresAt: '2027-01-04', dateKind: 'best-by' })]);
    expect(read('молоко\nхлеб').map((f) => f.name)).toEqual(['молоко', 'хлеб']);
  });
});

describe('frozen food', () => {
  // A food described as frozen ("frozen peas", "Birds Eye frozen peas", "chicken thighs
  // (frozen)") goes in the freezer with its freezer time, unless a place is picked in the add box.
  test.each([
    ['frozen peas', 'frozen pea', 'veg', '2027-08-09'],
    ['frozen corn', 'frozen corn', 'veg', '2027-08-09'],
    ['frozen berries', 'frozen berry', 'berries', '2027-08-09'],
    ['frozen pizza', 'frozen pizza', 'frozen_meals', '2027-06-10'],
    ['frozen spinach', 'frozen spinach', 'veg', '2027-08-09'],
  ])('%s is read into the freezer', (text, name, group, expiresAt) => {
    expect(read(text)).toEqual([expect.objectContaining({ name, group, location: 'freezer', expiresAt, expiryEstimated: true })]);
  });

  test('only the frozen food goes in the freezer', () => {
    const [milk, peas] = read('milk, frozen peas');
    expect(milk).toEqual({ name: 'milk', count: 1, qtyLevel: 'full', location: undefined });
    expect(peas).toMatchObject({ name: 'frozen pea', location: 'freezer' });
  });

  test("a place picked in the add box still wins, with that place's time", () => {
    expect(read('frozen peas', 'fridge')).toEqual([expect.objectContaining({ name: 'frozen pea', location: 'fridge', expiresAt: '2026-12-19' })]);
    expect(read('milk, frozen peas', 'pantry').map((f) => f.location)).toEqual(['pantry', 'pantry']);
  });

  // Written after the food, "frozen" goes first: the same name as "frozen peas".
  test.each([
    ['peas (frozen)', 'frozen pea', 'veg', '2027-08-09'],
    ['chicken thighs, frozen', 'frozen chicken thigh', 'poultry', '2027-09-08'],
    ['shrimp - frozen', 'frozen shrimp', 'seafood', '2027-06-10'],
    ['corn frozen', 'frozen corn', 'veg', '2027-08-09'],
  ])('%s is read as %s, in the freezer', (text, name, group, expiresAt) => {
    expect(read(text)).toEqual([expect.objectContaining({ name, group, location: 'freezer', expiresAt })]);
  });

  test('"frozen" after a comma stays with its food', () => {
    expect(splitFoods('milk, peas, frozen')).toEqual(['milk', 'peas, frozen']);
    expect(read('milk, peas, frozen').map((f) => [f.name, f.location])).toEqual([
      ['milk', undefined],
      ['frozen pea', 'freezer'],
    ]);
    expect(read('corn, frozen, best by Jan 4')).toEqual([expect.objectContaining({ name: 'frozen corn', location: 'freezer', expiresAt: '2027-01-04' })]);
    // Sold thawed, and Spanish.
    expect(read('salmon, previously frozen')).toEqual([expect.objectContaining({ name: 'salmon previously frozen', location: 'fridge' })]);
    expect(read('pollo, congelado')).toEqual([expect.objectContaining({ name: 'pollo congelado', location: 'freezer' })]);
  });
});

describe('adding to My Food', () => {
  async function add(text: string, where?: 'fridge' | 'freezer' | 'pantry') {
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

  test('"half and half, coffee" adds 2 foods, half and half under Milk & cream', async () => {
    const { names, item, count } = await add('half and half, coffee');
    expect(names).toEqual(['half and half', 'coffee']);
    expect(count).toBe(2);
    expect(item('half and half')).toMatchObject({ group: 'milk_cream', location: 'fridge', count: 1, qtyLevel: 'full' });
  });

  test('"mac and cheese, salt and vinegar chips, milk, half gallon" adds 3 foods, the chips under Chips', async () => {
    const { names, item, count } = await add('mac and cheese, salt and vinegar chips, milk, half gallon');
    expect(names).toEqual(['mac and cheese', 'salt and vinegar chip', 'milk']);
    expect(count).toBe(3);
    expect(item('salt and vinegar chip')).toMatchObject({ group: 'chips', location: 'pantry', count: 1, qtyLevel: 'full' });
    expect(item('milk')).toMatchObject({ group: 'milk_cream', size: 'half gallon', count: 1, qtyLevel: 'full' });
  });

  test('"Mac & Cheese, frozen mac and cheese" files the box with the pasta, the frozen one in the freezer', async () => {
    const { names, item } = await add('Mac & Cheese, frozen mac and cheese');
    expect(names).toEqual(['mac and cheese', 'frozen mac and cheese']);
    expect(item('mac and cheese')).toMatchObject({ group: 'grains', location: 'pantry' });
    expect(item('frozen mac and cheese')).toMatchObject({ group: 'frozen_meals', location: 'freezer' });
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

  test.each([
    ['frozen peas', 'frozen pea', 'veg', 240],
    ['frozen corn', 'frozen corn', 'veg', 240],
    ['frozen berries', 'frozen berry', 'berries', 240],
    ['frozen pizza', 'frozen pizza', 'frozen_meals', 180],
    ['frozen spinach', 'frozen spinach', 'veg', 240],
    // Spanish, read by quick add: "congelados" comes after the food.
    ['chícharos congelados', 'chícharo congelado', 'veg', 240],
    // "frozen" after a brand or after the food.
    ['Birds Eye frozen peas', 'birds eye frozen pea', 'veg', 240],
    // Written after the food, "frozen" goes first, so the name is singular like the rest.
    ['chicken thighs (frozen)', 'frozen chicken thigh', 'poultry', 270],
    ['bread frozen', 'frozen bread', 'bread', 90],
    // Fries and sides, saved singular by quick add.
    ['tater tots', 'tater tot', 'frozen_sides', 240],
    ['hash browns', 'hash brown', 'frozen_sides', 240],
    ['french fries', 'french fry', 'frozen_sides', 240],
    ['onion rings', 'onion ring', 'frozen_sides', 240],
    ['sweet potato fries', 'sweet potato fry', 'frozen_sides', 240],
  ])('%s is saved in the freezer, for its freezer time', async (text, name, group, days) => {
    const { item } = await add(text);
    expect(item(name)).toMatchObject({ location: 'freezer', group, expiryEstimated: true, dateKind: 'estimated' });
    expect(daysUntil(item(name)!.expiresAt)).toBe(days);
  });

  test('the singular name quick add reads ("frozen pea") is saved in the freezer too', async () => {
    const db = nodeDb();
    await migrate(db);
    for (const e of parseQuickAdd('frozen peas and frozen corn')) await repo.addItem(db, e);
    const items = await repo.listItems(db);
    for (const name of ['frozen pea', 'frozen corn']) {
      const food = items.find((i) => i.name === name);
      expect(food).toMatchObject({ location: 'freezer', group: 'veg' });
      expect(daysUntil(food!.expiresAt)).toBe(240);
    }
  });

  test('a place picked in the add box still wins', async () => {
    const { item } = await add('frozen peas, milk', 'fridge');
    expect(item('frozen pea')?.location).toBe('fridge');
    expect(daysUntil(item('frozen pea')!.expiresAt)).toBe(7);
    expect(item('milk')?.location).toBe('fridge');
    const sides = await add('tater tots, onion rings', 'fridge');
    expect(sides.item('tater tot')?.location).toBe('fridge');
    expect(sides.item('onion ring')?.location).toBe('fridge');
  });

  test('"peas, frozen" saves one food, not a food called "frozen"', async () => {
    const { names, item, count } = await add('peas, frozen');
    expect(names).toEqual(['frozen pea']);
    expect(count).toBe(1);
    expect(item('frozen pea')).toMatchObject({ location: 'freezer', group: 'veg' });
  });

  test('food sold thawed ("previously frozen") goes in the fridge', async () => {
    const { item } = await add('previously frozen salmon');
    expect(item('previously frozen salmon')).toMatchObject({ location: 'fridge', group: 'seafood' });
  });

  test('food never frozen, or thawed since, goes in the fridge', async () => {
    const { item } = await add('fresh never frozen chicken; thawed frozen shrimp');
    expect(item('fresh never frozen chicken')?.location).toBe('fridge');
    expect(item('frozen shrimp')).toMatchObject({ location: 'fridge', notes: 'thawed' });
  });

  test('"thawed" after a comma stays with its food, which goes in the fridge', async () => {
    const { names, item, count } = await add('ground beef, thawed');
    expect(names).toEqual(['ground beef']);
    expect(count).toBe(1);
    expect(item('ground beef')).toMatchObject({ location: 'fridge', group: 'beef_pork', notes: 'thawed' });
    expect(daysUntil(item('ground beef')!.expiresAt)).toBe(3);
  });

  test('a food written in another alphabet is saved under its own name', async () => {
    const { names, item, count } = await add('حليب, ミルク');
    expect(names).toEqual(['حليب', 'ミルク']);
    expect(count).toBe(2);
    expect(item('حليب')).toMatchObject({ count: 1 });
  });

  test.each([
    ['frozen shrimp, thawed', 'frozen shrimp'],
    ['chicken thighs, defrosted', 'chicken thigh'],
    ['pollo, descongelado', 'pollo'],
    ['ground beef, thawed out', 'ground beef'],
  ])('%s is one food, in the fridge', async (text, name) => {
    const { names, item } = await add(text);
    expect(names).toEqual([name]);
    expect(item(name)?.location).toBe('fridge');
  });

  test('"thawed out" is the note, not a food called "out"', async () => {
    const { names, item, count } = await add('ground beef thawed out, milk');
    expect(names).toEqual(['ground beef', 'milk']);
    expect(count).toBe(2);
    expect(item('ground beef')).toMatchObject({ location: 'fridge', notes: 'thawed out' });
  });
});
