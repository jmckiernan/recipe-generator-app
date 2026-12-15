// Analytics (PostHog): store link clicks are described correctly for the links the app
// really builds, screens group by route, private things are scrubbed, and lib/analytics
// sends nothing without a key, for admins, or on admin pages.

import { storeClick, isPrivatePath, isTagged, screenName, scrubProperties, scrubText, storeOf } from '../src/domain/analytics';
import { amazonUrl, proteinPowderLink, walmartUrl } from '../src/domain/affiliate';
import { INSTACART_HOME, walmartSearchUrl } from '../src/domain/delivery';
import type { AnalyticsClient, AnalyticsSetup } from '../src/lib/analytics/types';

const WALMART_IDS = { publisherId: '123456', adId: '1234', campaignId: '5678' };

describe('store link clicks', () => {
  it('tells Amazon product pages from searches, and tagged from plain links', () => {
    expect(storeClick(amazonUrl({ query: 'slow cooker', amazonAsin: 'B000AAAAAA' }, 'me-20'), 'recipe_gear', { item: 'slow-cooker', recipeId: 'r1' })).toEqual({
      store: 'amazon',
      placement: 'recipe_gear',
      destination: 'product',
      tagged: true,
      item: 'slow-cooker',
      recipe_id: 'r1',
    });
    expect(storeClick(amazonUrl({ query: 'slow cooker' }), 'kitchen_basics')).toEqual({
      store: 'amazon',
      placement: 'kitchen_basics',
      destination: 'search',
      tagged: false,
      item: null,
      recipe_id: null,
    });
  });

  it('reads Walmart links, wrapped in the affiliate link or not', () => {
    const wrapped = walmartUrl({ query: 'dutch oven', walmartItemId: '12345678' }, WALMART_IDS);
    expect(new URL(wrapped).hostname).toBe('goto.walmart.com');
    expect(storeClick(wrapped, 'gear_wishlist')).toMatchObject({ store: 'walmart', destination: 'product', tagged: true });
    expect(storeClick(walmartUrl({ query: 'dutch oven' }), 'gear_wishlist')).toMatchObject({ store: 'walmart', destination: 'search', tagged: false });
    expect(storeClick(walmartSearchUrl('chicken thighs', WALMART_IDS), 'grocery_list')).toMatchObject({ store: 'walmart', destination: 'search', tagged: true });
    expect(storeClick(walmartSearchUrl('chicken thighs'), 'grocery_list')).toMatchObject({ store: 'walmart', destination: 'search', tagged: false });
  });

  it('counts the protein powder search as an Amazon search', () => {
    const link = proteinPowderLink('vanilla whey protein powder', [], 'me-20')!;
    expect(storeClick(link.url, 'protein_powder')).toMatchObject({ store: 'amazon', destination: 'search', tagged: true });
  });

  it('tells Instacart home from a shoppable list', () => {
    expect(storeClick(INSTACART_HOME, 'grocery_list')).toMatchObject({ store: 'instacart', destination: 'home', tagged: false });
    expect(storeClick('https://www.instacart.com/store/shopping_lists/123', 'grocery_list')).toMatchObject({ store: 'instacart', destination: 'list' });
  });

  it('names anything else "other", and never throws on a bad link', () => {
    expect(storeOf('https://example.com/amazon.com')).toBe('other');
    expect(storeOf('https://notamazon.com/dp/B000AAAAAA')).toBe('other');
    expect(storeOf('not a url')).toBe('other');
    expect(isTagged('not a url')).toBe(false);
    expect(storeClick('not a url', 'recipe_gear')).toMatchObject({ store: 'other', destination: 'home', tagged: false });
  });

  it('only counts a real tracking id as tagged', () => {
    expect(isTagged('https://www.amazon.com/s?k=wok&tag=')).toBe(false);
    expect(isTagged('https://www.amazon.com/s?k=wok&tag=me-20')).toBe(true);
    expect(isTagged('https://www.walmart.com/search?q=wok')).toBe(false);
  });
});

describe('screens', () => {
  it('groups dynamic routes and keeps the rest', () => {
    expect(screenName('/recipe/ai-lz3k-0')).toBe('/recipe/[id]');
    expect(screenName('/cook/abc')).toBe('/cook/[id]');
    expect(screenName('/i/abc123')).toBe('/i/[code]');
    expect(screenName('/admin/user/u1')).toBe('/admin/user/[id]');
    expect(screenName('/kitchen-basics')).toBe('/kitchen-basics');
    expect(screenName('/kitchen-basics/')).toBe('/kitchen-basics');
    expect(screenName('/')).toBe('/');
  });

  it('treats every admin page as private', () => {
    expect(isPrivatePath('/admin')).toBe(true);
    expect(isPrivatePath('/admin/users')).toBe(true);
    expect(isPrivatePath('/administrator-tips')).toBe(false);
    expect(isPrivatePath('/recipe/admin')).toBe(false);
  });
});

describe('scrubbing', () => {
  it('hides email addresses wherever they are', () => {
    expect(scrubText('Sign out (jane.doe+food@example.co.uk)')).toBe('Sign out ([email])');
    expect(scrubText('No email here: 2 @ 3 cups')).toBe('No email here: 2 @ 3 cups');
  });

  it('scrubs nested properties and leaves everything else alone', () => {
    const props = {
      $el_text: 'Signed in as a@b.com',
      $elements_chain: 'div:text="Sign out a@b.com"',
      $current_url: 'https://site.test/recipe/r1?ref=a@b.com',
      count: 3,
      ok: true,
      none: null,
      list: ['x@y.org', 'plain'],
      deep: { who: 'x@y.org' },
    };
    expect(scrubProperties(props)).toEqual({
      $el_text: 'Signed in as [email]',
      $elements_chain: 'div:text="Sign out [email]"',
      $current_url: 'https://site.test/recipe/r1?ref=[email]',
      count: 3,
      ok: true,
      none: null,
      list: ['[email]', 'plain'],
      deep: { who: '[email]' },
    });
    // The original is untouched.
    expect(props.$el_text).toBe('Signed in as a@b.com');
  });
});

describe('lib/analytics', () => {
  type Lib = typeof import('../src/lib/analytics');
  const g = globalThis as { __DEV__?: boolean };

  function load(key: string | undefined, dev = false) {
    const fake = {
      setup: undefined as AnalyticsSetup | undefined,
      sent: [] as { kind: string; name?: string; props?: unknown }[],
    };
    const client: AnalyticsClient = {
      capture: (name, props) => fake.setup!.allow() && fake.sent.push({ kind: 'capture', name, props }),
      screen: (name, props) => fake.setup!.allow() && fake.sent.push({ kind: 'screen', name, props }),
      identify: (id) => fake.sent.push({ kind: 'identify', name: id }),
      reset: () => fake.sent.push({ kind: 'reset' }),
    };
    let lib!: Lib;
    const before = process.env.EXPO_PUBLIC_POSTHOG_API_KEY;
    if (key === undefined) delete process.env.EXPO_PUBLIC_POSTHOG_API_KEY;
    else process.env.EXPO_PUBLIC_POSTHOG_API_KEY = key;
    g.__DEV__ = dev;
    jest.isolateModules(() => {
      lib = require('../src/lib/analytics') as Lib;
    });
    lib.startAnalytics((setup) => {
      fake.setup = setup;
      return client;
    });
    if (before === undefined) delete process.env.EXPO_PUBLIC_POSTHOG_API_KEY;
    else process.env.EXPO_PUBLIC_POSTHOG_API_KEY = before;
    return { lib, fake };
  }

  afterEach(() => {
    delete g.__DEV__;
  });

  const click = storeClick('https://www.amazon.com/s?k=wok', 'recipe_gear');

  it('does nothing without a project key, or in development', () => {
    for (const [key, dev] of [[undefined, false], ['', false], ['phc_test', true]] as const) {
      const { lib, fake } = load(key, dev);
      lib.track('store_link_clicked', click);
      lib.identifyUser('u1');
      expect(fake.setup).toBeUndefined();
      expect(fake.sent).toEqual([]);
      expect(lib.analyticsOn()).toBe(false);
    }
  });

  it('sends events with the key and PostHog US host by default', () => {
    const { lib, fake } = load('phc_test');
    expect(fake.setup).toMatchObject({ key: 'phc_test', host: 'https://us.i.posthog.com' });
    expect(lib.analyticsOn()).toBe(true);
    lib.track('store_link_clicked', click);
    lib.trackScreen('/recipe/r1');
    lib.identifyUser('u1');
    lib.forgetUser();
    expect(fake.sent).toEqual([
      { kind: 'capture', name: 'store_link_clicked', props: click },
      { kind: 'screen', name: '/recipe/[id]', props: { path: '/recipe/r1' } },
      { kind: 'identify', name: 'u1' },
      { kind: 'reset' },
    ]);
  });

  it('sends nothing while paused (an admin) or on an admin page', () => {
    const { lib, fake } = load('phc_test');
    lib.pauseAnalytics(true);
    lib.track('store_link_clicked', click);
    lib.pauseAnalytics(false);
    lib.trackScreen('/admin/users');
    lib.track('store_link_clicked', click);
    expect(fake.sent).toEqual([]);
    expect(fake.setup!.allow('/admin')).toBe(false);
    expect(fake.setup!.allow('/recipe/r1')).toBe(true);
    lib.trackScreen('/recipe/r1');
    lib.track('store_link_clicked', click);
    expect(fake.sent.map((s) => s.kind)).toEqual(['screen', 'capture']);
  });

  it('never lets an analytics failure reach the app', () => {
    const { lib, fake } = load('phc_test');
    fake.setup = undefined; // the fake client now throws on every capture and screen
    expect(() => lib.track('store_link_clicked', click)).not.toThrow();
    expect(() => lib.trackScreen('/')).not.toThrow();
  });
});
