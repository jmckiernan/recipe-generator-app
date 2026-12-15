// Amounts, markup and dates as people type them in the add boxes (src/domain/typedAmount.ts,
// read by quick add and the note reader): a measure goes in the food's size, never its name;
// "1/2 onion" is how much, not January 2; "milk, milk" is one food; names stay a sane length.

import { readFoodText } from '../src/domain/foodText';
import { parseQuickAdd } from '../src/domain/quickAdd';
import { parseNote } from '../src/domain/noteParser';
import { capName, NAME_MAX, plainTyped } from '../src/domain/typedAmount';
import { setLanguage } from '../src/i18n';

const today = new Date('2026-12-15T12:00:00');
const read = (text: string) => readFoodText(text, { today });
const one = (text: string) => {
  const foods = read(text);
  expect(foods).toHaveLength(1);
  return foods[0];
};

describe('typed text made plain', () => {
  test.each([
    ['<b>milk</b>', ' milk '],
    ['½ cup milk', ' 1/2 cup milk'],
    ['1½ cups flour', '1 1/2 cups flour'],
    ['1 ¼ lb beef', '1 1/4 lb beef'],
    ['1,5 kg rice', '1.5 kg rice'],
    ['1,000 g flour', '1000 g flour'],
    ['half a dozen eggs', '6 eggs'],
    ['a dozen and a half eggs', '18 eggs'],
    ['2 dozen and a half eggs', '30 eggs'],
    ['1.5 dozen eggs', '18 eggs'],
    ['una docena y media de huevos', '18 huevos'],
    ['one and a half pounds of beef', '1.5 pounds of beef'],
  ])('%s', (typed, plain) => {
    expect(plainTyped(typed)).toBe(plain);
  });

  test('dates, lists and half and half are left alone', () => {
    for (const s of ['cream cheese best by Jan 4, 2027', 'milk, eggs', 'half and half', '2 onions,3 carrots', 'mac and cheese']) {
      expect(plainTyped(s)).toBe(s);
    }
  });
});

describe('a measure is the size, not part of the name', () => {
  test.each([
    ['1.5 kg rice', 'rice', '1.5 kg'],
    ['1,5 kg rice', 'rice', '1.5 kg'],
    ['½ cup milk', 'milk', '1/2 cup'],
    ['1/2 lb butter', 'butter', '1/2 lb'],
    ['1 1/2 cups flour', 'flour', '1 1/2 cups'],
    ['1 1/2 lb ground beef', 'ground beef', '1 1/2 lb'],
    ['1/2 gallon milk', 'milk', 'half gallon'],
    ['2 cups rice', 'rice', '2 cups'],
    ['3 tbsp soy sauce', 'soy sauce', '3 tbsp'],
    ['500 g pasta', 'pasta', '500 g'],
    ['200g cheese', 'cheese', '200 g'],
    ['2 pounds chicken', 'chicken', '2 lb'],
    ['two cups of rice', 'rice', '2 cups'],
    ['a pint of ice cream', 'ice cream', '1 pt'],
    ['one and a half pounds of beef', 'beef', '1.5 lb'],
    ['1 kilo de arroz', 'arroz', '1 kg'],
    ['500 g de pasta', 'pasta', '500 g'],
  ])('%s → %s (%s)', (typed, name, size) => {
    expect(one(typed)).toMatchObject({ name, size, count: 1, qtyLevel: 'full' });
  });

  test('a measure with no amount just goes', () => {
    expect(one('half a cup of milk')).toMatchObject({ name: 'milk', qtyLevel: 'half' });
  });

  test('cup noodles are still a food', () => {
    expect(one('cup noodles').name).toBe('cup noodle');
    expect(one('2 cup noodles')).toMatchObject({ name: 'cup noodle', count: 2 });
  });

  test('the shopping list reads the same names', () => {
    expect(parseQuickAdd('1.5 kg rice, ½ cup milk, -3 eggs').map((e) => e.name)).toEqual(['rice', 'milk', 'egg']);
  });
});

describe('counts', () => {
  test.each([
    ['-3 eggs', 'egg', 3, 'full'],
    ['- milk', 'milk', 1, 'full'],
    ['• bread', 'bread', 1, 'full'],
    ['½ dozen eggs', 'egg', 6, 'full'],
    ['half a dozen eggs', 'egg', 6, 'full'],
    ['a dozen and a half eggs', 'egg', 18, 'full'],
    ['una docena y media de huevos', 'huevo', 18, 'full'],
    ['1.5 onions', 'onion', 2, 'half'],
  ])('%s → %s × %d', (typed, name, count, qtyLevel) => {
    expect(one(typed)).toMatchObject({ name, count, qtyLevel });
  });
});

describe('how many, as people say it', () => {
  afterEach(() => setLanguage('en'));
  const counted = (text: string) => read(text).map((f) => `${f.name} · ${f.count}`);

  test.each([
    ['a couple of apples', 'apple · 2'],
    ['a couple apples', 'apple · 2'],
    ['a few carrots', 'carrot · 3'],
    ['several apples', 'apple · 3'],
    ['a pair of avocados', 'avocado · 2'],
    ['a half dozen eggs', 'egg · 6'],
    ['twelve eggs', 'egg · 12'],
    ['twenty eggs', 'egg · 20'],
    ['doce huevos', 'huevo · 12'],
    ['unas cuantas zanahorias', 'zanahoria · 3'],
    ['media docena de huevos', 'huevo · 6'],
    ['eggs x2', 'egg · 2'],
    ['eggs ×3', 'egg · 3'],
    ['eggs (2)', 'egg · 2'],
    ['x2 eggs', 'egg · 2'],
    ['2-3 eggs', 'egg · 2'],
    ['2 to 3 eggs', 'egg · 2'],
    ['１２ eggs', 'egg · 12'],
    ['١٢ eggs', 'egg · 12'],
    ['apple(s)', 'apple · 1'],
    ['mac & cheese', 'mac and cheese · 1'],
    ['mac and cheese', 'mac and cheese · 1'],
  ])('%s → %s', (typed, food) => {
    expect(counted(typed)).toEqual([food]);
  });

  test('with details too (read by the note reader)', () => {
    expect(counted('a couple of apples, opened')).toEqual(['apple · 2']);
    expect(counted('twelve eggs best by Jan 4')).toEqual(['egg · 12']);
    expect(counted('eggs x2 best by Jan 4')).toEqual(['egg · 2']);
    expect(counted('2-3 eggs best by Jan 4')).toEqual(['egg · 2']);
    expect(counted('milk\ndoce huevos')).toEqual(['milk · 1', 'huevo · 12']);
    setLanguage('es');
    expect(counted('una docena de huevos, vence el 4 de enero')).toEqual(['huevo · 12']);
    expect(counted('dos pechugas de pollo, caducan el 4 de enero')).toEqual(['pechuga de pollo · 2']);
  });

  test('a number word that is part of a name stays in it', () => {
    expect(counted('four cheese ravioli')).toEqual(['four cheese ravioli · 1']);
    expect(counted('tres leches cake')).toEqual(['tres leches cake · 1']);
    expect(counted('three bean salad, opened')).toEqual(['three bean salad · 1']);
    // "Once" and "quince" are numbers only in Spanish.
    expect(counted('quince')).toEqual(['quince · 1']);
    setLanguage('es');
    expect(counted('quince huevos')).toEqual(['huevo · 15']);
  });

  test('what names no food adds nothing', () => {
    for (const text of ['a', 'the', 'an', 'some', 'el', '12', '3', '1.5', 'twelve', 'dozen', 'a few', 'a couple', '0 eggs', 'eggs x0', '2-3', 'frozen', 'best by Jan 4', '12\nthe', '🥚', '—', '١٢']) {
      expect(read(text)).toEqual([]);
    }
    expect(parseQuickAdd('a, the, 12, milk').map((e) => e.name)).toEqual(['milk']);
    // A zero that is part of the name.
    expect(counted('0 sugar ketchup')).toHaveLength(1);
  });
});

describe('a fraction at the start is how much, not a date', () => {
  test.each([
    ['1/2 onion', 'onion', 'half'],
    ['1/4 onion', 'onion', 'little'],
    ['3/4 bottle ketchup', 'ketchup', 'full'],
  ])('%s', (typed, name, qtyLevel) => {
    const food = one(typed);
    expect(food).toMatchObject({ name, qtyLevel, expiryEstimated: true });
    expect(food.dateKind).toBe('estimated');
  });

  test('after a date word it is a date', () => {
    expect(one('milk best by 1/2')).toMatchObject({ name: 'milk', expiresAt: '2027-01-02', expiryEstimated: false });
    expect(one('12/20 milk')).toMatchObject({ name: 'milk', expiresAt: '2026-12-20' });
  });
});

describe('dates said in words', () => {
  test.each([
    ['chicken use by tomorrow', 'chicken', '2026-12-16'],
    ['milk expires tomorrow', 'milk', '2026-12-16'],
    ['yogurt use by today', 'yogurt', '2026-12-15'],
    ['salsa expires in 3 days', 'salsa', '2026-12-18'],
    ['hummus use by next week', 'hummus', '2026-12-22'],
    // Tuesday, December 15, 2026: Friday is the 18th.
    ['chicken use by Friday', 'chicken', '2026-12-18'],
    ['leche vence mañana', 'leche', '2026-12-16'],
    ['yogur caduca en 3 días', 'yogur', '2026-12-18'],
  ])('%s', (typed, name, date) => {
    expect(one(typed)).toMatchObject({ name, expiresAt: date, expiryEstimated: false });
  });

  test('Spanish opened and expired words are read too', () => {
    expect(one('leche abierta')).toMatchObject({ name: 'leche', opened: true });
    expect(one('yogur caducado').name).toBe('yogur');
  });
});

describe('markup is only text', () => {
  test.each([
    ['<b>milk</b>', ['milk']],
    ['<script>alert(1)</script>', ['alert']],
    ['<img src=x onerror=alert(1)>, eggs', ['egg']],
  ])('%s', (typed, names) => {
    expect(read(typed).map((f) => f.name)).toEqual(names);
  });
});

describe('the same food twice in one go', () => {
  test('is one food with both counts', () => {
    expect(read('milk, milk').map((f) => [f.name, f.count])).toEqual([['milk', 2]]);
    expect(read('2 eggs, eggs, milk').map((f) => [f.name, f.count])).toEqual([['egg', 3], ['milk', 1]]);
  });

  test('stays apart when something about them differs', () => {
    expect(read('milk, milk best by Jan 4').map((f) => f.name)).toEqual(['milk', 'milk']);
    expect(read('milk, half a milk').map((f) => f.qtyLevel)).toEqual(['full', 'half']);
  });
});

describe('long names', () => {
  const long = 'very long cheese name '.repeat(40);

  test('are cut at a word', () => {
    expect(capName('short')).toBe('short');
    const cut = capName(long.trim());
    expect(cut.length).toBeLessThanOrEqual(NAME_MAX);
    expect(long.startsWith(cut)).toBe(true);
    expect(cut.endsWith(' ')).toBe(false);
  });

  test('in quick add, a pasted list and the shopping list', () => {
    expect(one(long).name.length).toBeLessThanOrEqual(NAME_MAX);
    expect(one(`${long} best by Jan 4`).name.length).toBeLessThanOrEqual(NAME_MAX);
    expect(parseNote(`${long}\nmilk`, { today }).map((n) => n.name.length <= NAME_MAX)).toEqual([true, true]);
    expect(parseQuickAdd(long)[0].name.length).toBeLessThanOrEqual(NAME_MAX);
  });
});
