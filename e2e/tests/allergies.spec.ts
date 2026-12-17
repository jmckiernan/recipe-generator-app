// Allergies are a hard filter (README): nothing with an allergen may show anywhere food is
// picked for you. Each test sets an allergy the way a person does, stocks the kitchen with
// everything (allergens included: other people eat them), then visits every place that
// shows recipes and checks that no recipe title the allergy forbids is on the screen.

import type { Page } from '@playwright/test';
import { escape, type App } from '../support/app';
import { MEAL_ASKED } from '../support/control';
import { bug, expect, test } from '../support/fixtures';
import { STORES } from '../../src/data/storeMeals';
import { forbiddenShown, forbiddenTitles, titlesShown } from '../support/recipes';

const KITCHEN =
  'milk, cheese, butter, 6 eggs, bread, pasta, chicken, rice, 2 onions, garlic, spinach, 3 tomatoes, black beans, tortillas, peanut butter, shrimp, salmon, tofu, yogurt, potatoes, carrots, lemon, ground beef, bacon, lettuce, orzo, ghee, hummus, miso';

/**
 * Wait until the screen shows recipe titles, then check none of them is one these allergies
 * forbid. Screens opened by their address show everything for a moment before your saved
 * allergies load (E2E-052, tested on its own below), so this waits for the screen to settle.
 */
async function check(page: Page, allergies: string[], where: string, expectSome = true) {
  if (expectSome) {
    await expect.poll(async () => (await titlesShown(page)).length, { message: `${where} shows recipes`, timeout: 15_000 }).toBeGreaterThan(0);
  }
  await expect.soft.poll(() => forbiddenShown(page, allergies), { message: `${where} with a ${allergies.join(' + ')} allergy`, timeout: 5_000 }).toEqual([]);
}

async function sweep(app: App, allergies: string[], search: string) {
  const { page, t } = app;
  await app.nav('tonight');
  await check(page, allergies, 'Tonight');

  // Tonight's search shows the top matches under the box; Enter opens them all in Collections.
  const box = page.getByPlaceholder(t('library.search.placeholderShort'));
  await box.fill(search);
  const seeAll = page.getByRole('link', { name: /Collections ›$/ });
  await expect(seeAll.or(page.getByText(t('library.search.emptyTitle', { what: `“${search}”` }))).first()).toBeVisible();
  await check(page, allergies, `Tonight's search for "${search}"`, false);
  await box.press('Enter');
  await expect(page).toHaveURL(/\/collections/);
  await check(page, allergies, `Collections' search for "${search}"`, false);

  for (const path of ['/simple-meals', '/collections', '/meal-prep']) {
    await app.open(path);
    await check(page, allergies, path);
  }

  // Store meals: every store's list.
  await app.open('/store-meals');
  for (const store of STORES) {
    await page.getByRole('button', { name: new RegExp(`^${escape(store.name)}( ✓)?$`) }).click();
    await check(page, allergies, `Store meals at ${store.name}`, false);
  }

  // Cook with: pick foods on My Food, allergens included, and see what they make for dinner.
  await app.nav('food');
  await page.getByRole('button', { name: t('food.fridge.select'), exact: true }).click();
  for (const food of ['cheese', 'peanut butter', 'shrimp', 'egg', 'pasta', 'bread', 'chicken', 'rice']) {
    await page.getByRole('checkbox', { name: new RegExp(`^${food} · `) }).click();
  }
  await app.button(t('food.fridge.cookWithThese')).click();
  await expect(page).toHaveURL(/\/cook-with\?ids=/);
  await page.getByRole('button', { name: t('common.dinner'), exact: true }).click();
  await check(page, allergies, 'Cook with (dinner)');

  await app.nav('plan');
  await page.getByRole('button', { name: t('plan.week.planMyWeek') }).click();
  await expect(page.getByRole('button', { name: t('plan.week.replan') }).first()).toBeVisible({ timeout: 20_000 });
  await check(page, allergies, 'the week plan');
}

test.describe('allergies hide food everywhere', () => {
  const CASES: [string, string][] = [
    ['dairy', 'cheese'],
    ['peanuts', 'peanut'],
    ['shellfish', 'shrimp'],
    ['eggs', 'egg'],
    ['gluten', 'pasta'],
  ];
  for (const [allergy, search] of CASES) {
    test(`${allergy}: Tonight, search, simple meals, store meals, collections, meal prep, cook with and the week plan`, async ({ app, page }) => {
      test.slow();
      await app.start();
      await app.addTaste('allergies', allergy);
      // An empty kitchen: Tonight suggests what's in season.
      await app.nav('tonight');
      await check(page, [allergy], 'Tonight with an empty kitchen');
      await app.addFood(KITCHEN);
      await sweep(app, [allergy], search);
    });
  }

  test('several allergies at once, chosen in first-run setup', async ({ app, page, t }) => {
    test.slow();
    await page.goto('/');
    await expect(page).toHaveURL(/\/setup$/, { timeout: 30_000 });
    await app.button(t('account.setup.saveContinue')).click();
    for (const chip of ['dairy', 'shellfish', 'peanuts']) await page.getByRole('button', { name: new RegExp(`^${chip}$`, 'i') }).click();
    await app.button(t('account.setup.saveContinue')).click();
    await app.button(t('account.setup.skipForNow')).click();
    await app.button(t('account.setup.showMe')).click();
    await expect(page).toHaveURL(/\/$/);
    await app.ready();
    await check(page, ['dairy', 'shellfish', 'peanuts'], 'Tonight right after setup');
    await page.waitForLoadState('networkidle');
    await app.addFood(KITCHEN);
    await sweep(app, ['dairy', 'shellfish', 'peanuts'], 'shrimp');
  });

  test('a screen opened by its address never shows an allergen, even for a moment', async ({ app, page }) => {
    // Was E2E-052: Store meals, Simple meals and Collections draw the whole library with the
    // default (allergy-free) settings until the saved ones load a few frames later.
    test.slow();
    await app.start();
    await app.addTaste('allergies', 'dairy');
    await app.addFood(KITCHEN);
    await page.waitForLoadState('networkidle');
    // From the first byte of every page load, note each forbidden title that is drawn visibly.
    await page.addInitScript((bad: string[]) => {
      const forbidden = new Set(bad);
      const seen: string[] = [];
      (window as unknown as { __allergenSeen: string[] }).__allergenSeen = seen;
      const scan = () => {
        if (!document.body) return;
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          const text = n.textContent?.trim() ?? '';
          if (forbidden.has(text) && !seen.includes(text) && n.parentElement?.checkVisibility()) seen.push(text);
        }
      };
      new MutationObserver(scan).observe(document, { childList: true, subtree: true, characterData: true });
    }, [...forbiddenTitles(['dairy'])]);
    for (const path of ['/', '/simple-meals', '/store-meals', '/collections', '/collections?q=cheese', '/meal-prep', '/recipes']) {
      await page.goto(path);
      await app.ready();
      await page.waitForLoadState('networkidle');
      const seen = await page.evaluate(() => (window as unknown as { __allergenSeen: string[] }).__allergenSeen);
      expect.soft(seen.slice(0, 5), `${path} drew recipes with dairy while loading`).toEqual([]);
    }
  });

  test('saved recipes with an allergen say so wherever they show', async ({ app, page, t }) => {
    // Was E2E-053: only Want to cook flags it; Liked, Favorites and the recipe page don't.
    await app.start('/recipe/grilled-cheese');
    await app.button(t('plan.recipe.bookmark')).click();
    await app.button(t('plan.recipe.like')).click();
    await page.getByLabel(t('plan.recipe.stars', { count: 5 })).click();
    await expect(app.button(t('plan.recipe.liked'))).toBeVisible();
    await app.addTaste('allergies', 'dairy');
    await app.open('/recipes');
    const flag = page.getByText(t('library.recipes.unsafe'), { exact: false });
    // Want to cook, Liked and Favorites each list it.
    await expect(page.getByText('Grilled cheese', { exact: true })).toHaveCount(3);
    await expect(flag).toHaveCount(3, { timeout: 3_000 });
    await app.open('/recipe/grilled-cheese');
    await expect(page.getByText('Grilled cheese', { exact: true }).first()).toBeVisible();
    await expect(flag.or(page.getByText(/allerg/i)).first()).toBeVisible({ timeout: 3_000 });
  });

  test('a person you cook for brings their allergy along (Cooking for: Everyone)', async ({ app, page, t }) => {
    test.slow();
    await app.injectSession('parent@e2e.test');
    await app.start();
    await app.createHousehold('Home');
    await app.button(t('account.people.addPerson')).click();
    await page.getByPlaceholder(t('account.people.namePlaceholder')).fill('Mia');
    await page.getByPlaceholder(t('account.people.allergiesPlaceholder')).fill('peanuts, sesame');
    await app.button(t('common.add')).click();
    await expect(page.getByText(t('account.people.allergiesList', { list: 'peanuts, sesame' }), { exact: false })).toBeVisible();
    await app.addFood(KITCHEN);
    await app.nav('tonight');
    await check(page, ['peanuts', 'sesame'], 'Tonight, cooking for everyone');
    await app.nav('plan');
    await page.getByRole('button', { name: t('plan.week.planMyWeek') }).click();
    await expect(page.getByRole('button', { name: t('plan.week.replan') }).first()).toBeVisible({ timeout: 20_000 });
    await check(page, ['peanuts', 'sesame'], 'the week plan, cooking for everyone');
  });

  test('removing a person you cook for asks first on the web too (their allergies stop being avoided)', async ({ app, page, t, watch }) => {
    // Was E2E-035: on the web the person is removed on one tap (HouseholdPeople.tsx skips the confirm).
    await app.injectSession('parent@e2e.test');
    await app.start();
    await app.createHousehold('Home');
    await app.button(t('account.people.addPerson')).click();
    await page.getByPlaceholder(t('account.people.namePlaceholder')).fill('Mia');
    await page.getByPlaceholder(t('account.people.allergiesPlaceholder')).fill('peanuts');
    await app.button(t('common.add')).click();
    await app.button(t('common.edit')).first().click();
    watch.dialogAnswer = 'dismiss';
    await app.button(t('common.remove')).click();
    await expect.poll(() => watch.dialogs.some((d) => d.startsWith('confirm:')), { message: 'a confirm was shown' }).toBe(true);
    // Kept, and still being edited.
    await expect(page.getByPlaceholder(t('account.people.namePlaceholder'))).toHaveValue('Mia');
    await app.button(t('common.cancel')).click();
    // Listed by name and portion size ("Mia · Adult").
    const mia = page.getByText(/^Mia · /);
    await expect(mia).toBeVisible();
    // Saying yes removes them.
    await app.button(t('common.edit')).first().click();
    watch.dialogAnswer = 'accept';
    await app.button(t('common.remove')).click();
    await expect(mia).toHaveCount(0);
  });
});

test.describe('typed allergies', () => {
  test('"milk" keeps grilled cheese out of Tonight and search', async ({ app, page, t }) => {
    // Was E2E-044: "milk" (how labels name the allergen) is read as the word "milk", not dairy.
    await app.start();
    await app.addFood('bread, cheese, butter, chicken, rice');
    const search = async () => {
      await app.nav('tonight');
      const box = page.getByPlaceholder(t('library.search.placeholderShort'));
      await box.fill('grilled');
      await expect(page.getByRole('link', { name: /Grilled|grilled/ }).first().or(page.getByText(t('library.search.emptyTitle', { what: '“grilled”' }))).first()).toBeVisible();
      return page.getByRole('link', { name: /^Grilled cheese\b/ });
    };
    // Without the allergy, search finds it.
    await expect(await search()).toBeVisible();
    await app.addTaste('allergies', 'milk');
    await expect(await search()).toHaveCount(0);
  });

  const recipe = (title: string, ingredients: string[]) => ({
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
  });

  const AI: [string, string, string?][] = [
    // Was E2E-043: the plural "almonds" doesn't match "almond milk".
    ['almonds', 'almond milk'],
    ['cashews', 'cashew butter'],
    // Was E2E-044: shrimp and prawns are the same animal.
    ['shrimp', 'prawns'],
  ];
  for (const [allergy, food, finding] of AI) {
    test(`"${allergy}": an AI idea with ${food} is hidden`, async ({ app, page, control, t }) => {
      if (finding) bug(finding);
      await app.injectSession('cook@example.com');
      await app.start('/profile');
      await app.addTaste('allergies', allergy);
      await control.ai('recipes', [{ json: { recipes: [recipe(`E2E bad ${food} dish`, ['rice', food]), recipe('E2E plain rice', ['rice'])], tryNext: [] } }]);
      await app.addFood(`rice, ${food}`);
      await app.nav('tonight');
      await page.getByRole('button', { name: t('tonight.results.getFreshIdeas'), exact: true }).click();
      await expect(page.getByRole('link', { name: /E2E plain rice/ })).toBeVisible();
      await expect(page.getByRole('link', { name: /E2E bad/ })).toHaveCount(0);
    });
  }
});

// The slow, exhaustive combinations (npm run e2e:full): every other allergy group and the
// Spanish group names on a phone, and the five main groups again on a wide screen, whose
// screens lay out (and so show) recipes differently.
test.describe('every allergy group, the Spanish names, and the wide layout @full', () => {
  const MORE: [string, string][] = [
    ['tree nuts', 'pesto'],
    ['nuts', 'peanut'],
    ['fish', 'salmon'],
    ['soy', 'tofu'],
    ['sesame', 'hummus'],
    ['wheat', 'pasta'],
    ['lácteos', 'cheese'],
    ['mariscos', 'shrimp'],
    ['cacahuate', 'peanut'],
    ['huevo', 'egg'],
    ['pescado', 'salmon'],
    ['soya', 'tofu'],
    ['ajonjolí', 'hummus'],
    ['trigo', 'pasta'],
    ['frutos secos', 'walnut'],
  ];
  for (const [allergy, search] of MORE) {
    test(`${allergy} on a phone`, async ({ app }) => {
      test.slow();
      expect(forbiddenTitles([allergy]).size, `"${allergy}" rules some recipes out`).toBeGreaterThan(0);
      await app.start();
      await app.addTaste('allergies', allergy);
      await app.addFood(KITCHEN);
      await sweep(app, [allergy], search);
    });
  }
  for (const [allergy, search] of [
    ['dairy', 'cheese'],
    ['peanuts', 'peanut'],
    ['shellfish', 'shrimp'],
    ['eggs', 'egg'],
    ['gluten', 'pasta'],
  ]) {
    test(`${allergy} on a wide screen`, async ({ newDevice }) => {
      test.slow();
      const wide = await newDevice({ wide: true });
      await wide.start();
      await wide.addTaste('allergies', allergy);
      await wide.addFood(KITCHEN);
      await sweep(wide, [allergy], search);
    });
  }
});
