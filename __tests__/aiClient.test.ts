// The app's AI client reads only answers of the right shape. An answer it can't
// use (null, a number, a list, recipes that aren't a list) gets a plain message,
// never a crash or a raw error.

import type { Filters, Profile } from '../src/domain/types';

// The client signs requests with Supabase; these tests are signed out.
jest.mock('../src/sync/supabase', () => ({ getSupabase: () => null }));

type Client = typeof import('../src/ai/client');

const UNEXPECTED = 'The AI sent back something unexpected. Try again.';

/** One photo of a paper receipt. */
const ONE = [{ imageBase64: 'abc', mediaType: 'image/jpeg' as const }];
/** What an answer without a kind (an older server) reads as. */
const GROCERY = { kind: 'grocery', sure: true };

describe('the AI client and odd answers', () => {
  const realFetch = global.fetch;
  let client: Client;
  let reply: { status: number; text: string };

  beforeAll(() => {
    process.env.EXPO_PUBLIC_AI_URL = 'https://app.test/api';
    jest.isolateModules(() => {
      client = require('../src/ai/client') as Client;
    });
    global.fetch = (async () => new Response(reply.text, { status: reply.status })) as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
    delete process.env.EXPO_PUBLIC_AI_URL;
  });

  const answer = (body: unknown, status = 200) => {
    reply = { status, text: typeof body === 'string' ? body : JSON.stringify(body) };
  };

  const profile = { staples: [], likes: [], dislikes: [], allergies: ['peanuts'], favoriteRestaurants: [] } as unknown as Profile;
  const ask = () =>
    client.generateRecipes({
      inventory: [],
      profile,
      ratings: [],
      ratedTitles: new Map(),
      recentCooks: [],
      filters: { canBuy: 0 } as unknown as Filters,
    });

  const soup = {
    title: 'Onion soup',
    minutes: 30,
    kind: 'recipe',
    cuisine: 'French',
    tags: ['dinner'],
    ingredients: [{ name: 'onions', use: 'all', optional: false, amount: '3' }],
    steps: ['Cook the onions.'],
    why: 'Uses your onions.',
    servings: 2,
    copycat: null,
    nutrition: null,
  };

  test.each([
    ['null', 'null'],
    ['a number', '42'],
    ['a string', '"recipes"'],
    ['a list', '[]'],
    ['recipes that are not a list', '{"recipes":"soup"}'],
    ['recipes that are not recipes', '{"recipes":[1, "soup", null]}'],
    ['a recipe without ingredients', '{"recipes":[{"title":"Soup"}]}'],
  ])('%s: says the answer was unexpected', async (_, text) => {
    answer(text);
    await expect(ask()).rejects.toThrow(UNEXPECTED);
  });

  test('an error answer that is not JSON-object shaped says which status, not "[object Object]"', async () => {
    answer('null', 500);
    await expect(ask()).rejects.toThrow('AI server error 500');
    answer({ error: { code: 1 } }, 500);
    await expect(ask()).rejects.toThrow('AI server error 500');
  });

  test('good recipes are kept and odd ones dropped; odd fields are fixed', async () => {
    answer({
      recipes: [soup, { title: 'No list', ingredients: 'onion' }, { ...soup, title: 'Soup 2', tags: 'dinner', steps: [1, 'Stir.'], nutrition: { kcal: 'lots' } }],
      tryNext: [{ ingredient: 'leeks', why: 'They go with onions.' }, 'chives', null],
    });
    const out = await ask();
    expect(out.recipes.map((r) => r.title)).toEqual(['Onion soup', 'Soup 2']);
    expect(out.recipes[0]).toMatchObject({ source: 'ai', minutes: 30, servings: 2, ingredients: [{ name: 'onion', use: 'all', amount: '3' }] });
    expect(out.recipes[1]).toMatchObject({ tags: [], steps: ['Stir.'] });
    expect(out.recipes[1].nutrition).toBeUndefined();
    expect(out.tryNext).toEqual([{ ingredient: 'leeks', why: 'They go with onions.' }]);
    expect(out.blocked).toBe(0);
  });

  test('no recipes at all is still an empty answer, not an error', async () => {
    answer({ recipes: [], tryNext: [] });
    expect((await ask()).recipes).toEqual([]);
    answer({});
    expect((await ask()).recipes).toEqual([]);
  });

  test('allergies are still checked on recipes that pass', async () => {
    answer({ recipes: [soup, { ...soup, title: 'Satay', ingredients: [{ name: 'peanuts', use: 'some', optional: false }] }] });
    const out = await ask();
    expect(out.recipes.map((r) => r.title)).toEqual(['Onion soup']);
    expect(out.blocked).toBe(1);
  });

  test('a recipe from an idea: an odd one is unexpected, a good one has no id yet', async () => {
    const idea = () => client.recipeFromIdea({ dish: 'Onion soup', inventory: [], profile });
    answer({ recipes: [{ title: 'Soup', ingredients: 'onion' }] });
    await expect(idea()).rejects.toThrow(UNEXPECTED);
    answer({ recipes: [] });
    await expect(idea()).rejects.toThrow('The AI didn’t send back a recipe. Try again.');
    answer({ recipes: [soup] });
    expect(await idea()).toMatchObject({ id: '', title: 'Onion soup', source: 'user' });
  });

  test('recipe-site search keeps only results with a web link', async () => {
    answer({
      recipes: [
        { title: 'Soup', url: 'https://example.com/soup', site: 'example.com', why: 'Onions' },
        { title: 'Bad', url: 'javascript:alert(1)', site: 'x', why: '' },
        { title: 'No link' },
        'soup',
      ],
      blocked: ['x.com', 3],
    });
    const out = await client.findOnSites({ sites: ['example.com'], ingredients: ['onion'], likes: [], allergies: [] });
    expect(out).toEqual({ recipes: [{ title: 'Soup', url: 'https://example.com/soup', site: 'example.com', why: 'Onions' }], blocked: ['x.com'], engine: 'ai' });
    answer({ recipes: 'soup' });
    await expect(client.findOnSites({ sites: [], ingredients: [], likes: [], allergies: [] })).rejects.toThrow(UNEXPECTED);
  });

  test('reading unclear lines skips items of the wrong shape', async () => {
    answer({
      items: [
        { line: 0, name: 'Milk', count: 2, size: '1 gal', brand: '', opened: 'sealed', date: '', dateKind: 'none', group: 'dairy', notes: '', useSoon: false },
        { line: 'one', name: 'Eggs' },
        { line: 1 },
        { line: 1, name: 'eggs' },
      ],
    });
    const out = await client.readUnclearLines([
      { raw: '2 gal milk', location: 'fridge' },
      { raw: 'eggs?', location: 'fridge' },
    ]);
    expect(out.map((o) => [o.index, o.item.name, o.item.count])).toEqual([
      [0, 'milk', 2],
      [1, 'egg', 1],
    ]);
    answer({ items: 'milk' });
    await expect(client.readUnclearLines([{ raw: 'milk', location: 'fridge' }])).rejects.toThrow(UNEXPECTED);
  });

  test('a food group that no group has, even one every object has ("constructor"), is worked out from the name', async () => {
    const said = (group: string) => ({ line: 0, name: 'Milk', count: 1, size: '', brand: '', opened: 'sealed', date: '', dateKind: 'none', group, notes: '', useSoon: false });
    for (const group of ['constructor', '__proto__', 'toString', 'dairy products']) {
      answer({ items: [said(group)] });
      const [out] = await client.readUnclearLines([{ raw: 'milk?', location: 'fridge' }]);
      expect([group, out.item.group]).toEqual([group, 'milk_cream']);
    }
  });

  test('a receipt without a list of items reads as no items', async () => {
    answer({ store: 'Shop', items: null });
    expect(await client.scanReceipt(ONE)).toEqual({ ...GROCERY, store: 'Shop', items: [] });
    answer({ store: 3, items: [{ name: 'Bananas', count: '2' }, { count: 1 }] });
    expect(await client.scanReceipt(ONE)).toEqual({ ...GROCERY, store: '', items: [{ name: 'banana', count: 2 }] });
  });

  test('a receipt keeps each line\'s price, weight, brand and size, and drops what isn\'t one', async () => {
    answer({
      store: 'Safeway',
      date: '2026-12-14',
      currency: 'usd',
      items: [
        { name: 'Chicken Breasts', count: 1, price: 10.334, weightLb: 2.3, brand: '  Foster Farms ', size: '' },
        { name: 'egg', count: 12, price: '3.99', brand: '', size: '12 ct' },
        { name: 'milk', count: 1, price: 0, weightLb: 0, brand: 3, size: null },
        { name: 'bread', count: 1, price: 99999 },
      ],
    });
    expect(await client.scanReceipt(ONE)).toEqual({
      ...GROCERY,
      store: 'Safeway',
      date: '2026-12-14',
      currency: 'USD',
      items: [
        { name: 'chicken breast', count: 1, price: 10.33, weightLb: 2.3, brand: 'Foster Farms' },
        { name: 'egg', count: 12, price: 3.99, size: '12 ct' },
        { name: 'milk', count: 1 },
        { name: 'bread', count: 1 },
      ],
    });
    answer({ store: 'Shop', date: 'Dec 14', currency: 'dollars', items: [] });
    expect(await client.scanReceipt(ONE)).toEqual({ ...GROCERY, store: 'Shop', items: [] });
  });

  test('a restaurant receipt reads as a meal out: the place, the totals with tax and tip, how', async () => {
    answer({
      store: 'Chipotle',
      date: '2026-12-16',
      currency: 'USD',
      kind: 'restaurant',
      sure: true,
      subtotal: 32.65,
      tax: 2.304,
      tip: 0,
      total: 34.95,
      category: 'fast_food',
      how: 'takeout',
      people: 0,
      items: [
        { name: 'Smoked Brisket Bowl', count: 2, price: 29.7 },
        { name: 'Guacamole', count: 1, price: 2.95 },
      ],
    });
    const out = await client.scanReceipt(ONE);
    expect(out).toMatchObject({
      kind: 'restaurant',
      sure: true,
      place: 'Chipotle',
      date: '2026-12-16',
      meal: { total: 34.95, subtotal: 32.65, tax: 2.3, category: 'fast_food', how: 'takeout' },
    });
    expect(out.meal?.tip).toBeUndefined();
    expect(out.meal?.people).toBeUndefined();
    expect(out.items.map((i) => i.price)).toEqual([29.7, 2.95]);
  });

  test('a receipt the AI is unsure of says so, and keeps any totals in case it was a meal out', async () => {
    answer({ store: 'Whole Foods', kind: 'grocery', sure: false, total: 14.2, category: 'nonsense', how: 'unknown', items: [] });
    const out = await client.scanReceipt(ONE);
    expect(out).toMatchObject({ kind: 'grocery', sure: false, place: 'Whole Foods', meal: { total: 14.2, category: 'restaurant' } });
    expect(out.meal?.how).toBeUndefined();
    answer({ store: 'Safeway', kind: 'grocery', sure: true, total: 50, items: [] });
    expect((await client.scanReceipt(ONE)).meal).toBeUndefined();
  });

  test('screenshots of an emailed receipt go together as one receipt', async () => {
    let body: Record<string, unknown> | undefined;
    const before = global.fetch;
    global.fetch = (async (_url: string, init?: RequestInit) => {
      body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ store: 'Panera', kind: 'restaurant', sure: true, total: 18, items: [] }), { status: 200 });
    }) as typeof fetch;
    try {
      const shots = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ imageBase64: `s${n}`, mediaType: 'image/png' as const }));
      const out = await client.scanReceipt(shots);
      expect(body).toMatchObject({ kind: 'receipt' });
      expect((body?.images as unknown[]).length).toBe(6);
      expect(out).toMatchObject({ kind: 'restaurant', place: 'Panera', meal: { total: 18 } });
    } finally {
      global.fetch = before;
    }
  });

  test('an online order sends every screenshot (six at most) and today, and names the store and the app', async () => {
    let sent: { url: string; body: Record<string, unknown> } | undefined;
    const before = global.fetch;
    global.fetch = (async (url: string, init?: RequestInit) => {
      sent = { url: String(url), body: JSON.parse(String(init?.body)) };
      return new Response(
        JSON.stringify({ store: 'Safeway', service: 'Instacart', date: '2026-12-03', currency: 'USD', items: [{ name: 'Bananas', count: 6, price: 1.74 }] }),
        { status: 200 },
      );
    }) as typeof fetch;
    try {
      const shot = (n: number) => ({ imageBase64: `shot${n}`, mediaType: 'image/jpeg' as const });
      const out = await client.scanOrder([1, 2, 3, 4, 5, 6, 7].map(shot), new Date(2026, 11, 16, 9));
      expect(sent?.url).toMatch(/\/receipt$/);
      expect(sent?.body).toMatchObject({ kind: 'order', today: '2026-12-16' });
      expect((sent?.body.images as unknown[]).length).toBe(6);
      expect(out).toEqual({ ...GROCERY, store: 'Safeway · Instacart', date: '2026-12-03', currency: 'USD', items: [{ name: 'banana', count: 6, price: 1.74 }] });
    } finally {
      global.fetch = before;
    }
    answer({ store: '', service: 'Walmart', items: null });
    expect(await client.scanOrder([{ imageBase64: 'x', mediaType: 'image/png' }])).toEqual({ ...GROCERY, store: 'Walmart', items: [] });
  });

  test('the app sends no more screenshots than the server reads', () => {
    const server = jest.requireActual('../server/core') as typeof import('../server/core');
    expect(client.MAX_ORDER_SCREENSHOTS).toBe(server.MAX_ORDER_SCREENSHOTS);
  });

  test('a recipe page answer without the page is unexpected', async () => {
    answer({ url: 'https://example.com/soup' });
    await expect(client.fetchRecipeHtml('https://example.com/soup')).rejects.toThrow(UNEXPECTED);
    answer({ url: 'https://example.com/soup', html: '<h1>Soup</h1>' });
    expect(await client.fetchRecipeHtml('https://example.com/soup')).toEqual({ url: 'https://example.com/soup', html: '<h1>Soup</h1>' });
  });
});
