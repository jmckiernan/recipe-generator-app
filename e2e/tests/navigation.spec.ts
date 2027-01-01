import type { TKey } from '../../src/i18n/core';
import { named } from '../support/app';
import { expect, test } from '../support/fixtures';

// Every route, opened by URL in a fresh tab after first-run setup was skipped:
// [path, the phone header's title, the title wide screens show in the page if different].
// A title starting with "=" is literal (Admin is English only).
const ROUTES: [string, TKey | string, (TKey | string)?][] = [
  ['/plan', 'nav.tabs.plan', 'nav.sidebar.weekPlan'],
  ['/fridge', 'nav.tabs.myFood', 'nav.sidebar.myFood'],
  ['/list', 'nav.tabs.list', 'nav.sidebar.shoppingList'],
  ['/profile', 'nav.tabs.taste', 'nav.sidebar.tasteSettings'],
  ['/recipe/grilled-cheese', 'plan.recipe.titleQuick', '=Grilled cheese'],
  ['/meal-prep', 'nav.stack.mealPrep'],
  ['/scan', 'nav.stack.scan', 'food.scan.title'],
  ['/import', 'nav.stack.webRecipes'],
  ['/videos', 'nav.stack.recipeVideos'],
  ['/household', 'nav.stack.household'],
  ['/recipes', 'nav.stack.myRecipes'],
  ['/new-recipe', 'library.newRecipe.addShort', 'library.newRecipe.addTitle'],
  ['/import-list', 'nav.stack.importList'],
  ['/cook-with', 'nav.stack.cookWith'],
  ['/report', 'nav.stack.foodReport'],
  ['/spending', 'nav.stack.spending'],
  ['/admin', '=Admin'],
  ['/admin/users', '=People'],
  ['/admin/user/00000000-0000-4000-8000-000000000000', '=Account'],
  ['/admin/revenue', '=Revenue'],
  ['/admin/billing', '=Billing'],
  ['/admin/plans', '=Plans & limits'],
  ['/admin/features', '=Features'],
  ['/admin/invites', '=Invites'],
  ['/admin/ai', '=AI'],
  ['/admin/content', '=Content'],
  ['/admin/activity', '=Activity log'],
  ['/admin/guide', '=Feature guide'],
  ['/store-meals', 'nav.stack.storeMeals'],
  ['/simple-meals', 'nav.stack.simpleMeals'],
  ['/drinks', 'nav.stack.drinks'],
  ['/collections', 'nav.stack.collections'],
  ['/my-plan', 'nav.stack.yourPlan'],
  ['/setup', 'nav.stack.getStarted'],
  ['/i/ABC234', 'nav.stack.invite', 'account.invitePage.title'],
];

test.describe('routes by URL', () => {
  for (const [path, title, wideTitle] of ROUTES) {
    test(`${path} opens its screen @desktop @es`, async ({ app, page, t, wide }) => {
      await app.start(path);
      const shown = wide && wideTitle ? wideTitle : title;
      const name = shown.startsWith('=') ? shown.slice(1) : t(shown as TKey);
      await expect(app.title(name)).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`));
    });
  }

  test('/cook/<id> opens cook mode, and Exit leaves it', async ({ app, page, t }) => {
    await app.start();
    await page.goto('/cook/grilled-cheese');
    await expect(page.getByText('Grilled cheese', { exact: true })).toBeVisible();
    await app.button(t('plan.cook.leave')).click();
    await expect(page).not.toHaveURL(/\/cook\//);
  });

  test('/cook/<bad id> says the recipe is not found and Back works', async ({ app, page, t }) => {
    await app.start();
    await page.goto('/cook/no-such-recipe');
    await expect(page.getByText(t('plan.cook.notFound'))).toBeVisible();
    await page.getByText(t('common.back'), { exact: true }).click();
    await expect(page).not.toHaveURL(/\/cook\//);
  });

  for (const id of ['no-such-recipe', '%F0%9F%8D%95%20%3Cb%3Ehi%3C%2Fb%3E', 'x'.repeat(300), 'ai-%22quoted%22', '..%2F..%2Fadmin', '%D9%85%D8%B1%D8%AD%D8%A8%D8%A7']) {
    test(`/recipe/${id.slice(0, 30)} waits, then says not found with a way to Tonight`, async ({ app, page, t }) => {
      // Was E2E-023: leaving a screen whose URL holds an emoji (any character outside the BMP)
      // crashes into "Something went wrong: URI malformed" (expo-router's getPathFromState).
      await app.start();
      await page.goto(`/recipe/${id}`);
      await expect(page.getByText(t('plan.notFound.loading'))).toBeVisible();
      await expect(page.getByText(t('plan.notFound.notFound'))).toBeVisible({ timeout: 15_000 });
      await page.getByRole('link', { name: t('plan.notFound.goTonight') }).click();
      await expect(app.title(t('nav.tabs.tonight'))).toBeVisible();
    });
  }

  test('an unknown route shows a not-found screen in the app, with a way to Tonight @es', async ({ app, page, t }) => {
    // Was E2E-006: Expo Router's developer "Unmatched Route" page ships to users (English only, with a /_sitemap link).
    await app.start();
    await page.goto('/no-such-page');
    await expect(page.getByRole('heading', { name: 'Unmatched Route' })).toBeHidden();
    await expect(page.getByRole('link', { name: 'Sitemap' })).toBeHidden();
    await expect(page.getByText(t('plan.notFound.goTonight'))).toBeVisible();
  });
});

test.describe('getting around', () => {
  test('each tab opens its screen and keeps its place', async ({ app, page, t }) => {
    await app.start();
    for (const [area, key] of [
      ['plan', 'nav.tabs.plan'],
      ['food', 'nav.tabs.myFood'],
      ['list', 'nav.tabs.list'],
      ['taste', 'nav.tabs.taste'],
      ['tonight', 'nav.tabs.tonight'],
    ] as const) {
      await app.nav(area);
      await expect(app.title(t(key))).toBeVisible();
    }
    await expect(page).toHaveURL(/\/$/);
  });

  test('sidebar entries open their screens on wide screens @desktop', async ({ app, page, t, wide }) => {
    test.skip(!wide, 'sidebar is the wide layout');
    await app.start();
    const entries: [TKey, TKey, RegExp][] = [
      ['nav.sidebar.weekPlan', 'nav.sidebar.weekPlan', /\/plan$/],
      ['nav.sidebar.myFood', 'nav.sidebar.myFood', /\/fridge$/],
      ['nav.sidebar.shoppingList', 'nav.sidebar.shoppingList', /\/list$/],
      ['nav.sidebar.myRecipes', 'nav.stack.myRecipes', /\/recipes$/],
      ['nav.sidebar.collections', 'nav.stack.collections', /\/collections$/],
      ['nav.sidebar.simpleMeals', 'nav.stack.simpleMeals', /\/simple-meals$/],
      ['nav.sidebar.importList', 'nav.stack.importList', /\/import-list$/],
      ['nav.sidebar.foodReport', 'nav.stack.foodReport', /\/report$/],
      ['nav.sidebar.spending', 'nav.stack.spending', /\/spending$/],
      ['nav.sidebar.webRecipes', 'nav.stack.webRecipes', /\/import$/],
      ['nav.sidebar.recipeVideos', 'nav.stack.recipeVideos', /\/videos$/],
      ['nav.sidebar.mealPrep', 'nav.stack.mealPrep', /\/meal-prep$/],
      ['nav.sidebar.storeMeals', 'nav.stack.storeMeals', /\/store-meals$/],
      ['nav.sidebar.scanGroceries', 'food.scan.title', /\/scan$/],
      ['nav.sidebar.household', 'nav.stack.household', /\/household$/],
      ['nav.sidebar.tasteSettings', 'nav.sidebar.tasteSettings', /\/profile$/],
      ['nav.sidebar.tonight', 'nav.tabs.tonight', /\/$/],
    ];
    for (const [entry, title, url] of entries) {
      await page.getByRole('link', { name: named(t(entry)) }).click();
      await expect(page).toHaveURL(url);
      await expect(app.title(t(title))).toBeVisible();
    }
  });

  test('the sidebar\'s Spending item is marked current there, and left out once Spending is switched off @desktop @es', async ({ app, page, t, wide, control }) => {
    test.skip(!wide, 'sidebar is the wide layout');
    await app.start();
    const spending = page.getByRole('link', { name: named(t('nav.sidebar.spending')) });
    await spending.click();
    await expect(page).toHaveURL(/\/spending$/);
    await expect(spending).toHaveAttribute('aria-current', /^(true|page)$/);
    await expect(page.getByRole('link', { name: named(t('nav.sidebar.foodReport')) })).not.toHaveAttribute('aria-current', /.*/);
    // Admin → Features switches it off: the item goes (settings reach an open app live).
    await control.setting('feature_switches', { spending: 'off' });
    await expect(spending).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByRole('link', { name: named(t('nav.sidebar.foodReport')) })).toBeVisible();
  });

  test('stack screens opened from Taste go back to Taste', async ({ app, page, t }) => {
    await app.start();
    for (const [link, title] of [
      ['nav.stack.household', 'nav.stack.household'],
      ['nav.stack.yourPlan', 'nav.stack.yourPlan'],
      ['nav.stack.myRecipes', 'nav.stack.myRecipes'],
      ['nav.stack.collections', 'nav.stack.collections'],
    ] as [TKey, TKey][]) {
      await app.nav('taste');
      await page.getByRole('link', { name: new RegExp(`^${t(link)} ›`) }).click();
      await expect(app.title(t(title))).toBeVisible();
      await page.goBack();
      await expect(app.title(t('nav.tabs.taste'))).toBeVisible();
    }
  });

  test('the header back button names the screen it goes back to', async ({ app, page, t }) => {
    // Was E2E-022: the (tabs) group has no title, so the back button is announced as "(tabs), back".
    await app.start();
    await app.nav('taste');
    await page.getByRole('link', { name: /^Household ›/ }).click();
    await expect(app.heading(t('nav.stack.household'))).toBeVisible();
    // The header's back button ("Go back", or "<screen>, back"), once it's there.
    const back = page.getByRole('link', { name: /back$/i }).filter({ visible: true }).first();
    await expect(back).toBeVisible();
    await expect(back).not.toHaveAccessibleName(/\(tabs\)/);
  });

  test('a stack screen opened from a link in a new tab has a way back to the app', async ({ app, t, context }) => {
    // Was E2E-005: no back button and no tab bar on a screen opened by URL (phone layout), e.g.
    // Stripe's return to /my-plan, a shared /recipe/<id> link, an /i/<code> invite.
    await app.start();
    // The first tab stays open: the new one uses the data through it (src/db/tabs.ts).
    const fresh = await context.newPage();
    await fresh.goto('/my-plan');
    await expect(fresh.getByRole('heading', { name: t('nav.stack.yourPlan') })).toBeVisible();
    const way = fresh.getByRole('link', { name: /back/i }).or(fresh.getByRole('tab', { name: /Tonight/ }));
    await expect(way.first()).toBeVisible();
  });

  test('wide screens give each screen a heading and a tab title @desktop', async ({ app, page, t, wide }) => {
    // Was E2E-021: on wide screens the screen's title is plain text and every tab says "Already Dinner".
    test.skip(!wide, 'the sidebar layout');
    await app.start();
    for (const [path, key] of [
      ['/plan', 'nav.sidebar.weekPlan'],
      ['/fridge', 'nav.sidebar.myFood'],
      ['/list', 'nav.sidebar.shoppingList'],
    ] as [string, TKey][]) {
      await app.open(path);
      // The screen has drawn (app.open waits for it), so these needn't wait long.
      await expect.soft(page.getByRole('heading', { name: t(key), level: 1 })).toBeVisible({ timeout: 2_000 });
      await expect.soft(page).toHaveTitle(new RegExp(t(key)), { timeout: 2_000 });
    }
  });

  test('tab buttons are named once, without emoji', async ({ app, page, t, wide }) => {
    // Was E2E-024: the tab's emoji icon is read out with its label ("🍳 🍳 Tonight").
    test.skip(wide, 'the tab bar is the phone layout');
    await app.start();
    for (const key of ['nav.tabs.tonight', 'nav.tabs.plan', 'nav.tabs.myFood', 'nav.tabs.list', 'nav.tabs.taste'] as TKey[]) {
      await expect.soft(page.getByRole('tab', { name: t(key), exact: true })).toBeVisible({ timeout: 2_000 });
    }
  });

  test('chips, tabs, the sidebar and checkboxes say which one is chosen @desktop', async ({ app, page, t, wide }) => {
    // Was E2E-051: react-native-web drops accessibilityState, so on the web no chip, sidebar
    // link, checkbox or expander said whether it was chosen, checked or open.
    await app.start();
    const link = (key: TKey) => page.getByRole('link', { name: named(t(key)) });
    const current = wide ? link('nav.sidebar.tonight') : page.getByRole('tab', { name: new RegExp(`${t('nav.tabs.tonight')}$`) });
    await expect.soft(current).toHaveAttribute(wide ? 'aria-current' : 'aria-selected', /^(true|page)$/, { timeout: 2_000 });
    if (wide) await expect.soft(link('nav.sidebar.weekPlan')).not.toHaveAttribute('aria-current', /.*/);

    // A chip is a toggle button: pressed when it's the one chosen.
    await app.nav('taste');
    const metric = app.button(t('account.profile.unitsMetric'));
    const us = app.button(t('account.profile.unitsUs'));
    await metric.scrollIntoViewIfNeeded();
    await metric.click();
    await expect.soft(metric).toHaveAttribute('aria-pressed', 'true', { timeout: 2_000 });
    await expect.soft(us).toHaveAttribute('aria-pressed', 'false');

    // Picking food on My Food: each row is a checkbox that says whether it's picked.
    await app.addFood('milk, rice');
    await page.getByRole('button', { name: t('food.fridge.select'), exact: true }).click();
    const milk = page.getByRole('checkbox', { name: /^milk · / });
    await expect.soft(milk).not.toBeChecked();
    await milk.click();
    await expect.soft(milk).toBeChecked();
  });

  test('the layout switches between tab bar and sidebar when the window is resized', async ({ app, page, t }) => {
    await app.start();
    await expect(page.getByRole('tab', { name: /Tonight$/ })).toBeVisible();
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByRole('link', { name: /Already Dinner$/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Tonight$/ })).toBeHidden();
    await page.getByRole('link', { name: named(t('nav.sidebar.myFood')) }).click();
    await expect(page).toHaveURL(/\/fridge$/);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByRole('tab', { name: /My Food$/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: t('nav.tabs.myFood'), level: 1 })).toBeVisible();
  });
});
