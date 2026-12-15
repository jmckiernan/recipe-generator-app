// Every AI route on the server (netlify/functions/api.mts → server/core.ts), with every way
// the Claude API can fail. The app shows the server's `error` text as it is
// (src/ai/client.ts), so it has to make sense to a person. A request the AI turned away is
// given back to the day's (or month's) allowance; one it answered counts, because it was paid
// for, even if the answer can't be used. ai.spec.ts checks the same on screen for Tonight's
// /api/recipes; this checks every route at the API, with valid requests from a paid account
// (so the free plan's 3 a day don't get in the way). No browser.

import type { APIRequestContext } from '@playwright/test';
import type { AiReply, AiRoute } from '../support/control';
import { expect, test } from '../support/fixtures';

type Route = 'recipes' | 'high-protein' | 'receipt' | 'food-photo' | 'find-recipes' | 'parse-items' | 'read-recipe-text';

const IMAGE = { imageBase64: 'iVBORw0KGgo'.padEnd(200, 'A'), mediaType: 'image/png' };

/** A valid request for each route, as the app sends it. */
const BODIES: Record<Route, unknown> = {
  recipes: {
    inventory: [{ name: 'chicken', amount: '1', daysLeft: 3 }],
    staples: ['salt'],
    likes: [],
    dislikes: [],
    allergies: [],
    favoriteRestaurants: [],
    topRated: [],
    lowRated: [],
    recentCooks: [],
    filters: { canBuy: 0 },
  },
  'high-protein': { recipe: { title: 'Pasta with peas', ingredients: [{ name: 'pasta' }, { name: 'peas' }], steps: ['Boil.'] }, grams: 30, allergies: [], dislikes: [] },
  receipt: IMAGE,
  'food-photo': IMAGE,
  'find-recipes': { sites: ['example.com'], ingredients: ['chicken'], likes: [], allergies: [] },
  'parse-items': { lines: ['2 bags of mystery stuff'], today: '2026-12-15', groups: ['cheese: Cheese'] },
  'read-recipe-text': { text: 'Ingredients: 2 eggs, 1 cup flour, 1 cup milk. Mix and fry.', platform: 'youtube' },
};

/** Which allowance each route uses (server/core.ts AI_ROUTES). */
const KIND: Record<Route, 'ai' | 'site_search'> = {
  recipes: 'ai',
  'high-protein': 'ai',
  receipt: 'ai',
  'food-photo': 'ai',
  'find-recipes': 'site_search',
  'parse-items': 'ai',
  'read-recipe-text': 'ai',
};

/** The feature each route is (server/features.ts featureFor): what Admin switches on or off. */
const FEATURE: Record<Route, string> = {
  recipes: 'ai_ideas',
  'high-protein': 'ai_high_protein',
  receipt: 'receipt_scan',
  'food-photo': 'food_photo',
  'find-recipes': 'site_search',
  'parse-items': 'item_reader',
  'read-recipe-text': 'video_recipe',
};

/** What each route says when the AI declines. */
const DECLINED: Record<Route, RegExp> = {
  recipes: /declined this request\. Try rephrasing/,
  'high-protein': /could not rewrite this recipe/,
  receipt: /Could not read this image/,
  'food-photo': /Could not read this image/,
  'find-recipes': /search was declined/,
  'parse-items': /Could not read these lines/,
  'read-recipe-text': /Could not read this text/,
};

/** Raw programming text that must never reach a person. */
const RAW = /undefined|\bnull\b|\[object Object\]|TypeError|Cannot read properties|ZodError|"code":|\n\s+at /;

// [what the fake Claude API does, what the person should be told, whether the request is
// given back]. It's given back when the AI turned the call away or couldn't be reached. Once
// the AI has answered (or timed out mid-answer) the call is paid for, so it counts even when
// the answer can't be used (server/core.ts).
const FAILURES: [string, AiReply, RegExp, boolean][] = [
  ['429 rate limit', { status: 429, type: 'rate_limit_error', message: 'Too many requests' }, /busy|try again/i, true],
  ['500 from the AI', { status: 500, type: 'api_error', message: 'Internal error' }, /try again/i, true],
  ['529 overloaded', { status: 529, type: 'overloaded_error', message: 'Overloaded' }, /busy|try again/i, true],
  ['a timeout', { timeout: true }, /took too long/i, false],
  ['a dropped connection', { networkError: true }, /reach|connection|try again/i, true],
  ["text that isn't JSON", { text: 'Sure! Here you go: 1. Soup' }, /try again/i, false],
  ['empty text', { text: '' }, /try again/i, false],
  ['JSON of the wrong shape', { json: { nothing: 'here' } }, /try again/i, false],
];

async function ask(request: APIRequestContext, ns: string, token: string, route: Route) {
  const r = await request.post(`/api/${route}`, { headers: { authorization: `Bearer ${token}`, 'x-e2e-ns': ns }, data: BODIES[route] });
  // Long AI calls are streamed: the answer is 200 with the real status in the body.
  const body = JSON.parse(await r.text()) as Record<string, unknown>;
  return { status: typeof body.status === 'number' ? body.status : r.status(), body };
}

const ROUTES = Object.keys(BODIES) as Route[];

for (const route of ROUTES) {
  test.describe(`/api/${route}`, () => {
    let token = '';
    test.beforeEach(async ({ control }) => {
      token = (await control.session('cook@example.com')).access_token;
      await control.setPlan('cook@example.com', 'paid', '2099-01-01T00:00:00Z');
    });

    const used = async (control: { rows: (t: string) => Promise<Record<string, unknown>[]> }) =>
      (await control.rows('usage_daily')).filter((r) => r.kind === KIND[route]).reduce((n, r) => n + Number(r.used), 0);

    test('answers a valid request and counts it', async ({ control, request }) => {
      const { status, body } = await ask(request, control.ns, token, route);
      expect(status).toBe(200);
      expect(body.error).toBeUndefined();
      expect(await used(control)).toBe(1);
    });

    for (const [what, reply, told, givenBack] of FAILURES) {
      // The fake answers a recipe-site search with its report tool, so text can't go wrong there.
      if (route === 'find-recipes' && ('text' in reply || 'json' in reply)) continue;
      test(`the AI failing with ${what}: a message a person understands, and the request ${givenBack ? 'is given back' : 'counts'}`, async ({ control, request }) => {
        await control.ai(route as AiRoute, [reply]);
        const { status, body } = await ask(request, control.ns, token, route);
        expect(status).toBeGreaterThanOrEqual(400);
        expect(typeof body.error).toBe('string');
        expect(body.error).not.toMatch(RAW);
        expect(await used(control), givenBack ? 'turned away before the AI did any work: given back' : 'the AI did the work: it counts').toBe(givenBack ? 0 : 1);
        expect(body.error).toMatch(told);
      });
    }

    test('an account the admin blocked from AI is refused before anything is counted or sent', async ({ control, request }) => {
      const u = await control.user('cook@example.com');
      await control.insert('account_flags', [{ user_id: u.id, tester: false, ai_blocked: true, note: '' }]);
      const { status, body } = await ask(request, control.ns, token, route);
      expect(status).toBe(403);
      expect(body).toMatchObject({ aiBlocked: true, feature: FEATURE[route] });
      expect(body.error).toBe('AI features and YouTube search are turned off for this account.');
      expect(await used(control)).toBe(0);
      expect(await control.aiCalls()).toHaveLength(0);
    });

    test('switched off it is refused for everyone; testers only, for all but testers', async ({ control, request }) => {
      await control.setting('feature_switches', { [FEATURE[route]]: 'off' });
      let r = await ask(request, control.ns, token, route);
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ featureOff: true, feature: FEATURE[route] });
      await control.setting('feature_switches', { [FEATURE[route]]: 'testers' });
      r = await ask(request, control.ns, token, route);
      expect(r.status).toBe(403);
      expect(r.body).toMatchObject({ testersOnly: true, feature: FEATURE[route] });
      expect(await used(control)).toBe(0);
      expect(await control.aiCalls()).toHaveLength(0);
      // Marked as a tester under Admin → People: it works, and counts as usual.
      const u = await control.user('cook@example.com');
      await control.insert('account_flags', [{ user_id: u.id, tester: true, ai_blocked: false, note: '' }]);
      r = await ask(request, control.ns, token, route);
      expect(r.status).toBe(200);
      expect(await used(control)).toBe(1);
    });

    test('the AI declining says so in words for this screen, and the request counts', async ({ control, request }) => {
      await control.ai(route as AiRoute, [{ refusal: true }]);
      const { status, body } = await ask(request, control.ns, token, route);
      expect(status).toBe(422);
      expect(body.error).toMatch(DECLINED[route]);
      expect(await used(control), 'the AI read the request before declining it').toBe(1);
    });
  });
}
