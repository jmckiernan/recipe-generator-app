// AI ideas on Tonight: success, every way the Claude API or our server can fail, the
// daily limit, the admin's pause, spending cap and paid lock, and allergens in what the
// AI sends back. The Claude API is the fake in e2e/server/anthropic.ts; what the browser
// gets from /api/recipes is replaced with page.route where the server can't be made to
// send it.

import type { Page } from '@playwright/test';
import type { App } from '../support/app';
import { MEAL_ASKED, type AiReply } from '../support/control';
import { bug, expect, test } from '../support/fixtures';

const EMAIL = 'cook@example.com';

async function onTonightWithFood(app: App, signedIn = true) {
  if (signedIn) await app.injectSession(EMAIL);
  await app.start('/fridge');
  await app.addFood('chicken, rice, 2 onions, spinach');
  await app.nav('tonight');
}

/** "Get fresh ideas" under "Ask for something specific" (always there when AI is on). */
const askButton = (app: App) => app.page.getByRole('button', { name: app.t('tonight.results.getFreshIdeas'), exact: true });

const ideaLinks = (page: Page) => page.getByRole('link', { name: /E2E |Sartén E2E/ });

/** An AI message on Tonight (the E2E-040 test checks it shows only once). */
const said = (page: Page, text: string | RegExp) => page.getByText(text).first();

/** Raw programming text that must never reach the screen. */
const RAW = /undefined|\bnull\b|\[object Object\]|TypeError|Cannot read properties|ZodError|"code":/;

function recipe(title: string, ingredients: string[]) {
  return {
    title,
    minutes: 20,
    kind: 'recipe',
    cuisine: 'american',
    // Tonight hides ideas that don't suit its Meal chip, which follows the clock.
    tags: [MEAL_ASKED],
    ingredients: ingredients.map((name, i) => ({ name, use: i ? 'some' : 'all', optional: false, amount: '1 cup' })),
    steps: ['Cook.'],
    why: 'x',
    servings: 2,
    nutrition: { kcal: 400, protein: 30, carbs: 30, fat: 10 },
    copycat: null,
  };
}

test.describe('AI ideas', () => {
  test('signed in: fresh ideas appear and use one of the day\'s AI requests @es @desktop', async ({ app, page, control }) => {
    await onTonightWithFood(app);
    await askButton(app).click();
    await expect(ideaLinks(page).first()).toBeVisible();
    expect((await control.aiCalls()).map((c) => c.route)).toEqual(['recipes']);
    expect(await control.rows('usage_daily')).toEqual([expect.objectContaining({ kind: 'ai', used: 1 })]);
    // An idea opens as a recipe.
    const title = (await ideaLinks(page).first().innerText()).split('\n')[0];
    await ideaLinks(page).first().click();
    await expect(page).toHaveURL(/\/recipe\//);
    await expect(page.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();
  });

  test('signed out: asking says AI needs an account, and nothing is sent to the AI', async ({ app, page, control, allow }) => {
    // The server answers 401, which the browser itself logs as a failed resource.
    allow(/the server responded with a status of 401/);
    await onTonightWithFood(app, false);
    await askButton(app).click();
    await expect(said(page, 'Sign in (Taste → Household) to use AI features.')).toBeVisible();
    await expect(ideaLinks(page)).toHaveCount(0);
    expect(await control.aiCalls()).toEqual([]);
  });

  test('the free plan\'s 3 a day: the 4th request is refused, not counted, and Your plan shows 3 of 3', async ({ app, page, control, t, allow }) => {
    // The server answers the 4th with 429, which the browser logs as a failed resource.
    allow(/the server responded with a status of 429/);
    await onTonightWithFood(app);
    for (let i = 1; i <= 3; i++) {
      await askButton(app).click();
      await expect.poll(async () => (await control.aiCalls()).length).toBe(i);
    }
    await askButton(app).click();
    await expect(said(page, "You've used your 3 free AI requests for today. They reset at midnight UTC.")).toBeVisible();
    expect(await control.aiCalls()).toHaveLength(3);
    expect(await control.rows('usage_daily')).toEqual([expect.objectContaining({ kind: 'ai', used: 3 })]);
    await app.open('/my-plan');
    await expect(page.getByLabel(t('account.plan.usageA11y', { label: t('account.plan.kinds.ai'), used: 3, limit: 3 }))).toBeVisible();
  });

  // [what the fake Claude API does, what the person should be told, whether the request is
  // given back]: it is when the AI turned it away or couldn't be reached; once the AI answered
  // (or timed out mid-answer) it was paid for, so it counts (server/core.ts).
  const FAILURES: [string, AiReply, RegExp, boolean][] = [
    ['429 rate limit', { status: 429, type: 'rate_limit_error', message: 'Too many requests' }, /busy|try again/i, true],
    ['500 from the AI', { status: 500, type: 'api_error', message: 'Internal error' }, /try again/i, true],
    ['529 overloaded', { status: 529, type: 'overloaded_error', message: 'Overloaded' }, /busy|try again/i, true],
    ['a timeout', { timeout: true }, /took too long/i, false],
    ['a dropped connection', { networkError: true }, /reach|connection|try again/i, true],
    ['text that isn\'t JSON', { text: 'Sure! Here are some recipes: 1. Soup' }, /try again/i, false],
    ['empty text', { text: '' }, /try again/i, false],
    ['whitespace only', { text: '   \n  ' }, /try again/i, false],
    ['JSON of the wrong shape', { json: { recipes: 'none' } }, /try again/i, false],
    ['a refusal', { refusal: true }, /declined this request\. Try rephrasing/, false],
  ];
  for (const [what, reply, told, givenBack] of FAILURES) {
    test(`the AI answering with ${what} shows a message and the next try works`, async ({ app, page, control, allow }) => {
      // Our server answers these with a 5xx, which the browser logs as a failed resource.
      allow(/the server responded with a status of 5\d\d/);
      await control.ai('recipes', [reply]);
      await onTonightWithFood(app);
      await askButton(app).click();
      await expect(said(page, told)).toBeVisible();
      await expect(page.getByText(RAW)).toHaveCount(0);
      expect(await control.rows('usage_daily'), givenBack ? 'turned away before the AI did any work: given back' : 'the AI did the work: it counts').toEqual([
        expect.objectContaining({ kind: 'ai', used: givenBack ? 0 : 1 }),
      ]);
      await askButton(app).click();
      await expect(ideaLinks(page).first()).toBeVisible();
      await expect(said(page, told)).toBeHidden();
    });
  }

  // What the browser gets back from /api/recipes, faked in the page: [what, answer, told, open finding]
  const ANSWERS: [string, { status: number; body: string; contentType?: string }, RegExp, string?][] = [
    ['403 (account not on ALLOWED_EMAILS)', { status: 403, body: '{"error":"AI features are not enabled for this account."}' }, /not enabled for this account/],
    ['an HTML 401 page from the host', { status: 401, body: '<html>Login required</html>', contentType: 'text/html' }, /turned this request away \(401\)/],
    [
      '402 paid only (the app had an old list of paid features)',
      { status: 200, body: ' {"error":"This is part of the paid plan. See Taste & settings → Your plan.","paidOnly":true,"feature":"ai_ideas","status":402}' },
      /part of the paid plan/,
    ],
    ['413 request too large', { status: 413, body: '{"error":"Request too large"}' }, /too large/i],
    ['429 from the server, streamed', { status: 200, body: '   {"error":"Busy, try again shortly","status":429}' }, /Busy, try again shortly/],
    ['an HTML 502 page', { status: 502, body: '<html><body>Bad gateway</body></html>', contentType: 'text/html' }, /took too long/],
    ['an HTML 500 page', { status: 500, body: '<html>oops</html>', contentType: 'text/html' }, /AI server error 500/],
    ['an empty 200', { status: 200, body: '' }, /something unexpected/],
    ['a whitespace-only 200', { status: 200, body: '  \n   ' }, /something unexpected/],
    ['malformed JSON', { status: 200, body: '{"recipes": [' }, /something unexpected/],
    ['a 200 with "null"', { status: 200, body: 'null' }, /something unexpected|try again/],
    ['a 200 with a number', { status: 200, body: '42' }, /something unexpected|try again/],
    ['a 200 with recipes that aren\'t a list', { status: 200, body: '{"recipes":"soup"}' }, /something unexpected|try again/],
  ];
  for (const [what, answer, told, finding] of ANSWERS) {
    test(`the server answering with ${what} shows a message, not a crash`, async ({ app, page, control, allow }) => {
      if (finding) bug(finding);
      allow(/the server responded with a status of (4|5)\d\d/);
      await onTonightWithFood(app);
      await page.route('**/api/recipes', (r) => r.fulfill({ status: answer.status, contentType: answer.contentType ?? 'application/json', body: answer.body }));
      await askButton(app).click();
      await expect(said(page, told)).toBeVisible();
      await expect(page.getByText(RAW)).toHaveCount(0);
      expect(await control.aiCalls()).toEqual([]);
      // Back to normal: the real server answers again.
      await page.unroute('**/api/recipes');
      await askButton(app).click();
      await expect(ideaLinks(page).first()).toBeVisible();
    });
  }

  test('a network failure while asking says the AI couldn\'t be reached', async ({ app, page, t, allow }) => {
    // The request is aborted in the page on purpose.
    allow(/requestfailed: POST .*\/api\/recipes net::ERR_FAILED|Failed to load resource: net::ERR_FAILED/);
    await onTonightWithFood(app);
    await page.route('**/api/recipes', (r) => r.abort('failed'));
    await askButton(app).click();
    await expect(said(page, t('lang.ai.unreachable'))).toBeVisible();
  });

  test('an AI error shows once, next to the button that was pressed', async ({ app, page, t, allow }) => {
    // Was E2E-040: with few matches Tonight has two "Get fresh ideas" buttons, and the error shows under both.
    allow(/requestfailed: POST .*\/api\/recipes net::ERR_FAILED|Failed to load resource: net::ERR_FAILED/);
    await onTonightWithFood(app);
    await page.route('**/api/recipes', (r) => r.abort('failed'));
    await askButton(app).click();
    await expect(said(page, t('lang.ai.unreachable'))).toBeVisible();
    await expect(page.getByText(t('lang.ai.unreachable'))).toHaveCount(1);
  });

  test('while asking, the button says it is thinking; a double click sends one request', async ({ app, page, control, t }) => {
    await control.ai('recipes', [{ json: { recipes: [recipe('E2E slow soup', ['chicken', 'rice'])], tryNext: [] }, delayMs: 1500 }]);
    await onTonightWithFood(app);
    await askButton(app).dblclick();
    await expect(page.getByRole('button', { name: t('tonight.results.thinking'), exact: true }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: /E2E slow soup/ })).toBeVisible();
    expect(await control.aiCalls()).toHaveLength(1);
  });

  test('what you type in "Ask for something specific" is sent, and odd text is safe', async ({ app, page, control, t }) => {
    await onTonightWithFood(app);
    const box = page.getByPlaceholder(t('tonight.ask.placeholder'));
    const asked = `<script>window.__xss = 1</script> 🌮 "spicy" tacos, ½ cup salsa — مرحبا ${'x'.repeat(300)}`;
    await box.fill(asked);
    await askButton(app).click();
    await expect(ideaLinks(page).first()).toBeVisible();
    const [call] = await control.aiCalls();
    expect(call.prompt).toContain('🌮 "spicy" tacos, ½ cup salsa — مرحبا');
    expect(await page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  });

  test('a link with ?ask= runs the request once, when signed in', async ({ app, page, control }) => {
    await app.injectSession(EMAIL);
    await app.start('/fridge');
    await app.addFood('chicken, rice, 2 onions, spinach');
    await app.open('/?ask=cheap%20chicken%20bowl');
    await expect(ideaLinks(page).first()).toBeVisible();
    const calls = await control.aiCalls();
    expect(calls).toHaveLength(1);
    expect(calls[0].prompt).toContain('cheap chicken bowl');
  });
});

test.describe('admin controls reach the app', () => {
  test('Pause AI shows the admin\'s message (the Spanish one in Spanish) and costs nothing @es', async ({ app, page, control, lang, allow }) => {
    // Paused AI is a 503 from our server, which the browser logs as a failed resource.
    allow(/the server responded with a status of 503/);
    await control.setting('ai_pause', { paused: true, message: 'Back at 5pm, sorry!', messageEs: 'Volvemos a las 5, perdón.' });
    await onTonightWithFood(app);
    await askButton(app).click();
    await expect(said(page, lang === 'es' ? 'Volvemos a las 5, perdón.' : 'Back at 5pm, sorry!')).toBeVisible();
    expect(await control.aiCalls()).toHaveLength(0);
    expect(await control.rows('usage_daily')).toEqual([]);
  });

  test('Pause AI with no message of its own uses the default one', async ({ app, page, control, allow }) => {
    allow(/the server responded with a status of 503/);
    await control.setting('ai_pause', { paused: true, message: '', messageEs: '' });
    await onTonightWithFood(app);
    await askButton(app).click();
    await expect(said(page, 'AI features are taking a short break. Everything else in Already Dinner still works. Try again a little later.')).toBeVisible();
    expect(await control.aiCalls()).toHaveLength(0);
  });

  test('the daily spending cap stops AI once today\'s measured spend reaches it', async ({ app, page, control, allow }) => {
    allow(/the server responded with a status of 503/);
    await control.setting('ai_daily_budget_usd', 1);
    await control.insert('ai_calls', [{ created_at: new Date().toISOString(), cost_usd: 1.5, route: 'recipes', user_id: null }]);
    await onTonightWithFood(app);
    await askButton(app).click();
    await expect(said(page, "AI features have reached today's limit for the whole app. They start again at midnight UTC; everything else still works.")).toBeVisible();
    expect(await control.aiCalls()).toHaveLength(0);
  });

  test('under the spending cap AI still works', async ({ app, page, control }) => {
    await control.setting('ai_daily_budget_usd', 5);
    await control.insert('ai_calls', [{ created_at: new Date().toISOString(), cost_usd: 1.5, route: 'recipes', user_id: null }]);
    await onTonightWithFood(app);
    await askButton(app).click();
    await expect(ideaLinks(page).first()).toBeVisible();
  });

  test('making AI ideas a paid feature puts a lock in place of the buttons, with a way to the plans', async ({ app, page, control, t }) => {
    await control.setting('paid_features', { ai_ideas: 'paid' });
    await onTonightWithFood(app);
    const lock = t('account.features.paidOnly', { feature: t('account.features.names.ai_ideas') });
    await expect(said(page, lock)).toBeVisible();
    await expect(askButton(app)).toHaveCount(0);
    await page.getByRole('link', { name: `${t('account.features.seePlans')} ›` }).first().click();
    await expect(page).toHaveURL(/\/my-plan$/);
    expect(await control.aiCalls()).toHaveLength(0);
  });

  test('a paid account keeps AI ideas when the admin makes them paid', async ({ app, page, control }) => {
    await control.setting('paid_features', { ai_ideas: 'paid' });
    await control.setPlan(EMAIL, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await onTonightWithFood(app);
    await askButton(app).click();
    await expect(ideaLinks(page).first()).toBeVisible();
  });

  test('switched off, then testers only, while the app is open: it shows why in place of the buttons; a tester gets it @es', async ({ app, page, control, t }) => {
    const name = t('account.features.names.ai_ideas');
    await onTonightWithFood(app);
    await expect(askButton(app)).toBeVisible();
    // Admin changes reach an open app within seconds (Realtime on app_settings), no reload.
    await control.setting('feature_switches', { ai_ideas: 'off' });
    await expect(said(page, t('account.features.off', { feature: name }))).toBeVisible({ timeout: 15_000 });
    await expect(askButton(app)).toHaveCount(0);
    await control.setting('feature_switches', { ai_ideas: 'testers' });
    await expect(said(page, t('account.features.testersOnly', { feature: name }))).toBeVisible({ timeout: 15_000 });
    await expect(askButton(app)).toHaveCount(0);
    expect(await control.aiCalls()).toHaveLength(0);
    // Marked as a tester under Admin → People: it opens (the app reads it when it next starts).
    const u = await control.user(EMAIL);
    await control.insert('account_flags', [{ user_id: u.id, tester: true, ai_blocked: false, note: '' }]);
    await app.reload();
    await askButton(app).click();
    await expect(ideaLinks(page).first()).toBeVisible();
  });

  test('an account the admin blocked from AI sees why in place of the buttons, and nothing is sent', async ({ app, page, control, t }) => {
    const u = await control.user(EMAIL);
    await control.insert('account_flags', [{ user_id: u.id, tester: false, ai_blocked: true, note: 'runaway bill' }]);
    await onTonightWithFood(app);
    await expect(said(page, t('account.features.blocked', { feature: t('account.features.names.ai_ideas') }))).toBeVisible();
    await expect(askButton(app)).toHaveCount(0);
    // The admin's note is for admins only: it never reaches the app.
    await expect(page.getByText('runaway bill')).toHaveCount(0);
    expect(await control.aiCalls()).toHaveLength(0);
  });
});

test.describe('allergies and AI', () => {
  test('an AI idea with an allergen is never shown, even when the AI ignores the rule', async ({ app, page, control }) => {
    await app.injectSession(EMAIL);
    await app.start('/profile');
    await app.addTaste('allergies', 'shellfish');
    await control.ai('recipes', [
      { json: { recipes: [recipe('E2E shrimp scampi', ['prawns', 'rice']), recipe('E2E safe rice bowl', ['rice', 'chicken'])], tryNext: [] } },
    ]);
    await app.addFood('chicken, rice');
    await app.nav('tonight');
    await askButton(app).click();
    await expect(page.getByRole('link', { name: /E2E safe rice bowl/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /shrimp|prawn/i })).toHaveCount(0);
    const [call] = await control.aiCalls();
    expect(call.prompt).toMatch(/Allergies \(hard rule\):.*shellfish/);
  });

  // Other names for the same allergen (README): an AI idea using them must be dropped.
  const HIDDEN: [string, string][] = [
    ['dairy', 'ghee'],
    ['dairy', 'paneer'],
    ['wheat', 'orzo'],
    ['wheat', 'couscous'],
    ['shellfish', 'prawns'],
    ['soy', 'miso'],
    ['sesame', 'hummus'],
    ['egg', 'mayonnaise'],
    ['peanuts', 'satay sauce'],
    ['fish', 'anchovies'],
  ];
  for (const [allergy, food] of HIDDEN) {
    test(`allergic to ${allergy}: an AI idea with ${food} is hidden`, async ({ app, page, control }) => {
      await app.injectSession(EMAIL);
      await app.start('/profile');
      await app.addTaste('allergies', allergy);
      await control.ai('recipes', [{ json: { recipes: [recipe(`E2E bad ${food} dish`, ['rice', food]), recipe('E2E plain rice', ['rice'])], tryNext: [] } }]);
      // The food is in the kitchen too (someone else eats it), so only the allergy can hide the idea.
      await app.addFood(`rice, ${food}`);
      await app.nav('tonight');
      await askButton(app).click();
      await expect(page.getByRole('link', { name: /E2E plain rice/ })).toBeVisible();
      await expect(page.getByRole('link', { name: /E2E bad/ })).toHaveCount(0);
    });
  }

  // Foods that only sound like an allergen (README): they stay.
  const SHOWN: [string, string][] = [
    ['dairy', 'butternut squash'],
    ['dairy', 'coconut milk'],
    ['egg', 'eggplant'],
    ['wheat', 'buckwheat'],
    ['nuts', 'nutmeg'],
  ];
  for (const [allergy, food] of SHOWN) {
    test(`allergic to ${allergy}: an AI idea with ${food} still shows`, async ({ app, page, control }) => {
      await app.injectSession(EMAIL);
      await app.start('/profile');
      await app.addTaste('allergies', allergy);
      await control.ai('recipes', [{ json: { recipes: [recipe(`E2E ${food} dish`, ['rice', food])], tryNext: [] } }]);
      await app.addFood(`rice, ${food}`);
      await app.nav('tonight');
      await askButton(app).click();
      await expect(page.getByRole('link', { name: new RegExp(`E2E ${food} dish`) })).toBeVisible();
    });
  }

  test('when every idea the AI sends has an allergen, Tonight says so instead of doing nothing', async ({ app, page, control }) => {
    // Was E2E-042: the ideas are dropped silently (generateRecipes' `blocked` count is never shown).
    await app.injectSession(EMAIL);
    await app.start('/profile');
    await app.addTaste('allergies', 'peanuts');
    await control.ai('recipes', [{ json: { recipes: [recipe('E2E peanut noodles', ['noodles', 'peanut butter'])], tryNext: [] } }]);
    await app.addFood('noodles, peanut butter');
    await app.nav('tonight');
    const notes = page.getByText(/allerg|alérg/i);
    const before = await notes.count();
    await askButton(app).click();
    await expect.poll(async () => (await control.aiCalls()).length).toBe(1);
    await expect(askButton(app)).toBeEnabled();
    await expect(page.getByRole('link', { name: /peanut noodles/ })).toHaveCount(0);
    await expect.poll(() => notes.count(), { message: 'a note that ideas were left out' }).toBeGreaterThan(before);
  });
});
