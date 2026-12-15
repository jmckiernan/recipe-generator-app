// Find on your sites (server/siteSearch.ts, core.ts findRecipes, src/domain/sites.ts):
// sites that block AI search are skipped before Claude is called (and learned when the
// API refuses one), foods are searched one at a time, and Brave Search runs instead of
// AI when the admin picked it and the server has its key. No real AI or Brave calls.

const mockCreate = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    static BadRequestError = actual.BadRequestError;
    beta = { messages: { create: (...args: unknown[]) => mockCreate(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

import { BadRequestError } from '@anthropic-ai/sdk';
import { handleApi } from '../server/core';
import { memoryCache } from '../server/limits';
import { DEFAULT_SERVER_SETTINGS, parseServerSettings, SETTING_KEYS } from '../server/settings';
import * as server from '../server/siteSearch';
import * as app from '../src/domain/sites';
import { parseAppSettings, SETTING_KEYS as APP_KEYS } from '../src/sync/appSettings';
import { localizeMessage } from '../server/language';

const FIND = { sites: ['budgetbytes.com', 'seriouseats.com'], ingredients: ['blackberry', 'marinara sauce'], likes: [], allergies: [] };

const reported = (recipes: { title: string; url: string; why: string }[]) => ({
  stop_reason: 'tool_use',
  model: 'claude-haiku-5-5',
  content: [{ type: 'tool_use', id: 't1', name: 'report_recipes', input: { recipes } }],
  usage: { input_tokens: 1000, output_tokens: 100, server_tool_use: { web_search_requests: 2 } },
});

const refusedFor = (domains: string[]) =>
  new BadRequestError(
    400,
    { type: 'error', error: { type: 'invalid_request_error', message: `The following domains are not accessible to our user agent: [${domains.map((d) => `'${d}'`).join(', ')}]` } },
    undefined,
    new Headers(),
  );

const settingsWith = (engine: 'ai' | 'brave') => async () => ({ ...DEFAULT_SERVER_SETTINGS, siteSearchEngine: engine });

beforeAll(() => {
  process.env.ANTHROPIC_API_KEY = 'test-key-not-real';
});
beforeEach(() => {
  mockCreate.mockReset();
  delete process.env.BRAVE_SEARCH_API_KEY;
});

describe('the app and the server agree', () => {
  test('the same blocked sites, setting and search cap', () => {
    expect([...app.AI_BLOCKED_SITES]).toEqual([...server.AI_BLOCKED_SITES]);
    expect(app.SITE_SEARCH_ENGINE_KEY).toBe(server.SITE_SEARCH_ENGINE_KEY);
    expect(APP_KEYS.siteSearchEngine).toBe(SETTING_KEYS.siteSearchEngine);
    expect(app.DEFAULT_SITE_SEARCH_ENGINE).toBe(server.DEFAULT_SITE_SEARCH_ENGINE);
    expect(app.BRAVE_MAX_SEARCHES).toBe(server.BRAVE_MAX_SEARCHES);
    for (const v of [undefined, null, 'brave', 'ai', 'BRAVE', 3, {}]) expect(app.parseSiteSearchEngine(v)).toBe(server.parseSiteSearchEngine(v));
  });

  test('blocked sites are written the way the app stores sites', () => {
    for (const s of app.AI_BLOCKED_SITES) expect(app.normalizeSite(s)).toBe(s);
  });

  test('every suggested site allows AI search', () => {
    expect(app.SUGGESTED_SITES.filter(app.aiBlocked)).toEqual([]);
  });

  test('AI search is the default; only "brave" picks Brave', () => {
    expect(parseServerSettings([]).siteSearchEngine).toBe('ai');
    expect(parseServerSettings([{ key: 'site_search_engine', value: 'brave' }]).siteSearchEngine).toBe('brave');
    expect(parseAppSettings([]).siteSearchEngine).toBe('ai');
    expect(parseAppSettings([{ key: 'site_search_engine', value: 'brave' }]).siteSearchEngine).toBe('brave');
    expect(parseAppSettings([{ key: 'site_search_engine', value: 'google' }]).siteSearchEngine).toBe('ai');
  });
});

describe('search links', () => {
  test('one food: one row; more: each food, then all together', () => {
    expect(app.searchGroups([])).toEqual([[]]);
    expect(app.searchGroups(['leek'])).toEqual([['leek']]);
    expect(app.searchGroups(['blackberry', 'blueberry', 'marinara'])).toEqual([['blackberry'], ['blueberry'], ['marinara'], ['blackberry', 'blueberry', 'marinara']]);
  });
});

describe('AI search skips sites that block it', () => {
  test('a known blocked site is left out before Claude is called, and reported', async () => {
    mockCreate.mockResolvedValueOnce(reported([{ title: 'Blackberry cobbler', url: 'https://www.budgetbytes.com/blackberry-cobbler/', why: 'uses blackberry' }]));
    const out = await handleApi('find-recipes', FIND, { cache: memoryCache() });
    expect(out.status).toBe(200);
    expect(out.body).toEqual({
      recipes: [{ title: 'Blackberry cobbler', url: 'https://www.budgetbytes.com/blackberry-cobbler/', why: 'uses blackberry', site: 'budgetbytes.com' }],
      blocked: ['seriouseats.com'],
      engine: 'ai',
    });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    const call = mockCreate.mock.calls[0][0];
    expect(call.tools[0].allowed_domains).toEqual(['budgetbytes.com']);
    expect(call.messages[0].content).not.toContain('seriouseats.com');
  });

  test('several foods are searched one at a time, not as one dish', async () => {
    mockCreate.mockResolvedValueOnce(reported([]));
    await handleApi('find-recipes', { ...FIND, sites: ['budgetbytes.com'] }, { cache: memoryCache() });
    const prompt: string = mockCreate.mock.calls[0][0].messages[0].content;
    expect(prompt).toContain('They want to use up: blackberry, marinara sauce');
    expect(prompt).toContain('search for each food on its own');
    expect(prompt).toContain('A recipe that uses just one of them is fine');
  });

  test('when every site blocks it: an answer at once, nothing called and nothing counted', async () => {
    const calls: string[] = [];
    const meter = {
      take: async (kind: string) => {
        calls.push(`take ${kind}`);
        return { allowed: true, used: 1, limit: 5, plan: 'free' as const, kind, period: 'month' as const };
      },
      peek: async () => undefined,
      refund: async (kind: string) => {
        calls.push(`refund ${kind}`);
      },
    };
    const out = await handleApi('find-recipes', { ...FIND, sites: ['seriouseats.com', 'allrecipes.com'] }, { cache: memoryCache(), meter: meter as never });
    expect(out.status).toBe(422);
    expect(out.body).toEqual({ error: "seriouseats.com, allrecipes.com don't allow AI search. Use the links to search them yourself, or add another site." });
    expect(mockCreate).not.toHaveBeenCalled();
    expect(calls).toEqual(['take site_search', 'refund site_search']);
  });

  test('a site the API refuses is skipped this time and remembered for next time', async () => {
    const cache = memoryCache();
    const sites = ['budgetbytes.com', 'newblock.com'];
    mockCreate.mockRejectedValueOnce(refusedFor(['newblock.com'])).mockResolvedValueOnce(reported([]));
    const first = await handleApi('find-recipes', { ...FIND, sites }, { cache });
    expect(first.body).toEqual({ recipes: [], blocked: ['newblock.com'], engine: 'ai' });
    expect(mockCreate.mock.calls[1][0].tools[0].allowed_domains).toEqual(['budgetbytes.com']);

    mockCreate.mockReset();
    mockCreate.mockResolvedValueOnce(reported([]));
    const again = await handleApi('find-recipes', { ...FIND, sites }, { cache });
    expect(again.body).toEqual({ recipes: [], blocked: ['newblock.com'], engine: 'ai' });
    expect(mockCreate).toHaveBeenCalledTimes(1);
    expect(mockCreate.mock.calls[0][0].tools[0].allowed_domains).toEqual(['budgetbytes.com']);
  });

  test('the message in Spanish', () => {
    expect(localizeMessage("seriouseats.com doesn't allow AI search. Use the links to search it yourself, or add another site.", 'es')).toBe(
      'seriouseats.com no permite búsquedas con IA. Usa los enlaces para buscar tú mismo o agrega otro sitio.',
    );
    expect(server.allBlockedMessage(['a.com'])).toBe("a.com doesn't allow AI search. Use the links to search it yourself, or add another site.");
  });
});

// ---------- Brave Search ----------

type Results = { title: string; url: string; description?: string }[];

/** A fake Brave API: answers by query, records each one asked. */
function fakeBrave(answers: Record<string, Results | number>) {
  const asked: string[] = [];
  const headers: string[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    const q = new URL(url).searchParams.get('q') ?? '';
    asked.push(q);
    headers.push(String((init?.headers as Record<string, string>)['X-Subscription-Token']));
    const a = answers[q] ?? [];
    if (typeof a === 'number') return new Response('{}', { status: a });
    return new Response(JSON.stringify({ web: { results: a } }), { status: 200 });
  }) as unknown as typeof fetch;
  return { f, asked, headers };
}

describe('Brave Search', () => {
  test('one search per site for each food, as many foods as fit', () => {
    expect(server.braveSearches(['a.com', 'b.com'], ['leek', 'egg']).map((s) => s.q)).toEqual([
      'site:a.com leek recipe',
      'site:b.com leek recipe',
      'site:a.com egg recipe',
      'site:b.com egg recipe',
    ]);
    expect(server.braveSearches(['a.com'], []).map((s) => s.q)).toEqual(['site:a.com recipe']);
    const five = ['a.com', 'b.com', 'c.com', 'd.com', 'e.com'];
    expect(server.braveSearches(five, ['1', '2', '3', '4'])).toHaveLength(15);
    // Ten sites: just the food that expires soonest, on every site.
    const ten = Array.from({ length: 10 }, (_, i) => `s${i}.com`);
    expect(server.braveSearches(ten, ['leek', 'egg']).map((s) => s.food)).toEqual(Array(10).fill('leek'));
  });

  test('keeps recipe pages on the sites, merges what several foods found, and puts those first', async () => {
    const { f, asked, headers } = fakeBrave({
      'site:budgetbytes.com blackberry recipe': [
        { title: 'Blackberry <strong>Cobbler</strong>', url: 'https://www.budgetbytes.com/blackberry-cobbler/', description: 'Sweet &amp; <strong>easy</strong>.' },
        { title: 'Berry Smoothie', url: 'https://www.budgetbytes.com/berry-smoothie/' },
        { title: 'Search', url: 'https://www.budgetbytes.com/?s=blackberry' },
        { title: 'Category', url: 'https://www.budgetbytes.com/category/dessert/' },
        { title: 'Elsewhere', url: 'https://example.com/blackberry' },
      ],
      'site:seriouseats.com blackberry recipe': [{ title: 'Blackberry Peanut Bars', url: 'https://www.seriouseats.com/blackberry-peanut-bars' }],
      'site:budgetbytes.com blueberry recipe': [{ title: 'Berry Smoothie', url: 'https://www.budgetbytes.com/berry-smoothie/' }],
      'site:seriouseats.com blueberry recipe': [
        { title: 'Blueberry Pie', url: 'https://www.seriouseats.com/blueberry-pie' },
        { title: 'Not https', url: 'http://www.seriouseats.com/blueberry-jam' },
      ],
    });
    const out = await server.braveFindRecipes(
      { sites: ['budgetbytes.com', 'seriouseats.com'], ingredients: ['blackberry', 'blueberry'], allergies: ['peanut'] },
      'brave-key',
      { cache: memoryCache(), fetch: f },
    );
    expect(asked.sort()).toEqual([
      'site:budgetbytes.com blackberry recipe',
      'site:budgetbytes.com blueberry recipe',
      'site:seriouseats.com blackberry recipe',
      'site:seriouseats.com blueberry recipe',
    ]);
    expect(new Set(headers)).toEqual(new Set(['brave-key']));
    expect(out.engine).toBe('brave');
    expect(out.recipes).toEqual([
      { title: 'Berry Smoothie', url: 'https://www.budgetbytes.com/berry-smoothie/', site: 'budgetbytes.com', why: '', uses: ['blackberry', 'blueberry'] },
      { title: 'Blackberry Cobbler', url: 'https://www.budgetbytes.com/blackberry-cobbler/', site: 'budgetbytes.com', why: 'Sweet & easy.', uses: ['blackberry'] },
      { title: 'Blueberry Pie', url: 'https://www.seriouseats.com/blueberry-pie', site: 'seriouseats.com', why: '', uses: ['blueberry'] },
    ]);
  });

  test('answers are kept for a day, so the same search again costs nothing', async () => {
    const cache = memoryCache();
    const { f, asked } = fakeBrave({ 'site:a.com leek recipe': [{ title: 'Leek soup', url: 'https://a.com/leek-soup' }] });
    const r = { sites: ['a.com'], ingredients: ['leek'], allergies: [] };
    await server.braveFindRecipes(r, 'k', { cache, fetch: f });
    const again = await server.braveFindRecipes(r, 'k', { cache, fetch: f });
    expect(asked).toHaveLength(1);
    expect(again.recipes.map((x) => x.title)).toEqual(['Leek soup']);
  });

  test('some searches failing still gives the rest; all failing says why', async () => {
    const some = fakeBrave({ 'site:a.com leek recipe': 500, 'site:b.com leek recipe': [{ title: 'Leek tart', url: 'https://b.com/leek-tart' }] });
    const out = await server.braveFindRecipes({ sites: ['a.com', 'b.com'], ingredients: ['leek'], allergies: [] }, 'k', { cache: memoryCache(), fetch: some.f });
    expect(out.recipes.map((x) => x.title)).toEqual(['Leek tart']);

    const bad = fakeBrave({ 'site:a.com leek recipe': 401 });
    await expect(server.braveFindRecipes({ sites: ['a.com'], ingredients: ['leek'], allergies: [] }, 'k', { cache: memoryCache(), fetch: bad.f })).rejects.toThrow(
      "The server's Brave Search key is invalid.",
    );
    const busy = fakeBrave({ 'site:a.com leek recipe': 429 });
    await expect(server.braveFindRecipes({ sites: ['a.com'], ingredients: ['leek'], allergies: [] }, 'k', { cache: memoryCache(), fetch: busy.f })).rejects.toThrow(/busy/);
  });

  test('used instead of AI when the admin picked it and the key is set; searches blocked sites too', async () => {
    process.env.BRAVE_SEARCH_API_KEY = 'brave-key';
    const { f, asked } = fakeBrave({ 'site:seriouseats.com blackberry recipe': [{ title: 'Blackberry Pie', url: 'https://www.seriouseats.com/blackberry-pie' }] });
    const out = await handleApi('find-recipes', FIND, { cache: memoryCache(), fetch: f, settings: settingsWith('brave') });
    expect(out.status).toBe(200);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(asked).toContain('site:seriouseats.com blackberry recipe');
    expect(out.body).toMatchObject({ engine: 'brave', blocked: [], recipes: [{ title: 'Blackberry Pie', site: 'seriouseats.com', uses: ['blackberry'] }] });
  });

  test('a Brave error is the answer, in Spanish too', async () => {
    process.env.BRAVE_SEARCH_API_KEY = 'brave-key';
    const { f } = fakeBrave({ 'site:budgetbytes.com blackberry recipe': 429 });
    const out = await handleApi('find-recipes', { ...FIND, sites: ['budgetbytes.com'], ingredients: ['blackberry'], lang: 'es' }, { cache: memoryCache(), fetch: f, settings: settingsWith('brave') });
    expect(out).toEqual({ status: 429, body: { error: 'Brave Search está ocupado o se quedó sin búsquedas por ahora. Intenta más tarde.' } });
  });

  test('picked but no key on the server: AI search as before', async () => {
    mockCreate.mockResolvedValueOnce(reported([]));
    const { f, asked } = fakeBrave({});
    const out = await handleApi('find-recipes', FIND, { cache: memoryCache(), fetch: f, settings: settingsWith('brave') });
    expect(out.body).toEqual({ recipes: [], blocked: ['seriouseats.com'], engine: 'ai' });
    expect(asked).toEqual([]);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });

  test('a key but AI picked (the default): AI search', async () => {
    process.env.BRAVE_SEARCH_API_KEY = 'brave-key';
    mockCreate.mockResolvedValueOnce(reported([]));
    const { f, asked } = fakeBrave({});
    await handleApi('find-recipes', FIND, { cache: memoryCache(), fetch: f, settings: settingsWith('ai') });
    expect(asked).toEqual([]);
    expect(mockCreate).toHaveBeenCalledTimes(1);
  });
});
