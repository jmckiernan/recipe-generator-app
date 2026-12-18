// Prices you paid: reading what a receipt said, pack sizes, adding up what you spent,
// your price for a food (domain/cost), and the Spending page's figures.

import {
  cleanCurrency,
  cleanPrice,
  cleanText,
  cleanWeight,
  formatMoney,
  isoDay,
  monthStart,
  orderStore,
  parseSize,
  parseTypedPrice,
  receiptDate,
  sameSize,
  sameText,
  spentBetween,
  spentByMonth,
  spentThisWeek,
  weekStart,
  type Purchase,
} from '../src/domain/prices';
import {
  amountCost,
  costPerServing,
  FACTOR_RANGE,
  ingredientCost,
  itemCost,
  itemValue,
  pricedFoods,
  pricesNote,
  purchaseFactor,
  setPriceBook,
  typicalCostOf,
  wasteCost,
  yourFactor,
  yourPrice,
} from '../src/domain/cost';
import { mealsCooked, perPound, pricesByFood, spendingSummary } from '../src/domain/spending';
import type { LogEvent } from '../src/domain/insights';
import type { Recipe } from '../src/domain/types';

let n = 0;
const daysAgo = (d: number, from = new Date()) => isoDay(new Date(from.getFullYear(), from.getMonth(), from.getDate() - d));
const buy = (p: Partial<Purchase> & Pick<Purchase, 'name' | 'paid'>): Purchase => ({
  uid: `p${++n}`,
  count: 1,
  boughtAt: daysAgo(2),
  source: 'receipt',
  currency: 'USD',
  ...p,
});

afterEach(() => setPriceBook([]));

describe('reading a receipt', () => {
  it('keeps real prices, to the cent', () => {
    expect(cleanPrice(3.49)).toBe(3.49);
    expect(cleanPrice(3.499)).toBe(3.5);
    expect(cleanPrice('$3.49')).toBe(3.49);
    expect(cleanPrice('3,49')).toBe(3.49);
    expect(cleanPrice(0)).toBeUndefined(); // unreadable
    expect(cleanPrice(-1)).toBeUndefined();
    expect(cleanPrice(12000)).toBeUndefined();
    expect(cleanPrice('abc')).toBeUndefined();
    expect(cleanPrice(NaN)).toBeUndefined();
  });

  it('reads a typed price', () => {
    expect(parseTypedPrice('4')).toBe(4);
    expect(parseTypedPrice(' $12.5 ')).toBe(12.5);
    expect(parseTypedPrice('1.2.3')).toBeUndefined();
    expect(parseTypedPrice('')).toBeUndefined();
  });

  it('cleans weights, text and currencies', () => {
    expect(cleanWeight(2.345678)).toBe(2.346);
    expect(cleanWeight(0)).toBeUndefined();
    expect(cleanWeight('2')).toBeUndefined();
    expect(cleanText('  Trader   Joe’s ', 60)).toBe('Trader Joe’s');
    expect(cleanText('   ', 60)).toBeUndefined();
    expect(cleanText('x'.repeat(100), 30)).toHaveLength(30);
    expect(cleanCurrency('usd')).toBe('USD');
    expect(cleanCurrency('dollars')).toBeUndefined();
  });

  it('names an online order by the store and the app it came through', () => {
    expect(orderStore('Safeway', 'Instacart')).toBe('Safeway · Instacart');
    expect(orderStore('Walmart', 'Walmart')).toBe('Walmart');
    expect(orderStore('Amazon Fresh', 'Amazon')).toBe('Amazon Fresh');
    expect(orderStore('', 'Instacart')).toBe('Instacart');
    expect(orderStore(' Kroger ', '')).toBe('Kroger');
    expect(orderStore(undefined, 3)).toBe('');
    expect(orderStore('A'.repeat(50), 'Instacart').length).toBeLessThanOrEqual(60);
  });

  it('takes the receipt date only when it is a real, recent day', () => {
    const today = new Date(2026, 11, 16);
    expect(receiptDate('2026-12-14', today)).toBe('2026-12-14');
    expect(receiptDate('2026-12-16', today)).toBe('2026-12-16');
    expect(receiptDate('2026-12-17', today)).toBeUndefined(); // the future
    expect(receiptDate('2024-01-01', today)).toBeUndefined(); // too old: a misread
    expect(receiptDate('2026-02-30', today)).toBeUndefined();
    expect(receiptDate('12/14/2026', today)).toBeUndefined();
    expect(receiptDate(undefined, today)).toBeUndefined();
  });

  it('formats what you paid', () => {
    expect(formatMoney(3.5)).toBe('$3.50');
    expect(formatMoney(1240)).toBe('$1,240.00');
    expect(formatMoney(0.005)).toBe('$0.01');
  });
});

describe('pack sizes', () => {
  it('reads weights, volumes and counts', () => {
    expect(parseSize('32 oz')).toEqual({ family: 'weight', value: 32 });
    expect(parseSize('2 lb')).toEqual({ family: 'weight', value: 32 });
    expect(parseSize('1 gal')).toEqual({ family: 'volume', value: 768 });
    expect(parseSize('half gallon')).toEqual({ family: 'volume', value: 384 });
    expect(parseSize('64 fl oz')).toEqual({ family: 'volume', value: 384 });
    expect(parseSize('12 ct')).toEqual({ family: 'count', value: 12 });
    expect(parseSize('18-pack')).toEqual({ family: 'count', value: 18 });
    expect(parseSize('dozen')).toEqual({ family: 'count', value: 12 });
    expect(parseSize('1/2 gal')).toEqual({ family: 'volume', value: 384 });
    expect(parseSize('500 g')?.value).toBeCloseTo(17.64, 1);
    expect(parseSize('family size')).toBeUndefined();
    expect(parseSize(undefined)).toBeUndefined();
  });

  it('tells the same product and store', () => {
    expect(sameSize('32 oz', '2 lb')).toBe(true);
    expect(sameSize('16 oz', '1 lb')).toBe(true);
    expect(sameSize('32 oz', '24 oz')).toBe(false);
    expect(sameSize('32 oz', '32 fl oz')).toBe(false);
    expect(sameSize('family size', 'Family Size')).toBe(true);
    expect(sameText("Trader Joe's", 'TRADER JOES')).toBe(true);
    expect(sameText('Safeway', undefined)).toBe(false);
  });
});

describe('what you spent', () => {
  const today = new Date(2026, 11, 16); // a Wednesday
  const list = [
    buy({ name: 'milk', paid: 3.49, boughtAt: '2026-12-14', receipt: 'r1' }),
    buy({ name: 'egg', paid: 3.99, count: 12, boughtAt: '2026-12-14', receipt: 'r1' }),
    buy({ name: 'bread', paid: 2.5, boughtAt: '2026-12-12', receipt: 'r2' }), // last Saturday
    buy({ name: 'apple', paid: 4, boughtAt: '2026-11-20', receipt: 'r3' }),
    buy({ name: 'cheese', paid: 5, boughtAt: '2026-12-15', source: 'typed', store: 'Aldi' }),
    buy({ name: 'bread', paid: 3, boughtAt: '2026-12-15', source: 'typed', store: 'ALDI' }), // the same trip
    buy({ name: 'butter', paid: 4, boughtAt: '2026-12-15', currency: 'EUR', receipt: 'r4' }),
  ];

  it('weeks start on Sunday, months on the 1st', () => {
    expect(weekStart(today)).toBe('2026-12-13');
    expect(weekStart(new Date(2026, 11, 13))).toBe('2026-12-13');
    expect(monthStart(today)).toBe('2026-12-01');
    expect(monthStart(new Date(2026, 0, 5), 1)).toBe('2025-12-01');
  });

  it('adds up dollars by receipt, leaving out other currencies', () => {
    expect(spentBetween(list, '2026-12-01')).toEqual({ spent: 17.98, lines: 5, trips: 3 });
    expect(spentThisWeek(list, today)).toBeCloseTo(15.48);
    const { month, lastMonth } = spentByMonth(list, today);
    expect(month.spent).toBeCloseTo(17.98);
    expect(lastMonth).toEqual({ spent: 4, lines: 1, trips: 1 });
  });
});

describe('your price for a food', () => {
  it('compares what you paid with typical for the same amount', () => {
    // Chicken breast is $4.50 a lb typical.
    expect(typicalCostOf({ name: 'chicken breast', count: 1, weightLb: 2 })).toEqual({ cost: 9, table: true });
    expect(typicalCostOf({ name: 'chicken breast', count: 1, size: '2 lb' })).toEqual({ cost: 9, table: true });
    // Eggs are 25¢ each: a 12 ct pack read as 12 eggs, or as one pack.
    expect(typicalCostOf({ name: 'egg', count: 12, size: '12 ct' })?.cost).toBeCloseTo(3);
    expect(typicalCostOf({ name: 'egg', count: 1, size: '12 ct' })?.cost).toBeCloseTo(3);
    // Milk is 25¢ a cup: a gallon is 16 cups.
    expect(typicalCostOf({ name: 'milk', count: 1, size: '1 gal' })?.cost).toBeCloseTo(4);
    // Bananas by the pound with a count: priced by the banana.
    expect(typicalCostOf({ name: 'banana', count: 6, weightLb: 2.7 })?.cost).toBeCloseTo(1.8);
    // A pack with no size of a food priced by the pound can't be compared.
    expect(typicalCostOf({ name: 'chicken breast', count: 1 })).toBeUndefined();
  });

  it('skips a price that looks misread', () => {
    expect(purchaseFactor(buy({ name: 'chicken breast', paid: 7.2, weightLb: 2 }))).toBeCloseTo(0.8);
    expect(purchaseFactor(buy({ name: 'chicken breast', paid: 40, weightLb: 2 }))).toBeUndefined();
    expect(purchaseFactor(buy({ name: 'chicken breast', paid: 1, weightLb: 2 }))).toBeUndefined();
    expect(purchaseFactor(buy({ name: 'chicken breast', paid: 7.2, weightLb: 2, currency: 'EUR' }))).toBeUndefined();
    expect(FACTOR_RANGE.max).toBe(3);
  });

  it('uses the same brand and size first, then the same store, then any', () => {
    setPriceBook([
      buy({ name: 'chicken breast', paid: 7.2, weightLb: 2, brand: 'Kirkland', size: '2 lb', store: 'Costco', boughtAt: daysAgo(1) }), // 0.8
      buy({ name: 'boneless skinless chicken breasts', paid: 13.5, weightLb: 2, store: 'Safeway', boughtAt: daysAgo(3) }), // 1.5
      buy({ name: 'chicken breast', paid: 9, weightLb: 2, store: 'Safeway', boughtAt: daysAgo(5) }), // 1.0
    ]);
    expect(yourPrice('chicken breast', { brand: 'KIRKLAND', size: '32 oz' })?.factor).toBeCloseTo(0.8);
    expect(yourPrice('chicken breast', { store: 'safeway' })?.factor).toBeCloseTo(1.25);
    expect(yourPrice('chicken breast')?.factor).toBeCloseTo(1); // middle of 0.8, 1.5, 1.0
    expect(yourPrice('chicken breast', { brand: 'Perdue' })?.factor).toBeCloseTo(1); // no Perdue: any
    expect(yourPrice('chicken breast')?.from).toHaveLength(3);
  });

  it('says a price is comparable with typical only when the table lists the food', () => {
    // Trader Joe's, Dec 15: blueberries and cold-pressed juice aren't in the table, so
    // their "typical" was the berries and juice food groups' rough guesses ($4, $3).
    setPriceBook([
      buy({ name: 'blueberry', paid: 6.99, store: "Trader Joe's", boughtAt: daysAgo(2) }),
      buy({ name: 'cold pressed green juice', paid: 8.58, count: 2, boughtAt: daysAgo(2) }),
      buy({ name: 'cold pressed green juice', paid: 5.99, boughtAt: daysAgo(2) }),
      buy({ name: 'milk', paid: 4.49, size: '1 gal', boughtAt: daysAgo(2) }),
    ]);
    // Still your price for estimates...
    expect(yourPrice('blueberry')?.factor).toBeCloseTo(1.75);
    expect(yourPrice('cold pressed green juice')?.factor).toBeCloseTo(1.715);
    // ...but not something to call "75% above typical".
    expect(yourPrice('blueberry')?.comparable).toBe(false);
    expect(yourPrice('cold pressed green juice')?.comparable).toBe(false);
    // Milk is in the table, by the cup: a gallon is a fair comparison.
    expect(yourPrice('milk')).toMatchObject({ comparable: true });
    expect(yourPrice('milk')?.factor).toBeCloseTo(1.1225);
  });

  it('matches strictly: a chicken breast price never prices rotisserie chicken', () => {
    setPriceBook([buy({ name: 'chicken breast', paid: 13.5, weightLb: 2 })]);
    expect(yourPrice('chicken breast')).toBeDefined();
    expect(yourPrice('rotisserie chicken')).toBeUndefined();
    expect(yourPrice('chicken thigh')).toBeUndefined();
    expect(yourFactor('rotisserie chicken')).toBe(1);
  });

  it('uses the last 3 purchases from the past six months', () => {
    setPriceBook([
      buy({ name: 'milk', paid: 2, size: '1 gal', boughtAt: daysAgo(1) }), // 0.5
      buy({ name: 'milk', paid: 2.4, size: '1 gal', boughtAt: daysAgo(10) }), // 0.6
      buy({ name: 'milk', paid: 2.8, size: '1 gal', boughtAt: daysAgo(20) }), // 0.7
      buy({ name: 'milk', paid: 8, size: '1 gal', boughtAt: daysAgo(30) }), // 2.0, a 4th: left out
    ]);
    expect(yourFactor('milk')).toBeCloseTo(0.6);
    setPriceBook([buy({ name: 'milk', paid: 2, size: '1 gal', boughtAt: daysAgo(200) })]);
    expect(yourPrice('milk')).toBeUndefined();
  });

  it('feeds recipe costs, the value of food and the count of priced foods', () => {
    const chicken = { name: 'chicken breast', use: 'all' as const, amount: '1 lb' };
    expect(ingredientCost(chicken)).toBeCloseTo(4.5);
    const recipe: Pick<Recipe, 'ingredients' | 'kind' | 'servings'> = { kind: 'assembly', servings: 1, ingredients: [{ ...chicken, optional: false }] };
    const before = costPerServing(recipe);
    expect(pricesNote()).toMatch(/receipt/);
    setPriceBook([buy({ name: 'chicken breast', paid: 18, weightLb: 2 })]); // 2× typical
    expect(ingredientCost(chicken)).toBeCloseTo(9);
    expect(before).toBeCloseTo(4.5);
    expect(costPerServing(recipe)).toBeCloseTo(9);
    expect(itemCost('chicken breast')).toBeCloseTo(4.5 * 1.5 * 2);
    expect(amountCost('chicken breast', 1, 'half')).toBeCloseTo(4.5 * 1.5);
    expect(pricedFoods()).toBe(1);
    expect(pricesNote()).toMatch(/1 food/);
  });
});

describe('food off a receipt is worth what you paid', () => {
  const eggs = buy({ uid: 'eggs-1', name: 'egg', paid: 6, count: 12, size: '12 ct' });
  const steak = buy({ uid: 'steak-1', name: 'steak', paid: 20, weightLb: 1.6 });

  it('by how much of it is left', () => {
    setPriceBook([eggs, steak]);
    expect(itemValue({ name: 'egg', count: 12, qtyLevel: 'full', priceId: 'eggs-1' })).toBeCloseTo(6);
    expect(itemValue({ name: 'egg', count: 6, qtyLevel: 'full', priceId: 'eggs-1' })).toBeCloseTo(3);
    expect(itemValue({ name: 'steak', count: 1, qtyLevel: 'half', priceId: 'steak-1' })).toBeCloseTo(10);
    // A price that was removed: the usual estimate.
    expect(itemValue({ name: 'egg', count: 12, qtyLevel: 'full', priceId: 'gone' })).toBeCloseTo(amountCost('egg', 12, 'full'));
  });

  it('and so is tossed food', () => {
    setPriceBook([steak]);
    const now = new Date();
    const log: LogEvent[] = [
      { name: 'steak', outcome: 'tossed', loggedAt: now.toISOString(), count: 1, qtyLevel: 'half', priceId: 'steak-1' },
      { name: 'steak', outcome: 'used', loggedAt: now.toISOString(), count: 1, qtyLevel: 'full', priceId: 'steak-1' },
    ];
    expect(wasteCost(log, now).month).toBeCloseTo(10);
  });
});

describe('the Spending page', () => {
  const today = new Date();
  const purchases = [
    buy({ name: 'steak', paid: 20, weightLb: 1.6, boughtAt: isoDay(today), uid: 'steak-2', receipt: 'r1', store: 'Safeway' }),
    buy({ name: 'milk', paid: 3.5, size: '1 gal', boughtAt: isoDay(today), receipt: 'r1' }),
    buy({ name: 'milk', paid: 3, size: '1 gal', boughtAt: daysAgo(40, today) }),
    buy({ name: 'butter', paid: 4, currency: 'EUR' }),
  ];

  it('sums this month and the share tossed', () => {
    setPriceBook(purchases);
    const log: LogEvent[] = [{ name: 'steak', outcome: 'tossed', loggedAt: today.toISOString(), count: 1, qtyLevel: 'half', priceId: 'steak-2' }];
    const s = spendingSummary(purchases, log, today);
    expect(s.month.spent).toBeCloseTo(23.5);
    expect(s.wastedMonth).toBeCloseTo(10);
    expect(s.wasteShare).toBe(43);
    expect(spendingSummary([], [], today).wasteShare).toBeUndefined();
  });

  it('lists prices by food, newest first, in dollars only', () => {
    setPriceBook(purchases);
    const foods = pricesByFood(purchases, today);
    expect(foods.map((f) => f.key).sort()).toEqual(['milk', 'steak']);
    const milk = foods.find((f) => f.key === 'milk')!;
    expect(milk.purchases.map((p) => p.paid)).toEqual([3.5, 3]);
    expect(milk.yours?.factor).toBeCloseTo((3.5 / 4 + 3 / 4) / 2);
    expect(perPound({ paid: 20, weightLb: 1.6 })).toBeCloseTo(12.5);
    expect(perPound({ paid: 3 })).toBeUndefined();
  });

  it('prices the meals you cooked this month', () => {
    const recipe = { id: 'r1', title: 'Steak night', kind: 'assembly', servings: 4, ingredients: [{ name: 'milk', use: 'all', amount: '2 cups', optional: false }] } as unknown as Recipe;
    const cooks = [
      { recipeId: 'r1', title: 'Steak night', cookedAt: today.toISOString() },
      { recipeId: 'r1', title: 'Steak night', cookedAt: today.toISOString() },
      { recipeId: 'gone', title: 'Old', cookedAt: today.toISOString() },
    ];
    const meals = mealsCooked(cooks as never, (id) => (id === 'r1' ? recipe : undefined), today);
    expect(meals).toHaveLength(1);
    expect(meals[0]).toMatchObject({ recipeId: 'r1', times: 2, servings: 4 });
    expect(meals[0].batch).toBeCloseTo(meals[0].perServing * 4);
  });
});
