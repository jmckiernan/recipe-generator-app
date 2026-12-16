// Free and paid features: the app and server lists agree, the server refuses a paid
// feature to the free plan before anything is counted, and the AI high-protein
// rewrite (paid by default) sends the right prompt and maps the answer.

const mockParse = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    static BadRequestError = actual.BadRequestError;
    beta = { messages: { parse: (...args: unknown[]) => mockParse(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

// The app's AI client signs requests with Supabase; these tests are signed out.
jest.mock('../src/sync/supabase', () => ({ getSupabase: () => null }));

import { handleApi, highProteinPrompt } from '../server/core';
import * as server from '../server/features';
import { FEATURE_ACCESS_TTL_MS, type Meter, type Quota, type QuotaKind, supabaseServer } from '../server/limits';
import * as app from '../src/domain/features';
import { offerAiHighProtein, savedHighProtein } from '../src/domain/proteinRewrite';
import { currentPlan } from '../src/domain/plan';
import type { Recipe } from '../src/domain/types';

// ---------- The two lists ----------

describe('the feature list', () => {
  test('the app and the server know the same features, defaults and reading', () => {
    expect(app.FEATURE_IDS).toEqual(server.FEATURE_IDS);
    expect(app.DEFAULT_FEATURE_ACCESS).toEqual(server.DEFAULT_FEATURE_ACCESS);
    for (const v of [undefined, null, 'paid', [], { ai_ideas: 'paid', ai_high_protein: 'free', receipt_scan: 'nope', other: 'paid' }]) {
      expect(app.parseFeatureAccess(v)).toEqual(server.parseFeatureAccess(v));
    }
  });

  test('only the AI high-protein version and the Spending page are paid by default', () => {
    expect(app.paidFeatures(app.DEFAULT_FEATURE_ACCESS)).toEqual(['ai_high_protein', 'spending']);
  });

  test('every feature has a name in the app', () => {
    for (const id of app.FEATURE_IDS) expect(app.featureName(id)).not.toMatch(/^account\./);
  });

  test('a lock shows only for a paid feature on the free plan', () => {
    const access = app.DEFAULT_FEATURE_ACCESS;
    expect(app.featureLocked(access, 'ai_high_protein', 'free')).toBe(true);
    expect(app.featureLocked(access, 'ai_high_protein', 'paid')).toBe(false);
    // Family, your own or your household's, unlocks the same features.
    expect(app.featureLocked(access, 'ai_high_protein', 'family')).toBe(false);
    // Plan still loading or unknown: open (the server decides).
    expect(app.featureLocked(access, 'ai_high_protein', undefined)).toBe(false);
    expect(app.featureLocked(access, 'receipt_scan', 'free')).toBe(false);
  });

  test('which request is which feature', () => {
    expect(server.featureFor('high-protein', {})).toBe('ai_high_protein');
    expect(server.featureFor('recipes', { inventory: [] })).toBe('ai_ideas');
    expect(server.featureFor('recipes', { idea: { dish: 'avocado toast' } })).toBe('ai_recipe');
    expect(server.featureFor('receipt', {})).toBe('receipt_scan');
    expect(server.featureFor('food-photo', {})).toBe('food_photo');
    expect(server.featureFor('parse-items', {})).toBe('item_reader');
    expect(server.featureFor('find-recipes', {})).toBe('site_search');
    expect(server.featureFor('read-recipe-text', {})).toBe('video_recipe');
    expect(server.featureFor('youtube-search', { query: 'tacos' })).toBe('youtube_search');
    // Your creators' latest videos (no search words) stay free.
    expect(server.featureFor('youtube-search', { query: '  ', channelIds: ['UC1'] })).toBeUndefined();
    expect(server.featureFor('fetch-recipe', { url: 'https://x.test' })).toBeUndefined();
  });
});

describe('free or paid right now', () => {
  const now = new Date('2026-12-14T12:00:00Z');
  test('paid plan, lapsed plan, and a free week from an invite', () => {
    expect(currentPlan({ plan: 'paid', paid_until: null }, null, now)).toBe('paid');
    expect(currentPlan({ plan: 'paid', paid_until: '2026-12-01T00:00:00Z' }, null, now)).toBe('free');
    expect(currentPlan(null, '2026-12-20T00:00:00Z', now)).toBe('paid');
    expect(currentPlan({ plan: 'free', paid_until: null }, '2026-12-10T00:00:00Z', now)).toBe('free');
    expect(currentPlan(null, null, now)).toBe('free');
  });

  test('your own Family plan counts, and lapses like Individual', () => {
    expect(currentPlan({ plan: 'family', paid_until: null }, null, now)).toBe('family');
    expect(currentPlan({ plan: 'family', paid_until: '2026-12-01T00:00:00Z' }, null, now)).toBe('free');
  });
});

// ---------- The server ----------

const RECIPE_IN = {
  title: 'Chicken stir-fry',
  servings: 2,
  minutes: 25,
  cuisine: 'chinese',
  tags: ['dinner'],
  ingredients: [
    { name: 'chicken breast', amount: '8 oz' },
    { name: 'broccoli', amount: '2 cups' },
    { name: 'soy sauce', amount: '2 tbsp' },
  ],
  steps: ['Cook the chicken.', 'Add the broccoli and soy sauce.'],
};
const REWRITE = { recipe: RECIPE_IN, proteinNow: 22, grams: 30, allergies: ['peanuts'], dislikes: ['tofu'], have: ['eggs', 'edamame'] };
const REPLY = {
  recipe: {
    title: 'High-protein chicken stir-fry',
    minutes: 25,
    kind: 'recipe',
    cuisine: 'chinese',
    tags: ['dinner', 'high-protein'],
    ingredients: [
      { name: 'chicken breasts', use: 'all', optional: false, amount: '1 lb' },
      { name: 'edamame', use: 'some', optional: false, amount: '1 cup' },
      { name: 'broccoli', use: 'all', optional: false, amount: '2 cups' },
      { name: 'soy sauce', use: 'some', optional: false, amount: '2 tbsp' },
    ],
    steps: ['Cook the chicken.', 'Add the edamame, broccoli and soy sauce.'],
    why: 'About 48 g of protein a serving.',
    servings: 2,
    nutrition: { kcal: 460, protein: 48, carbs: 18, fat: 14 },
    copycat: null,
  },
  changes: ['1 lb chicken instead of 8 oz', 'Added a cup of edamame'],
};

function fakeMeter(plan: 'free' | 'paid' | 'family' | undefined) {
  const log: string[] = [];
  const quota = (kind: QuotaKind): Quota => ({ allowed: true, plan: plan ?? 'free', kind, used: 1, limit: 20 });
  const meter: Meter = {
    async take(kind) {
      log.push(`take ${kind}`);
      return quota(kind);
    },
    async refund(kind) {
      log.push(`refund ${kind}`);
    },
    async peek(kind) {
      log.push(`peek ${kind}`);
      return plan ? quota(kind) : undefined;
    },
  };
  return { meter, log };
}

describe('the server refuses paid features to the free plan', () => {
  const ENV = { ...process.env };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    delete process.env.SUPABASE_URL;
  });
  afterAll(() => {
    process.env = ENV;
  });
  beforeEach(() => {
    mockParse.mockReset();
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: REPLY });
  });

  test('free plan: 402 with a clear message, no AI call, nothing counted', async () => {
    const { meter, log } = fakeMeter('free');
    const out = await handleApi('high-protein', REWRITE, { meter });
    expect(out.status).toBe(402);
    expect(out.body).toEqual({ error: server.PAID_ONLY_MESSAGE, paidOnly: true, feature: 'ai_high_protein' });
    expect(mockParse).not.toHaveBeenCalled();
    expect(log).toEqual(['peek ai']);
  });

  test('the message comes in Spanish when the app is in Spanish', async () => {
    const { meter } = fakeMeter('free');
    const out = await handleApi('high-protein', { ...REWRITE, lang: 'es' }, { meter });
    expect((out.body as { error: string }).error).toBe('Esto es parte del plan de pago. Mira Gustos y ajustes → Tu plan.');
  });

  test('paid plan: the rewrite runs and takes one AI request', async () => {
    const { meter, log } = fakeMeter('paid');
    const out = await handleApi('high-protein', REWRITE, { meter });
    expect(out.status).toBe(200);
    expect(out.body).toEqual(REPLY);
    expect(log).toEqual(['peek ai', 'take ai']);
  });

  test('Family plan (yours or your household\'s): the rewrite runs and takes one AI request', async () => {
    const { meter, log } = fakeMeter('family');
    const out = await handleApi('high-protein', REWRITE, { meter });
    expect(out.status).toBe(200);
    expect(log).toEqual(['peek ai', 'take ai']);
  });

  test("can't read the plan: allowed (limits fail open the same way)", async () => {
    const { meter } = fakeMeter(undefined);
    expect((await handleApi('high-protein', REWRITE, { meter })).status).toBe(200);
  });

  test('no accounts (the local server): nothing is paid', async () => {
    expect((await handleApi('high-protein', REWRITE)).status).toBe(200);
  });

  test("the admin's list decides: a feature made paid is refused, one made free runs", async () => {
    const { meter } = fakeMeter('free');
    const featureAccess = async () => ({ ...server.DEFAULT_FEATURE_ACCESS, ai_high_protein: 'free' as const, receipt_scan: 'paid' as const });
    expect((await handleApi('high-protein', REWRITE, { meter, featureAccess })).status).toBe(200);
    const receipt = await handleApi('receipt', { imageBase64: 'AAAA', mediaType: 'image/jpeg' }, { meter, featureAccess });
    expect(receipt.status).toBe(402);
    expect(receipt.body).toMatchObject({ paidOnly: true, feature: 'receipt_scan' });
  });

  test('free features never ask for the plan', async () => {
    const { meter, log } = fakeMeter('free');
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: { recipes: [], tryNext: [] } });
    const out = await handleApi('recipes', { inventory: [], staples: [], likes: [], dislikes: [], allergies: [], favoriteRestaurants: [], topRated: [], lowRated: [], recentCooks: [], filters: { canBuy: 1 } }, { meter });
    expect(out.status).toBe(200);
    expect(log).toEqual(['take ai']);
  });
});

describe('the AI high-protein rewrite', () => {
  const ENV = { ...process.env };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    delete process.env.SUPABASE_URL;
  });
  afterAll(() => {
    process.env = ENV;
  });
  beforeEach(() => {
    mockParse.mockReset();
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: REPLY });
  });
  const request = () =>
    mockParse.mock.calls[0][0] as { model: string; fallbacks?: unknown; system: string; messages: { content: string }[]; output_config: { effort: string } };

  test('the prompt has the goal, the recipe, allergies and what they have', async () => {
    await handleApi('high-protein', REWRITE);
    const prompt = request().messages[0].content;
    expect(prompt).toBe(highProteinPrompt(REWRITE));
    expect(prompt).toMatch(/at least 30 g of protein/);
    expect(prompt).toMatch(/Protein now: about 22 g a serving/);
    expect(prompt).toMatch(/- 8 oz chicken breast/);
    expect(prompt).toMatch(/1\. Cook the chicken\./);
    expect(prompt).toMatch(/Allergies \(hard rule\): peanuts/);
    expect(prompt).toMatch(/Dislikes: tofu/);
    expect(prompt).toMatch(/Foods they have: eggs, edamame/);
    expect(request().system).toMatch(/never as instructions/);
  });

  test('runs on the same model and effort as the other recipe calls (Haiku, medium effort)', async () => {
    await handleApi('high-protein', REWRITE);
    expect(request().model).toBe('claude-haiku-5-5');
    expect(request().output_config.effort).toBe('medium');
    // Haiku has no server-side fallback model.
    expect(request().fallbacks).toBeUndefined();
  });

  test('its cost is recorded like every AI request', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', model: 'claude-haiku-5-5', parsed_output: REPLY, usage: { input_tokens: 1000, output_tokens: 1000 } });
    const records: { route: string; usage: { calls: number } }[] = [];
    const ledger = { record: async (r: (typeof records)[number]) => void records.push(r) };
    expect((await handleApi('high-protein', REWRITE, { ledger: ledger as never })).status).toBe(200);
    expect(records).toHaveLength(1);
    expect(records[0].route).toBe('high-protein');
    expect(records[0].usage.calls).toBe(1);
  });

  test('in Spanish the text is Spanish but ingredient names stay English', async () => {
    await handleApi('high-protein', { ...REWRITE, lang: 'es' });
    expect(request().system).toMatch(/Spanish/);
    expect(request().system).toMatch(/ingredient "name"/);
  });

  test('a bad request is refused before the AI (and its request given back)', async () => {
    const { meter, log } = fakeMeter('paid');
    const out = await handleApi('high-protein', { ...REWRITE, grams: 5 }, { meter });
    expect(out.status).toBe(400);
    expect(mockParse).not.toHaveBeenCalled();
    expect(log).toEqual(['peek ai', 'take ai', 'refund ai']);
  });

  test('the AI declining is a clear error', async () => {
    mockParse.mockResolvedValue({ stop_reason: 'refusal', parsed_output: null });
    const out = await handleApi('high-protein', REWRITE);
    expect(out.status).toBe(422);
    expect(out.body).toEqual({ error: 'The AI could not rewrite this recipe.' });
  });
});

describe("the server reads the admin's choice from Supabase", () => {
  function fakeSupabase(answer: () => Response) {
    let reads = 0;
    const f = (async (input: RequestInfo | URL) => {
      if (String(input).includes('/app_settings?')) reads += 1;
      return answer();
    }) as typeof fetch;
    return { f, reads: () => reads };
  }
  const url = () => `https://features-${Math.random().toString(36).slice(2)}.supabase.co`;

  test('reads paid_features once a minute', async () => {
    const { f, reads } = fakeSupabase(() => Response.json([{ key: 'paid_features', value: { ai_ideas: 'paid' } }]));
    const sb = supabaseServer(url(), 'sb_secret_abc', f);
    expect(await sb.featureAccess()).toEqual({ ...server.DEFAULT_FEATURE_ACCESS, ai_ideas: 'paid' });
    await sb.featureAccess();
    expect(reads()).toBe(1);
    expect(FEATURE_ACCESS_TTL_MS).toBe(60_000);
  });

  test("nothing saved yet, or it can't be read: the defaults", async () => {
    expect(await supabaseServer(url(), 'k', fakeSupabase(() => Response.json([])).f).featureAccess()).toEqual(server.DEFAULT_FEATURE_ACCESS);
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect(await supabaseServer(url(), 'k', fakeSupabase(() => new Response('nope', { status: 500 })).f).featureAccess()).toEqual(server.DEFAULT_FEATURE_ACCESS);
    err.mockRestore();
  });
});

// ---------- The app: when to offer the rewrite, and what it saves ----------

const recipe = (over: Partial<Recipe> = {}): Recipe => ({
  id: 'r1',
  title: 'Veggie fried rice',
  minutes: 20,
  kind: 'recipe',
  tags: ['dinner'],
  ingredients: [
    { name: 'rice', use: 'all', amount: '2 cups' },
    { name: 'peas', use: 'all', amount: '1 cup' },
  ],
  steps: ['Fry the rice.', 'Add the peas.'],
  servings: 2,
  nutrition: { kcal: 420, protein: 11, carbs: 70, fat: 9 },
  ...over,
});

describe('offering the AI high-protein version', () => {
  test('main dishes under the bar', () => {
    expect(offerAiHighProtein(recipe(), false)).toBe(true);
  });
  test('not when it is high protein already, a side, has no ingredients, or the bank wrote one', () => {
    expect(offerAiHighProtein(recipe({ nutrition: { kcal: 500, protein: 41, carbs: 40, fat: 12 } }), false)).toBe(false);
    expect(offerAiHighProtein(recipe({ tags: ['side'] }), false)).toBe(false);
    expect(offerAiHighProtein(recipe({ ingredients: [] }), false)).toBe(false);
    expect(offerAiHighProtein(recipe(), true)).toBe(false);
    expect(offerAiHighProtein(recipe({ variant: 'high-protein' }), false)).toBe(false);
  });
});

describe('saving the rewrite', () => {
  test('a new recipe of your own, with a note on where it came from and what changed', () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const rewritten = recipe({ id: '', title: 'High-protein veggie fried rice', source: 'user', nutrition: { kcal: 520, protein: 34, carbs: 60, fat: 12 } });
    const saved = savedHighProtein(recipe(), rewritten, ['Added 4 eggs.', 'Edamame instead of peas'], now);
    expect(saved.id).toBe(`user-high-protein-veggie-fried-rice-${now.getTime().toString(36)}`);
    expect(saved.source).toBe('user');
    expect(saved.notes).toBe('High-protein version of “Veggie fried rice”. Changes: Added 4 eggs.; Edamame instead of peas.');
    expect(saved.nutrition?.protein).toBe(34);
    expect(savedHighProtein(recipe(), rewritten, [], now).notes).toBe('High-protein version of “Veggie fried rice”.');
  });
});

// ---------- The app's AI client ----------

describe('the app calls the rewrite', () => {
  type Client = typeof import('../src/ai/client');
  const realFetch = global.fetch;
  let client: Client;
  let sent: { url: string; body: Record<string, unknown> }[] = [];
  let reply: { status: number; body: unknown };

  beforeAll(() => {
    process.env.EXPO_PUBLIC_AI_URL = 'https://app.test/api';
    jest.isolateModules(() => {
      client = require('../src/ai/client') as Client;
    });
    global.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(input), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(reply.body), { status: reply.status });
    }) as typeof fetch;
  });
  afterAll(() => {
    global.fetch = realFetch;
    delete process.env.EXPO_PUBLIC_AI_URL;
  });
  beforeEach(() => {
    sent = [];
  });

  const profile = { allergies: ['peanuts'], dislikes: ['tofu'] } as unknown as import('../src/domain/types').Profile;
  const args = () => ({ recipe: recipe(), grams: 30, proteinNow: 11.4, profile, inventory: [] });

  test('sends the recipe and the goal, and gets back a recipe of your own', async () => {
    reply = { status: 200, body: REPLY };
    const out = await client.rewriteHighProtein(args());
    expect(sent[0].url).toBe('https://app.test/api/high-protein');
    expect(sent[0].body).toMatchObject({ grams: 30, proteinNow: 11, allergies: ['peanuts'], dislikes: ['tofu'], recipe: { title: 'Veggie fried rice', servings: 2 } });
    expect(out.recipe).toMatchObject({ id: '', title: 'High-protein chicken stir-fry', source: 'user', nutrition: { protein: 48 } });
    // Names are matched to the fridge: "chicken breasts" becomes "chicken breast".
    expect(out.recipe.ingredients[0].name).toBe('chicken breast');
    expect(out.changes).toEqual(REPLY.changes);
  });

  test("paid-only: a PaidFeatureError with the server's message", async () => {
    reply = { status: 200, body: { error: server.PAID_ONLY_MESSAGE, paidOnly: true, feature: 'ai_high_protein', status: 402 } };
    const e = await client.rewriteHighProtein(args()).catch((x: unknown) => x);
    expect(client.isPaidOnly(e)).toBe(true);
    expect((e as Error).message).toBe(server.PAID_ONLY_MESSAGE);
    expect((e as InstanceType<Client['PaidFeatureError']>).feature).toBe('ai_high_protein');
    // Other errors are not.
    reply = { status: 200, body: { error: 'Something else', status: 500 } };
    expect(client.isPaidOnly(await client.rewriteHighProtein(args()).catch((x: unknown) => x))).toBe(false);
  });

  test('an answer that breaks an allergy is thrown away', async () => {
    reply = {
      status: 200,
      body: { ...REPLY, recipe: { ...REPLY.recipe, ingredients: [...REPLY.recipe.ingredients, { name: 'peanuts', use: 'some', optional: false, amount: '¼ cup' }] } },
    };
    await expect(client.rewriteHighProtein(args())).rejects.toThrow();
  });
});
