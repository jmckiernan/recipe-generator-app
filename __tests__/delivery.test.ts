// Send the shopping list to a delivery service (feature 12): which items go, the
// Walmart links, and the Instacart list page, with Instacart faked. No real calls.

import {
  deliveryItems,
  deliveryText,
  splitAmount,
  walmartAffiliateFrom,
  walmartLinks,
  walmartSearchUrl,
} from '../src/domain/delivery';
import type { ShoppingItem } from '../src/domain/types';
import {
  cleanItems,
  createInstacartList,
  deliveryStatus,
  INSTACART_DEVELOPMENT,
  INSTACART_PRODUCTION,
  instacartBody,
  NOT_SET_UP,
} from '../server/delivery';

let nextId = 1;
const item = (name: string, over: Partial<ShoppingItem> = {}): ShoppingItem => ({
  id: nextId++,
  name,
  reason: '',
  checked: false,
  addedAt: '2026-12-01',
  ...over,
});

describe('splitAmount', () => {
  test.each([
    ['milk', { name: 'milk' }],
    ['6 eggs', { name: 'eggs', quantity: 6 }],
    ['2 lb ground beef', { name: 'ground beef', quantity: 2, unit: 'lb' }],
    ['1.5 pounds chicken thighs', { name: 'chicken thighs', quantity: 1.5, unit: 'lb' }],
    ['2 cans of black beans', { name: 'black beans', quantity: 2, unit: 'can' }],
    ['a dozen eggs', { name: 'eggs', quantity: 12 }],
    ['2 dozen eggs', { name: 'eggs', quantity: 24 }],
    ['three limes', { name: 'limes', quantity: 3 }],
    ['a bag of spinach', { name: 'a bag of spinach' }],
    ['7up', { name: '7up' }],
    ['2', { name: '2' }],
  ])('%s', (raw, want) => {
    expect(splitAmount(raw)).toEqual(want);
  });
});

describe('deliveryItems', () => {
  test('only unchecked items, no staples, each food once, with amounts', () => {
    const list = [
      item('eggs'),
      item('limes', { checked: true }),
      item('olive oil'),
      item('salt'),
      item('2 lb ground beef', { store: 'trader-joes' }),
      item('egg'),
    ];
    const out = deliveryItems(list, ['salt', 'olive oil']);
    expect(out).toEqual([
      { name: 'eggs', label: 'eggs' },
      { name: 'ground beef', label: '2 lb ground beef', quantity: 2, unit: 'lb' },
    ]);
  });

  test('empty and all-checked lists send nothing', () => {
    expect(deliveryItems([])).toEqual([]);
    expect(deliveryItems([item('milk', { checked: true })])).toEqual([]);
    expect(deliveryText([])).toBe('');
  });

  test('text for copy and share', () => {
    expect(deliveryText(deliveryItems([item('milk'), item('6 eggs')]))).toBe('Shopping list:\n☐ milk\n☐ 6 eggs');
  });
});

describe('Walmart links', () => {
  test('plain search link, encoded', () => {
    expect(walmartSearchUrl('half & half')).toBe('https://www.walmart.com/search?q=half%20%26%20half');
    expect(walmartSearchUrl(' ground beef ')).toBe('https://www.walmart.com/search?q=ground%20beef');
  });

  test('affiliate wrapper only when all three ids are set', () => {
    const aff = { publisherId: '12345', adId: '568844', campaignId: '9383' };
    expect(walmartSearchUrl('milk', aff)).toBe(
      'https://goto.walmart.com/c/12345/568844/9383?veh=aff&u=https%3A%2F%2Fwww.walmart.com%2Fsearch%3Fq%3Dmilk',
    );
    expect(walmartSearchUrl('milk', { publisherId: '12345' })).toBe('https://www.walmart.com/search?q=milk');
    expect(walmartSearchUrl('milk', { publisherId: '', adId: '1', campaignId: '2' })).toBe('https://www.walmart.com/search?q=milk');
    expect(walmartSearchUrl('milk', {})).toBe('https://www.walmart.com/search?q=milk');
  });

  test('ids that are not ids are ignored', () => {
    expect(walmartAffiliateFrom({ publisherId: '1/../x', adId: '1', campaignId: '2' })).toBeUndefined();
    expect(walmartAffiliateFrom({ publisherId: 'abc', adId: '1', campaignId: '2' })).toEqual({ publisherId: 'abc', adId: '1', campaignId: '2' });
  });

  test('one link per item, searching the food without the amount', () => {
    const links = walmartLinks(deliveryItems([item('2 lb ground beef'), item('milk')]));
    expect(links).toEqual([
      { label: '2 lb ground beef', url: 'https://www.walmart.com/search?q=ground%20beef' },
      { label: 'milk', url: 'https://www.walmart.com/search?q=milk' },
    ]);
  });
});

describe('Instacart list page (server)', () => {
  beforeEach(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());
  const body = { items: deliveryItems([item('6 eggs'), item('2 lb ground beef'), item('milk')]) };

  function fakeFetch(reply: { status?: number; json?: unknown; throws?: boolean } = {}) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fn = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      if (reply.throws) throw new Error('offline');
      return new Response(JSON.stringify(reply.json ?? {}), { status: reply.status ?? 200 });
    }) as unknown as typeof fetch;
    return { fn, calls };
  }

  test('no key: 503 "not set up yet", and Instacart is never called', async () => {
    const f = fakeFetch();
    const out = await createInstacartList({}, body, f.fn);
    expect(out).toEqual({ status: 503, body: { error: NOT_SET_UP } });
    expect(f.calls).toHaveLength(0);
    expect(deliveryStatus({})).toEqual({ status: 200, body: { instacart: false } });
    expect(deliveryStatus({ apiKey: 'keys.test' })).toEqual({ status: 200, body: { instacart: true } });
  });

  test('with a key: posts the list and returns the page link', async () => {
    const f = fakeFetch({ json: { products_link_url: 'https://www.instacart.com/store/shopping_lists/123' } });
    const out = await createInstacartList({ apiKey: 'keys.fake', siteUrl: 'https://example.netlify.app' }, body, f.fn);
    expect(out).toEqual({ status: 200, body: { url: 'https://www.instacart.com/store/shopping_lists/123' } });
    expect(f.calls).toHaveLength(1);
    const { url, init } = f.calls[0];
    expect(url).toBe(`${INSTACART_PRODUCTION}/idp/v1/products/products_link`);
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer keys.fake');
    const sent = JSON.parse(init.body as string);
    expect(sent).toEqual({
      title: 'Already Dinner shopping list',
      link_type: 'shopping_list',
      expires_in: 30,
      line_items: [
        { name: 'eggs', display_text: '6 eggs', line_item_measurements: [{ quantity: 6, unit: 'each' }] },
        { name: 'ground beef', display_text: '2 lb ground beef' },
        { name: 'milk' },
      ],
      landing_page_configuration: { partner_linkback_url: 'https://example.netlify.app' },
    });
  });

  test('a development key uses the development address', async () => {
    const f = fakeFetch({ json: { products_link_url: 'https://x.instacart.tools/list' } });
    await createInstacartList({ apiKey: 'keys.fake', baseUrl: INSTACART_DEVELOPMENT + '/' }, body, f.fn);
    expect(f.calls[0].url).toBe('https://connect.dev.instacart.tools/idp/v1/products/products_link');
  });

  test('Instacart errors and odd answers become 502, so the app falls back', async () => {
    for (const reply of [{ status: 400, json: { errors: [{ code: 1001 }] } }, { json: {} }, { json: { products_link_url: 'javascript:alert(1)' } }, { throws: true }]) {
      const out = await createInstacartList({ apiKey: 'keys.fake' }, body, fakeFetch(reply).fn);
      expect(out.status).toBe(502);
      expect(out.body.url).toBeUndefined();
    }
  });

  test('bad or empty requests are 400', async () => {
    const f = fakeFetch();
    expect((await createInstacartList({ apiKey: 'k' }, {}, f.fn)).status).toBe(400);
    expect((await createInstacartList({ apiKey: 'k' }, { items: [{ name: '  ' }] }, f.fn)).status).toBe(400);
    expect(f.calls).toHaveLength(0);
  });

  test('cleanItems trims, caps and drops bad amounts', () => {
    const many = Array.from({ length: 150 }, (_, i) => ({ name: `item ${i}` }));
    expect(cleanItems({ items: many })).toHaveLength(100);
    expect(cleanItems({ items: [{ name: ' milk ', quantity: -1, unit: '<b>' }, { name: 5 }, null] })).toEqual([{ name: 'milk' }]);
    expect(cleanItems({ items: 'milk' })).toBeNull();
    expect(instacartBody([{ name: 'milk' }])).not.toHaveProperty('landing_page_configuration');
  });
});
