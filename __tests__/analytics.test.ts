// Analytics (PostHog): store link clicks are described correctly for the links the app
// really builds, screens group by route, private things are scrubbed, and lib/analytics
// sends nothing without a key, for admins, or on admin pages.

import { storeClick, isPrivatePath, isTagged, screenName, scrubProperties, scrubText, scrubUrl, scrubUrlProperties, storeOf } from '../src/domain/analytics';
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

// Text people typed or pasted, and an invite code, as they'd appear in the app's addresses.
const TYPED = ['gluten free brownies', 'gluten+free', 'gluten%20free', 'Olive Garden', 'Olive+Garden', 'Olive%20Garden', 'allrecipes', 'tiktok', 'ZX81QK', 'swap-me', 'oat'];
const typedIn = (value: unknown) => {
  const text = JSON.stringify(value);
  return TYPED.filter((w) => text.includes(w));
};
const SITE = 'https://fridgechef.test';

describe('page addresses', () => {
  it('keeps an app page and its path, without typed text', () => {
    expect(scrubUrl(`${SITE}/collections?q=gluten+free+brownies&gear=air-fryer`, SITE)).toBe(`${SITE}/collections`);
    expect(scrubUrl(`${SITE}/?ask=Cheaper%20home%20versions%20from%20Olive%20Garden&buy=3&meal=dessert`, SITE)).toBe(`${SITE}/?buy=3&meal=dessert`);
    expect(scrubUrl(`${SITE}/import?url=https%3A%2F%2Fwww.allrecipes.com%2Frecipe%2F1`, SITE)).toBe(`${SITE}/import`);
    expect(scrubUrl(`${SITE}/videos?url=https%3A%2F%2Fwww.tiktok.com%2F%40me%2Fvideo%2F1`, SITE)).toBe(`${SITE}/videos`);
    expect(scrubUrl(`${SITE}/recipe/r1?servings=4&swaps=oat~swap-me&batch=2&leftover=12`, SITE)).toBe(`${SITE}/recipe/r1`);
    expect(scrubUrl(`${SITE}/cook/r1?style=classic&servings=4&swaps=oat~swap-me`, SITE)).toBe(`${SITE}/cook/r1?style=classic`);
    expect(scrubUrl(`${SITE}/recipe/r1#gluten-free`, SITE)).toBe(`${SITE}/recipe/r1`);
  });

  it('replaces the invite code', () => {
    expect(scrubUrl(`${SITE}/i/ZX81QK`, SITE)).toBe(`${SITE}/i/[code]`);
    expect(scrubUrl(`${SITE}/i/ZX81QK/?x=1`, SITE)).toBe(`${SITE}/i/[code]/`);
    expect(scrubUrl('/i/ZX81QK')).toBe('/i/[code]');
    expect(scrubUrl('/household')).toBe('/household');
  });

  it('keeps only fixed-choice parameters, with values that look like one', () => {
    expect(scrubUrl('/scan?mode=photo&from=setup')).toBe('/scan?mode=photo&from=setup');
    expect(scrubUrl('/simple-meals?count=3&kind=bowl')).toBe('/simple-meals?count=3&kind=bowl');
    expect(scrubUrl('/collections?type=soup,salad&sort=quick&seasonal=1&c=my-collection&panel=add')).toBe('/collections?type=soup%2Csalad&sort=quick&seasonal=1&panel=add');
    // A free-text value in an allowed name is still dropped.
    expect(scrubUrl('/?meal=gluten free brownies&mode=a@b.com&count=12345')).toBe('/');
    expect(scrubUrl('/my-plan?checkout=success')).toBe('/my-plan?checkout=success');
  });

  it('keeps only the origin of another site', () => {
    expect(scrubUrl('https://www.google.com/search?q=gluten+free+brownies', SITE)).toBe('https://www.google.com');
    expect(scrubUrl('https://l.facebook.com/l.php?u=https%3A%2F%2Ffridgechef.test%2Fi%2FZX81QK', SITE)).toBe('https://l.facebook.com');
    // Without knowing the app's origin, any full address is treated as another site.
    expect(scrubUrl(`${SITE}/collections?q=oat`)).toBe(SITE);
    expect(scrubUrl('$direct', SITE)).toBe('$direct');
    expect(scrubUrl('android-app://com.google.android.gm/', SITE)).toBe('');
    expect(scrubUrl('not a url', SITE)).toBe('');
    expect(scrubUrl('', SITE)).toBe('');
  });

  // What posthog-js 1.461 sends for a page view on /collections?q=… reached from a Google
  // search, in a session that started on an invite link: properties, $set and $set_once.
  it('scrubs every address in a posthog-js page view', () => {
    const pageview = {
      event: '$pageview',
      properties: {
        $current_url: `${SITE}/collections?q=gluten+free+brownies&gear=air-fryer`,
        $host: 'fridgechef.test',
        $pathname: '/collections',
        $referrer: 'https://www.google.com/search?q=gluten+free+brownies',
        $referring_domain: 'www.google.com',
        $search_engine: 'google',
        ph_keyword: 'gluten free brownies',
        $session_entry_url: `${SITE}/i/ZX81QK`,
        $session_entry_pathname: '/i/ZX81QK',
        $session_entry_referrer: '$direct',
        $session_entry_ph_keyword: 'gluten free brownies',
        $prev_pageview_pathname: '/i/ZX81QK',
        $prev_pageview_duration: 4.2,
        title: 'Already Dinner',
        $web_vitals_LCP_event: { $current_url: `${SITE}/videos?url=https%3A%2F%2Fwww.tiktok.com%2Fx` },
      },
      $set: { $current_url: `${SITE}/collections?q=gluten+free+brownies`, $pathname: '/collections', $referrer: '$direct' },
      $set_once: {
        $initial_current_url: `${SITE}/i/ZX81QK?ref=Olive+Garden`,
        $initial_pathname: '/i/ZX81QK',
        $initial_referrer: 'https://www.google.com/search?q=Olive+Garden',
        $initial_referring_domain: 'www.google.com',
        $initial_ph_keyword: 'Olive Garden',
      },
    };
    const out = scrubUrlProperties(pageview, SITE);
    expect(typedIn(out)).toEqual([]);
    expect(out.properties).toEqual({
      $current_url: `${SITE}/collections`,
      $host: 'fridgechef.test',
      $pathname: '/collections',
      $referrer: 'https://www.google.com',
      $referring_domain: 'www.google.com',
      $search_engine: 'google',
      $session_entry_url: `${SITE}/i/[code]`,
      $session_entry_pathname: '/i/[code]',
      $session_entry_referrer: '$direct',
      $prev_pageview_pathname: '/i/[code]',
      $prev_pageview_duration: 4.2,
      title: 'Already Dinner',
      $web_vitals_LCP_event: { $current_url: `${SITE}/videos` },
    });
    expect(out.$set_once).toEqual({
      $initial_current_url: `${SITE}/i/[code]`,
      $initial_pathname: '/i/[code]',
      $initial_referrer: 'https://www.google.com',
      $initial_referring_domain: 'www.google.com',
    });
  });

  it('regroups heatmap points under the scrubbed address', () => {
    const heatmap = {
      $heatmap_data: {
        [`${SITE}/collections?q=oat`]: [{ x: 1, y: 2 }],
        [`${SITE}/collections?q=gluten+free`]: [{ x: 3, y: 4 }],
        [`${SITE}/i/ZX81QK`]: [{ x: 5, y: 6 }],
      },
    };
    expect(scrubUrlProperties(heatmap, SITE)).toEqual({
      $heatmap_data: { [`${SITE}/collections`]: [{ x: 1, y: 2 }, { x: 3, y: 4 }], [`${SITE}/i/[code]`]: [{ x: 5, y: 6 }] },
    });
  });
});

describe('web client page addresses (posthog-js)', () => {
  type Init = { before_send: (e: unknown) => any; session_recording: Record<string, any>; advanced_disable_feature_flags?: boolean };
  let init: Init;
  let maskReplayRequest: typeof import('../src/lib/analytics/client.web').maskReplayRequest;
  let maskReplayAttribute: typeof import('../src/lib/analytics/client.web').maskReplayAttribute;
  const g = globalThis as { window?: unknown };

  beforeAll(() => {
    jest.resetModules();
    jest.doMock('posthog-js', () => ({
      posthog: {
        init: (_key: string, options: Init) => {
          init = options;
        },
      },
    }));
    const web = require('../src/lib/analytics/client.web') as typeof import('../src/lib/analytics/client.web');
    maskReplayRequest = web.maskReplayRequest;
    maskReplayAttribute = web.maskReplayAttribute;
    web.createClient({ key: 'phc_test', host: 'https://us.i.posthog.com', allow: () => true });
    g.window = { location: { pathname: '/collections', origin: SITE } };
  });

  afterAll(() => {
    delete g.window;
    jest.dontMock('posthog-js');
  });

  it('sends page views without typed text or codes, in properties, $set and $set_once', () => {
    const sent = init.before_send({
      event: '$pageview',
      properties: { $current_url: `${SITE}/collections?q=gluten+free+brownies`, $pathname: '/collections', $referrer: `${SITE}/i/ZX81QK` },
      $set: { $current_url: `${SITE}/?ask=Olive+Garden` },
      $set_once: { $initial_current_url: `${SITE}/import?url=https%3A%2F%2Fallrecipes.com%2Fx`, $initial_ph_keyword: 'oat' },
    });
    expect(typedIn(sent)).toEqual([]);
    expect(sent.properties).toEqual({ $current_url: `${SITE}/collections`, $pathname: '/collections', $referrer: `${SITE}/i/[code]` });
    expect(sent.$set).toEqual({ $current_url: `${SITE}/` });
    expect(sent.$set_once).toEqual({ $initial_current_url: `${SITE}/import` });
  });

  it('never asks for feature flags (that request carries the first page and referrer, past before_send)', () => {
    expect(init.advanced_disable_feature_flags).toBe(true);
  });

  it("scrubs the addresses of links and forms on replay's recorded page, and nothing else", () => {
    expect(init.session_recording.maskAttributeFn).toBe(maskReplayAttribute);
    expect(maskReplayAttribute('href', '/i/ZX81QK')).toBe('/i/[code]');
    expect(maskReplayAttribute('href', `${SITE}/collections?q=oat`)).toBe(`${SITE}/collections`);
    expect(maskReplayAttribute('action', 'https://www.allrecipes.com/search?q=oat')).toBe('https://www.allrecipes.com');
    expect(maskReplayAttribute('class', 'css-view-175oi2r')).toBe('css-view-175oi2r');
  });

  it('scrubs replay page addresses and network requests, and never keeps headers or bodies', () => {
    expect(init.session_recording).toMatchObject({ maskCapturedNetworkRequestFn: maskReplayRequest, recordHeaders: false, recordBody: false });
    // The replay's page address (posthog-js passes it as { name: url }).
    expect(maskReplayRequest({ name: `${SITE}/collections?q=gluten+free` } as never)).toEqual({ name: `${SITE}/collections` });
    expect(maskReplayRequest({ name: `${SITE}/i/ZX81QK` } as never)).toEqual({ name: `${SITE}/i/[code]` });
    // A request the page made, to the app's functions and to another site.
    const request = {
      name: `${SITE}/api/import?url=https%3A%2F%2Fwww.allrecipes.com%2Frecipe%2F1`,
      method: 'GET',
      initiatorType: 'fetch',
      status: 200,
      requestHeaders: { 'x-q': 'oat' },
      requestBody: '{"q":"gluten free brownies"}',
      responseHeaders: {},
      responseBody: '{"title":"Olive Garden"}',
    };
    const masked = maskReplayRequest(request as never);
    expect(typedIn(masked)).toEqual([]);
    expect(masked).toEqual({ name: `${SITE}/api/import`, method: 'GET', initiatorType: 'fetch', status: 200 });
    expect(maskReplayRequest({ name: 'https://db.supabase.test/rest/v1/items?name=eq.oat' } as never)).toEqual({ name: 'https://db.supabase.test' });
    expect(maskReplayRequest({ name: 'not a url' } as never)).toBeNull();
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
    lib.trackScreen('/i/ZX81QK');
    lib.identifyUser('u1');
    lib.forgetUser();
    expect(fake.sent).toEqual([
      { kind: 'capture', name: 'store_link_clicked', props: click },
      { kind: 'screen', name: '/recipe/[id]', props: { path: '/recipe/r1' } },
      // Phones never send the invite code.
      { kind: 'screen', name: '/i/[code]', props: { path: '/i/[code]' } },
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
