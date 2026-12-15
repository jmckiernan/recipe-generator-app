import { parseNote, parseNoteLine, findDate, onlyDetails } from '../src/domain/noteParser';
import { classify, savedGroup, usualPlace } from '../src/domain/taxonomy';
import { itemMatches } from '../src/domain/inventory';
import { normalizeName } from '../src/domain/normalize';

const today = new Date('2026-12-12T12:00:00');
const line = (t: string, location: 'fridge' | 'freezer' | 'pantry' = 'fridge') => parseNoteLine(t, { location, today })!;

describe('reading dates', () => {
  test.each([
    ['best by 12/20/26', '2026-12-20', 'best-by'],
    ['Best buy February 5th 2027', '2027-02-05', 'best-by'],
    ['expires 12 14 2026', '2026-12-14', 'use-by'],
    ['use or freeze by 12/28/26', '2026-12-28', 'use-by'],
    ['used by January 26th, 2027', '2027-01-26', 'use-by'],
    ['expires February 15th. 2027', '2027-02-15', 'use-by'],
    ['best by May 2027', '2027-05-31', 'best-by'],
    ['packed on November 17th. 2026', '2026-11-17', 'packed'],
  ])('%s', (text, date, kind) => {
    const hit = findDate(text, today)!;
    expect(hit.date).toBe(date);
    expect(hit.kind).toBe(kind);
  });

  test('a date without a year is the next one coming', () => {
    expect(findDate('best by Jan 4', today)!.date).toBe('2027-01-04');
  });

  test('a date without a year that passed a few days ago is last year\'s across New Year', () => {
    const jan2 = new Date('2027-01-02T09:00:00');
    expect(findDate('best by Dec 30', jan2)!.date).toBe('2026-12-30');
    expect(findDate('best by 12/30', jan2)!.date).toBe('2026-12-30');
    expect(findDate('use by Dec 28', new Date('2027-01-10T09:00:00'))!.date).toBe('2026-12-28');
    expect(findDate('best by Dec 31', new Date('2027-02-10T09:00:00'))!.date).toBe('2026-12-31');
    // Further back than that, it's the next one coming, as in the rest of the year.
    expect(findDate('best by Nov 1', jan2)!.date).toBe('2027-11-01');
    expect(findDate('best by Jun 10', new Date('2027-06-15T09:00:00'))!.date).toBe('2027-06-10');
    expect(findDate('best by Apr 1', new Date('2027-06-15T09:00:00'))!.date).toBe('2028-04-01');
    expect(findDate('best by Jan 5', new Date('2026-12-20T09:00:00'))!.date).toBe('2027-01-05');
  });

  test('garbled dates are flagged, not guessed', () => {
    const i = line('Two Icelandic sky yogurt 5.3 Oz expires 15 2027');
    expect(i.issues.join(' ')).toMatch(/unclear date/i);
    expect(i.name).toBe('icelandic skyr yogurt');
    expect(i.count).toBe(2);
    expect(i.size).toBe('5.3 oz');
  });
});

describe('reading a line', () => {
  test('brand, size, count, sealed', () => {
    const i = line('Two Philadelphia 8 oz cream cheese');
    expect(i).toMatchObject({ name: 'cream cheese', count: 2, size: '8 oz', brand: 'Philadelphia', group: 'cheese' });
  });

  test('opened caps the date at the after-opening time', () => {
    const i = line('Daisy full fat sour cream opened, expires February 15th. 2027');
    expect(i.opened).toBe(true);
    expect(i.expiresAt < '2027-02-15').toBe(true);
    expect(i.brand).toBe('Daisy');
  });

  test('"with …" describes the food', () => {
    const i = line('Unopened chicken sausage with carrots, celery, onions and spices used by January 26th, 2027');
    expect(i.group).toBe('sausages');
    expect(i.opened).toBe(false);
    expect(i.expiresAt).toBe('2027-01-26');
  });

  test('packed-on dates are estimated forward', () => {
    const i = line('Organic tri-color 3 count bell peppers packed on November 17th. 2026');
    expect(i.count).toBe(3);
    expect(i.dateKind).toBe('packed');
    expect(i.expiryEstimated).toBe(true);
    expect(i.expiresAt > '2026-11-17').toBe(true);
  });

  test('use soon notes', () => {
    const i = line('Raw Argentine red shrimp, unopened, already showing some frostbite so should probably be used soon', 'freezer');
    expect(i.useSoon).toBe(true);
    expect(i.group).toBe('seafood');
    expect(i.notes).toMatch(/frostbite/);
  });

  test('numbers that are part of the name', () => {
    expect(line('Four cheese ravioli use or freeze by 12/28/26')).toMatchObject({ name: 'four cheese ravioli', count: 1 });
    expect(line('- 21 seasoning salute', 'pantry').name).toBe('21 seasoning salute');
    expect(line('7 layer dip')).toMatchObject({ name: '7 layer dip', count: 1 });
    expect(line('5 spice', 'pantry')).toMatchObject({ name: '5 spice', count: 1 });
  });

  test('a number before a plural is a count', () => {
    expect(line('2 onions use soon', 'pantry')).toMatchObject({ name: 'onion', count: 2, useSoon: true });
    expect(line('3 peppers opened')).toMatchObject({ name: 'pepper', count: 3, opened: true });
    expect(line('4 cheeses')).toMatchObject({ name: 'cheese', count: 4 });
  });

  test('box counts', () => {
    expect(line('Beignet mix, 1 box, 1 lb 12 oz', 'pantry')).toMatchObject({ name: 'beignet mix', count: 1, size: '1 lb 12 oz' });
  });

  test.each(['half and half opened', 'half & half opened', 'Half-and-Half opened'])('%s: the creamer, not half of something', (text) => {
    expect(line(text)).toMatchObject({ name: 'half and half', qtyLevel: 'full', opened: true, group: 'milk_cream', location: 'fridge' });
  });

  test('half and half with its other details', () => {
    expect(line('Organic half & half 32 oz best by 12/20/26')).toMatchObject({
      name: 'half and half',
      size: '32 oz',
      expiresAt: '2026-12-20',
      group: 'milk_cream',
      issues: [],
    });
    // How much is left still reads.
    expect(line('half and half, half left')).toMatchObject({ name: 'half and half', qtyLevel: 'half', group: 'milk_cream' });
  });

  // A half gallon is the size of the carton or jug, not half of one left.
  test.each(['milk half gallon', 'half gallon of milk', 'Half-gallon milk', 'half a gallon of milk', '1/2 gallon milk', 'milk ½ gal'])(
    '%s: a half gallon of milk',
    (text) => {
      const i = line(text);
      expect(i).toMatchObject({ name: 'milk', size: 'half gallon', qtyLevel: 'full', count: 1, group: 'milk_cream', issues: [] });
      expect(i.opened).toBeUndefined();
      // "1/2" isn't January 2.
      expect(i.printedDate).toBeUndefined();
    },
  );

  test('half gallons with their other details', () => {
    expect(line('Half gallon half and half')).toMatchObject({ name: 'half and half', size: 'half gallon', qtyLevel: 'full', group: 'milk_cream' });
    expect(line('2 half gallons of milk')).toMatchObject({ name: 'milk', size: 'half gallon', count: 2, qtyLevel: 'full' });
    expect(line('milk half gallon opened best by 12/20/26')).toMatchObject({ name: 'milk', size: 'half gallon', qtyLevel: 'full', opened: true });
    expect(line('leche medio galón')).toMatchObject({ name: 'leche', size: 'half gallon', qtyLevel: 'full' });
    // How much is left still reads.
    expect(line('milk, half gallon, half left')).toMatchObject({ name: 'milk', size: 'half gallon', qtyLevel: 'half', opened: true });
    const left = line('milk, half a gallon left');
    expect(left).toMatchObject({ name: 'milk', qtyLevel: 'half', opened: true });
    expect(left.size).toBeUndefined();
  });

  test('foods with "and" in their names have one name', () => {
    expect(line('Kraft Mac & Cheese 7.25 oz', 'pantry')).toMatchObject({ name: 'mac and cheese', size: '7.25 oz' });
    expect(line('mac-and-cheese opened', 'pantry')).toMatchObject({ name: 'mac and cheese', opened: true });
    expect(line('salt & vinegar chips best by 1/5/27', 'pantry')).toMatchObject({
      name: 'salt and vinegar chip',
      group: 'chips',
      printedDate: '2027-01-05',
    });
  });
});

describe('a whole note', () => {
  const note = `Fridge chef list

—--Refrigerator—----
Philadelphia 8 oz cream cheese
Two Philadelphia 8 oz cream cheese
Roasted garlic marinara sauce already opened

Freezer
12 oz organic strawberries, Trader Joe's

Pantry
Roasted garlic marinara sauce
Chopped Calabrian peppers, Italy`;
  const items = parseNote(note, { today });

  test('skips the title and reads headings', () => {
    expect(items.map((i) => i.name)).not.toContain('fridge chef list');
    expect(items.find((i) => i.name === 'strawberry')).toMatchObject({ location: 'freezer', group: 'berries' });
  });

  test('combines the same food, keeps different ones apart', () => {
    expect(items.filter((i) => i.name === 'cream cheese')).toHaveLength(1);
    expect(items.find((i) => i.name === 'cream cheese')!.count).toBe(3);
    expect(items.filter((i) => i.name === 'roasted garlic marinara sauce')).toHaveLength(2);
  });

  test('drops the country of origin', () => {
    expect(items.find((i) => i.location === 'pantry' && i.name.includes('calabrian'))!.name).toBe('chopped calabrian pepper');
  });
});

describe('food groups', () => {
  test.each([
    ['peeled garlic cloves', 'alliums'],
    ['coconut aminos', 'condiments'],
    ['sweet potato fries', 'frozen_sides'],
    ['ghost pepper potato chips', 'chips'],
    ['apples and cinnamon instant oatmeal', 'breakfast'],
    ['chicken flautas', 'dumplings'],
    ['baby fruit and vegetable pouches', 'kids'],
    ['basmati rice', 'grains'],
    ['ground cloves', 'spices'],
    // Flour tortillas are tortillas, not flour.
    ['flour tortilla', 'tortillas'],
    ['almond flour tortilla', 'tortillas'],
    ['flour wraps', 'tortillas'],
    ['tortillas de harina', 'tortillas'],
    ['flour tortilla chips', 'chips'],
    ['flour', 'baking'],
    ['almond flour', 'baking'],
    // Chips named for their flavor are chips, not vinegar or sour cream; singular is how quick add names them.
    ['salt and vinegar chips', 'chips'],
    ['salt and vinegar chip', 'chips'],
    ['salt & vinegar chips', 'chips'],
    ['salt and pepper kettle chips', 'chips'],
    ['sour cream and onion chip', 'chips'],
    ['cheddar and sour cream chips', 'chips'],
    ['sour cream and onion dip', 'dips'],
    ['salt and vinegar seasoning', 'blends'],
    ['apple cider vinegar', 'oils'],
    // However "and" is spelled.
    ['salt-and-vinegar chips', 'chips'],
    ["salt 'n' vinegar chips", 'chips'],
    // Mac and cheese is pasta, as macaroni and cheese is, however it's spelled. Not cheese.
    ['mac and cheese', 'grains'],
    ['Mac & Cheese', 'grains'],
    ['mac-and-cheese', 'grains'],
    ["mac 'n' cheese", 'grains'],
    ['mac n cheese', 'grains'],
    ['kraft mac and cheese', 'grains'],
    ['white cheddar mac and cheese', 'grains'],
    ['macaroni and cheese', 'grains'],
    ['leftover mac and cheese', 'leftovers'],
  ])('%s → %s', (name, group) => {
    expect(classify(name)).toBe(group);
  });
});

describe('frozen food', () => {
  // Filed by what the food is, so frozen peas are still Vegetables and count for recipes
  // that call for peas. Where it lives is usualPlace's job: the freezer.
  test.each([
    ['frozen peas', 'veg'],
    // The singular name quick add saves.
    ['frozen pea', 'veg'],
    ['frozen corn', 'veg'],
    ['frozen berries', 'berries'],
    ['frozen berry', 'berries'],
    ['frozen pizza', 'frozen_meals'],
    // Mac and cheese is a frozen meal when it's frozen.
    ['frozen mac and cheese', 'frozen_meals'],
    ['mac and cheese (frozen)', 'frozen_meals'],
    ['Frozen Mac & Cheese', 'frozen_meals'],
    ['frozen macaroni and cheese', 'frozen_meals'],
    ['frozen shrimp', 'seafood'],
    ['frozen chicken breasts', 'poultry'],
    // Leafy greens has no freezer time; frozen greens keep like other frozen vegetables.
    ['frozen spinach', 'veg'],
    ['frozen chopped spinach', 'veg'],
    ['birds eye frozen spinach', 'veg'],
    ['espinacas congeladas', 'veg'],
  ])('%s → %s', (name, group) => {
    expect(classify(name)).toBe(group);
  });

  test('fresh food keeps its group', () => {
    expect(classify('spinach')).toBe('leafy');
    expect(classify('peas')).toBe('veg');
    expect(classify('pea')).toBe('veg');
    expect(classify('chícharos')).toBe('veg');
    expect(classify('pea protein')).toBe('other');
  });

  const place = (name: string) => usualPlace(name, classify(name));

  test.each([
    'frozen peas',
    'frozen pea',
    'frozen corn',
    'frozen berries',
    'frozen pizza',
    'frozen spinach',
    'frozen shrimp',
    'frozen mac and cheese',
    'frozen bread',
    'organic frozen blueberries',
    // "frozen" after a brand or after the food.
    'birds eye frozen peas',
    'great value frozen broccoli',
    'kirkland frozen blueberry',
    'chicken thighs frozen',
    'flash frozen salmon',
    'chícharos congelados',
    'espinacas congeladas',
    'pollo congelado',
  ])('%s lives in the freezer', (name) => {
    expect(place(name)).toBe('freezer');
  });

  test('fresh food, and food sold thawed, keep their usual place', () => {
    expect(place('peas')).toBe('fridge');
    expect(place('spinach')).toBe('fridge');
    expect(place('bread')).toBe('pantry');
    // Boxed mac and cheese, with the pasta.
    expect(place('mac and cheese')).toBe('pantry');
    expect(place('Kraft Mac & Cheese')).toBe('pantry');
    expect(place('previously frozen salmon')).toBe('fridge');
    expect(place('previously-frozen shrimp')).toBe('fridge');
    expect(place('fresh never frozen chicken')).toBe('fridge');
    expect(place('thawed frozen shrimp')).toBe('fridge');
    expect(place('frozen shrimp thawed')).toBe('fridge');
    expect(place('salmón previamente congelado')).toBe('fridge');
    expect(place('pollo nunca congelado')).toBe('fridge');
    expect(place('pollo descongelado')).toBe('fridge');
    expect(place('non-frozen chicken')).toBe('fridge');
  });

  test('"thawed" is a note, not part of the name, and the food goes in the fridge', () => {
    const read = (text: string) => parseNoteLine(text, { today })!;
    expect(read('ground beef, thawed')).toMatchObject({ name: 'ground beef', location: 'fridge', notes: 'thawed' });
    expect(read('frozen shrimp, defrosted')).toMatchObject({ name: 'frozen shrimp', location: 'fridge', notes: 'defrosted' });
    expect(read('steaks thawing in the fridge')).toMatchObject({ name: 'steak', location: 'fridge' });
    expect(read('pollo descongelado')).toMatchObject({ name: 'pollo', location: 'fridge' });
    expect(read('chicken thighs, thawed out')).toMatchObject({ name: 'chicken thigh', location: 'fridge', notes: 'thawed out' });
    // A thaw word alone describes the food before it.
    expect(onlyDetails('thawed')).toBe(true);
    expect(onlyDetails('defrosted')).toBe(true);
    expect(onlyDetails('thawed out')).toBe(true);
  });

  test('frozen food still counts for recipes that call for the food', () => {
    const have = (name: string) => ({ name, group: classify(name) });
    expect(itemMatches(have('frozen pea'), 'peas')).toBe(true);
    expect(itemMatches(have('frozen corn'), 'corn')).toBe(true);
    expect(itemMatches(have('frozen spinach'), 'spinach')).toBe(true);
    expect(itemMatches(have('frozen berry'), 'berry')).toBe(true);
    expect(itemMatches(have('frozen shrimp'), 'shrimp')).toBe(true);
  });

  test('a list puts frozen food in the freezer, unless a heading or the line says where', () => {
    const items = parseNote('Frozen peas\nMilk\nfrozen corn in the fridge\n\nFridge\nfrozen spinach', { today });
    expect(items.map((i) => [i.name, i.location])).toEqual([
      ['frozen pea', 'freezer'],
      ['milk', 'fridge'],
      ['frozen corn', 'fridge'],
      ['frozen spinach', 'fridge'],
    ]);
    // Vegetables keep 240 days in the freezer, 7 in the fridge.
    expect(items[0]).toMatchObject({ group: 'veg', expiresAt: '2027-08-09', expiryEstimated: true });
    expect(items[3]).toMatchObject({ group: 'veg', expiresAt: '2026-12-19' });
  });

  // "frozen" after the food goes first, so the name ends in the food: singular, and the same
  // name as "frozen chicken thighs". "chicken thighs frozen" didn't count for chicken thighs.
  test('"frozen" written after the food goes first in the name', () => {
    const read = (text: string) => parseNoteLine(text, { today })!;
    expect(read('chicken thighs (frozen)')).toMatchObject({ name: 'frozen chicken thigh', group: 'poultry', location: 'freezer' });
    expect(read('peas, frozen')).toMatchObject({ name: 'frozen pea', group: 'veg', location: 'freezer', expiresAt: '2027-08-09' });
    expect(read('shrimp - frozen')).toMatchObject({ name: 'frozen shrimp', group: 'seafood', location: 'freezer' });
    expect(read('salmon flash frozen')).toMatchObject({ name: 'flash frozen salmon', location: 'freezer' });
    // Sold thawed: left as written, in the fridge.
    expect(read('salmon, previously frozen')).toMatchObject({ name: 'salmon previously frozen', location: 'fridge' });
    expect(read('chicken, never frozen')).toMatchObject({ name: 'chicken never frozen', location: 'fridge' });
  });

  test.each([
    ['peas (frozen)', 'frozen pea'],
    ['Chicken Thighs, frozen', 'frozen chicken thigh'],
    ['shrimp - frozen', 'frozen shrimp'],
    ['frozen peas, frozen', 'frozen pea'],
    ['salmon, previously frozen', 'salmon previously frozen'],
    ['chicken non-frozen', 'chicken non-frozen'],
    ['unfrozen peas', 'unfrozen pea'],
    ['frozen yogurt', 'frozen yogurt'],
    ['frozen', 'frozen'],
  ])('normalizeName(%s) is %s', (raw, name) => {
    expect(normalizeName(raw)).toBe(name);
  });

  test('a list reads "chicken thighs (frozen)" as the same food as "frozen chicken thighs"', () => {
    const items = parseNote('frozen chicken thighs\nchicken thighs (frozen)', { today });
    expect(items).toEqual([expect.objectContaining({ name: 'frozen chicken thigh', count: 2, location: 'freezer' })]);
  });

  test('food saved with "frozen" last, before it went first, counts for recipes', () => {
    expect(itemMatches({ name: 'chicken thighs frozen', group: 'poultry' }, 'chicken thigh')).toBe(true);
    expect(itemMatches({ name: 'peas frozen', group: 'veg' }, 'peas')).toBe(true);
    expect(itemMatches({ name: 'blueberries frozen', group: 'berries' }, 'blueberry')).toBe(true);
  });
});

describe('fries and sides', () => {
  // Quick add saves the singular ("tater tots" → "tater tot"), which went to Other, or to the
  // onions for "onion ring" and "sweet potato fry": the fridge or the pantry, not the freezer.
  test.each([
    'tater tot',
    'tater tots',
    'hash brown',
    'hash browns',
    'hashbrown',
    'french fry',
    'french fries',
    'fry',
    'fries',
    'curly fry',
    'waffle fry',
    'crinkle cut fry',
    'steak fry',
    'onion ring',
    'onion rings',
    'sweet potato fry',
    'papas fritas',
  ])('%s is a frozen side, kept in the freezer', (name) => {
    expect(classify(name)).toBe('frozen_sides');
    expect(usualPlace(name, classify(name))).toBe('freezer');
  });

  test.each([
    ['stir fry sauce', 'sauces'],
    ['fry bread', 'bread'],
    ['french fry seasoning', 'blends'],
    ['onion', 'alliums'],
    ['sweet potato', 'alliums'],
    ['potato', 'alliums'],
  ])('%s → %s', (name, group) => {
    expect(classify(name)).toBe(group);
  });

  test.each(['stir fry', 'stir-fry vegetables', 'fish fry', 'fry sauce', 'deep fry oil'])('%s is not a side', (name) => {
    expect(classify(name)).not.toBe('frozen_sides');
  });
});

describe('"cream of" foods', () => {
  // Recipe lines can come through without "of" ("cream tartar").
  test.each([
    ['cream of tartar', 'baking'],
    ['cream tartar', 'baking'],
    ['Cream of Tartar', 'baking'],
    ['cream of wheat', 'breakfast'],
    ['cream wheat', 'breakfast'],
    ['cream of coconut', 'canned'],
    ['cream coconut', 'canned'],
    ['cream of mushroom soup', 'canned'],
    ['cream of celery soup', 'canned'],
    ['cream of mushroom', 'canned'],
    ['condensed cream of mushroom soup', 'canned'],
    ['cream mushroom soup', 'canned'],
    // Not chicken or fish either.
    ['cream of chicken soup', 'canned'],
    ['cream chicken soup', 'canned'],
    ['cream of shrimp soup', 'canned'],
  ])('%s → %s, not cream', (name, group) => {
    expect(classify(name)).toBe(group);
  });

  test.each([
    ['heavy cream', 'milk_cream'],
    ['whipping cream', 'milk_cream'],
    ['heavy whipping cream', 'milk_cream'],
    ['light cream', 'milk_cream'],
    ['cream', 'milk_cream'],
    ['creamer', 'milk_cream'],
    ['sour cream', 'milk_cream'],
    ['whipped cream', 'milk_cream'],
    ['half and half', 'milk_cream'],
    ['half & half', 'milk_cream'],
    ['half-and-half', 'milk_cream'],
    ["half 'n' half", 'milk_cream'],
    ['cream cheese', 'cheese'],
    ['ice cream', 'ice_cream'],
    ['coconut milk', 'canned'],
    // A soup needs "of" or "soup": this is a chicken dish.
    ['sour cream chicken', 'poultry'],
  ])('%s is still %s', (name, group) => {
    expect(classify(name)).toBe(group);
  });
});

describe('groups saved by an older version', () => {
  it('moves flour tortillas saved as Baking to Tortillas', () => {
    expect(savedGroup('baking', 'flour tortilla')).toBe('tortillas');
  });
  it('keeps every other saved group, including one you picked', () => {
    expect(savedGroup('baking', 'flour')).toBe('baking');
    expect(savedGroup('bread', 'flour tortilla')).toBe('bread');
    expect(savedGroup('poultry', 'chicken')).toBe('poultry');
  });
  it('reads the name when nothing usable is saved', () => {
    expect(savedGroup(null, 'flour tortilla')).toBe('tortillas');
    expect(savedGroup('no-such-group', 'cheddar')).toBe('cheese');
  });
  it('moves "cream of" foods saved as Milk & cream, Poultry or Seafood', () => {
    expect(savedGroup('milk_cream', 'cream of tartar')).toBe('baking');
    expect(savedGroup('milk_cream', 'cream tartar')).toBe('baking');
    expect(savedGroup('milk_cream', 'cream of wheat')).toBe('breakfast');
    expect(savedGroup('milk_cream', 'cream of coconut')).toBe('canned');
    expect(savedGroup('milk_cream', 'cream of mushroom soup')).toBe('canned');
    expect(savedGroup('poultry', 'cream of chicken soup')).toBe('canned');
    expect(savedGroup('seafood', 'cream of shrimp soup')).toBe('canned');
  });
  it('moves nothing else out of those groups', () => {
    expect(savedGroup('milk_cream', 'heavy cream')).toBe('milk_cream');
    // These read as Canned today, but they aren't "cream of" foods: kept where they were saved.
    expect(savedGroup('milk_cream', 'coconut milk')).toBe('milk_cream');
    expect(savedGroup('poultry', 'chicken broth')).toBe('poultry');
  });
  it('keeps a "cream of" food you filed somewhere else', () => {
    expect(savedGroup('spices', 'cream of tartar')).toBe('spices');
  });
});

describe('"cream of" foods in recipes', () => {
  const have = (saved: string, name: string) => ({ name, group: savedGroup(saved, name) });
  it('food saved in the old group still counts for recipes that call for it', () => {
    expect(itemMatches(have('milk_cream', 'cream of tartar'), 'cream of tartar')).toBe(true);
    expect(itemMatches(have('milk_cream', 'cream of wheat'), 'cream of wheat')).toBe(true);
    expect(itemMatches(have('milk_cream', 'cream of coconut'), 'cream of coconut')).toBe(true);
    expect(itemMatches(have('milk_cream', 'cream of mushroom soup'), 'cream of mushroom soup')).toBe(true);
    expect(itemMatches(have('poultry', 'cream of chicken soup'), 'cream of chicken soup')).toBe(true);
  });
  it('cream of tartar no longer counts as cream; real cream still does', () => {
    expect(itemMatches(have('milk_cream', 'cream of tartar'), 'cream')).toBe(false);
    expect(itemMatches({ name: 'cream of tartar' }, 'cream')).toBe(false);
    expect(itemMatches(have('milk_cream', 'heavy cream'), 'cream')).toBe(true);
  });
});

describe('flour tortillas in recipes', () => {
  test.each([
    ['flour tortilla', 'tortilla', true],
    ['almond flour tortilla', 'tortilla', true],
    ['tortilla', 'flour tortilla', true],
    ['flour tortilla', 'flour', false],
    ['flour', 'flour', true],
  ])('have %s, need %s → %s', (have, need, ok) => {
    expect(itemMatches({ name: have }, need)).toBe(ok);
  });
  it('a saved Baking group no longer hides them from tortilla recipes', () => {
    expect(itemMatches({ name: 'flour tortilla', group: savedGroup('baking', 'flour tortilla') }, 'tortilla')).toBe(true);
  });
});

describe('fixing unclear lines', () => {
  const { dateCandidates, suggestSplit } = require('../src/domain/noteParser');
  test('dictated dates run together', () => {
    expect(dateCandidates('Two Icelandic sky yogurt 5.3 Oz expires 15 2027', today)[0]).toBe('2027-01-05');
    expect(dateCandidates('best by 1215 2026', today)).toContain('2026-12-15');
    expect(dateCandidates('expires 115 2027', today)).toEqual(expect.arrayContaining(['2027-01-15', '2027-11-05']));
  });
  test('two foods on one line', () => {
    expect(suggestSplit('artichoke and jalapeno dip olive oil mayonnaise')).toEqual(['artichoke and jalapeno dip', 'olive oil mayonnaise']);
    expect(suggestSplit('cream cheese')).toBeUndefined();
  });
});
