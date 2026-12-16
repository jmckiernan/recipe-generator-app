// Taste & settings that change what other screens show: language, appearance, units, your
// goal, protein first, budget mode, and servings on a recipe. Each is checked where it takes
// effect, and after a reload (they're kept on this device).

import type { Locator, Page } from '@playwright/test';
import { translate, type TKey, type TParams } from '../../src/i18n/core';
import { recipeHasFood } from '../../src/domain/taste';
import { expect, test } from '../support/fixtures';
import type { App } from '../support/app';
import { KNOWN_RECIPES, titlesShown } from '../support/recipes';

const es = (key: TKey, params?: TParams) => translate('es', key, params);

/** The chip `label` in the Taste & settings card that has the text `card`. */
function settingChip(app: App, card: string, label: string): Locator {
  const { page } = app;
  const box = page
    .locator('div')
    .filter({ has: page.getByText(card, { exact: true }) })
    .filter({ has: page.getByRole('button', { name: label, exact: true }) })
    .last();
  return box.getByRole('button', { name: label, exact: true });
}

/**
 * Press the chip `label` in the Taste & settings card that has the text `card`, and wait until
 * it's saved: the chip turns "on" (aria-pressed) only after the save, or, when the change
 * rewrites the card (the language), `done` shows.
 */
async function setting(app: App, card: string, label: string, done?: Locator) {
  await app.nav('taste');
  const chip = settingChip(app, card, label);
  await chip.scrollIntoViewIfNeeded();
  const was = await chip.getAttribute('aria-pressed');
  await chip.click();
  if (done) await expect(done, `${label} is saved`).toBeVisible();
  else await expect(chip, `${label} is saved`).toHaveAttribute('aria-pressed', was === 'true' ? 'false' : 'true');
}

/** How light the screen's background is in the middle of the page: 0 black … 1 white. */
async function lightness(page: Page): Promise<number> {
  return page.evaluate(() => {
    let el = document.elementFromPoint(20, window.innerHeight / 2) as HTMLElement | null;
    while (el) {
      const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(getComputedStyle(el).backgroundColor);
      if (m && (m[4] === undefined || Number(m[4]) > 0.5)) return (0.2126 * +m[1] + 0.7152 * +m[2] + 0.0722 * +m[3]) / 255;
      el = el.parentElement;
    }
    return 1;
  });
}

/** "Lighter ≈320" → 320, from a recipe's version chips. */
async function kcalOf(page: Page, version: string): Promise<number> {
  const label = await page.getByRole('button', { name: new RegExp(`^${version} ≈\\d+$`) }).innerText();
  return Number(/≈(\d+)/.exec(label)![1]);
}

/** The "Per serving ≈ 560 kcal · 43 g protein …" line, as numbers. */
async function perServing(page: Page): Promise<{ kcal: number; protein: number }> {
  const line = await page.getByText(/^Per serving ≈ \d+ kcal · \d+ g protein/).innerText();
  const m = /≈ (\d+) kcal · (\d+) g protein/.exec(line)!;
  return { kcal: Number(m[1]), protein: Number(m[2]) };
}

test.describe('settings', () => {
  test('Spanish switches at once and after a reload; Automatic goes back to the browser\'s language @desktop', async ({ app, page, t }) => {
    await app.start();
    await setting(app, t('lang.setting'), t('lang.spanish'), page.getByText(es('account.profile.unitsTitle')));
    await app.reload();
    await expect(page.getByText(es('account.profile.unitsTitle'))).toBeVisible();
    await app.open('/plan');
    await expect(page.getByText(es('plan.week.startHeading'))).toBeVisible();
    await setting(app, es('lang.setting'), es('lang.automatic'), page.getByText(t('account.profile.unitsTitle')));
  });

  test('Spanish chosen in an English browser, and English in a Spanish one @es', async ({ app, page, lang }) => {
    const other = lang === 'es' ? 'en' : 'es';
    const tr = (key: TKey) => translate(lang, key);
    const to = (key: TKey) => translate(other, key);
    await app.start();
    await setting(app, tr('lang.setting'), tr(other === 'es' ? 'lang.spanish' : 'lang.english'), page.getByText(to('account.profile.unitsTitle')));
    await app.reload();
    await expect(page.getByText(to('account.profile.unitsTitle'))).toBeVisible();
  });

  test('Dark appearance: dark at once and after a reload; System follows the browser', async ({ app, page, t }) => {
    await app.start();
    await page.emulateMedia({ colorScheme: 'light' });
    await app.nav('taste');
    expect(await lightness(page)).toBeGreaterThan(0.8);
    await setting(app, t('account.appearance.title'), t('account.appearance.dark'));
    await expect.poll(() => lightness(page)).toBeLessThan(0.3);
    await app.reload();
    await expect.poll(() => lightness(page)).toBeLessThan(0.3);
    // Taste shows the saved choice before System is pressed: read too early (under load),
    // System still looks pressed (the default), and pressing it would change nothing.
    await app.nav('taste');
    await expect(settingChip(app, t('account.appearance.title'), t('account.appearance.dark'))).toHaveAttribute('aria-pressed', 'true');
    await setting(app, t('account.appearance.title'), t('account.appearance.system'));
    await expect.poll(() => lightness(page)).toBeGreaterThan(0.8);
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect.poll(() => lightness(page)).toBeLessThan(0.3);
  });

  test('Metric converts a recipe\'s amounts and oven temperature; US converts back', async ({ app, page, t }) => {
    await app.start('/recipe/roasted-broccoli-parm');
    await expect(page.getByText('¼ cup grated parmesan')).toBeVisible();
    await expect(page.getByText(/roast at 425°F/)).toBeVisible();
    await setting(app, t('account.profile.unitsTitle'), t('account.profile.unitsMetric'));
    await app.open('/recipe/roasted-broccoli-parm');
    await expect(page.getByText('25 g grated parmesan')).toBeVisible();
    await expect(page.getByText(/roast at 220°C/)).toBeVisible();
    await setting(app, t('account.profile.unitsTitle'), t('account.profile.unitsUs'));
    await app.open('/recipe/roasted-broccoli-parm');
    await expect(page.getByText('¼ cup grated parmesan')).toBeVisible();
  });

  test('your goal picks the version a recipe opens with', async ({ app, page, t }) => {
    await app.start('/recipe/chicken-stir-fry');
    const [lighter, classic, hearty] = [await kcalOf(page, 'Lighter'), await kcalOf(page, 'Classic'), await kcalOf(page, 'Hearty')];
    expect(lighter).toBeLessThan(classic);
    expect(hearty).toBeGreaterThan(classic);
    expect((await perServing(page)).kcal).toBe(classic);
    for (const [goal, kcal] of [
      [t('account.profile.goalCut'), lighter],
      [t('account.profile.goalBulk'), hearty],
      [t('account.profile.goalMaintain'), classic],
    ] as const) {
      await setting(app, t('account.profile.goalTitle'), goal);
      await app.open('/recipe/chicken-stir-fry');
      await expect.poll(async () => (await perServing(page)).kcal, goal).toBe(kcal);
    }
  });

  test('protein first opens a recipe that isn\'t high-protein yet at its high-protein version', async ({ app, page, t }) => {
    await app.start('/recipe/caramelized-onion-pasta');
    const chip = page.getByRole('button', { name: /^High protein · \d+ g$/ });
    const grams = Number(/(\d+) g$/.exec(await chip.innerText())![1]);
    expect((await perServing(page)).protein).toBeLessThan(grams);
    await app.nav('taste');
    const box = page
      .locator('div')
      .filter({ has: page.getByText(t('account.profile.proteinFirst'), { exact: true }) })
      .filter({ has: page.getByRole('button', { name: t('common.on'), exact: true }) })
      .last();
    const on = box.getByRole('button', { name: t('common.on'), exact: true });
    const before = await on.evaluate((e) => getComputedStyle(e).backgroundColor);
    await on.click();
    await expect.poll(() => on.evaluate((e) => getComputedStyle(e).backgroundColor)).not.toBe(before);
    await app.open('/recipe/caramelized-onion-pasta');
    await expect.poll(async () => (await perServing(page)).protein).toBe(grams);
    // A dish that is high-protein already opens as it is.
    await app.open('/recipe/chicken-stir-fry');
    await expect.poll(async () => (await perServing(page)).kcal).toBe(await kcalOf(page, 'Classic'));
  });

  test('a dislike moves dishes with that food down Tonight\'s list (it ranks, it doesn\'t hide)', async ({ app, page, t }) => {
    // Tonight starts on the meal for the time of day; dinner has the most dishes to rank.
    const dinner = page.getByRole('button', { name: t('common.dinner'), exact: true });
    await app.start();
    await app.addFood('chicken, rice, broccoli, 6 eggs, pasta, cheese, 3 tomatoes, 2 onions, garlic, spinach, potatoes, black beans, tortillas, bread');
    await app.nav('tonight');
    await dinner.click();
    await expect.poll(async () => (await titlesShown(page)).length).toBeGreaterThan(3);
    const [top] = await titlesShown(page);
    const recipe = KNOWN_RECIPES.find((r) => r.title === top)!;
    const food = recipe.ingredients.find((i) => !i.optional)!.name;
    await app.addTaste('dislikes', food);
    await app.nav('tonight');
    await dinner.click();
    await expect.poll(async () => (await titlesShown(page))[0], `Tonight's first dish after disliking ${food}`).not.toBe(top);
    const [now] = await titlesShown(page);
    const first = KNOWN_RECIPES.find((r) => r.title === now)!;
    expect(recipeHasFood(first, food), `${now} has ${food}`).toBe(false);
  });

  test('budget mode: a weekly budget shows on the shopping list, and Cheap eats on My recipes', async ({ app, page, t }) => {
    await app.start();
    await setting(app, t('account.budget.title'), t('common.on'));
    await setting(app, t('account.budget.title'), '$100');
    await expect(page.getByText(t('account.budget.withBudget', { budget: '$100' }))).toBeVisible();
    await app.nav('list');
    await page.getByPlaceholder(t('food.list.addPlaceholder')).fill('chicken, rice, broccoli');
    await page.getByPlaceholder(t('food.list.addPlaceholder')).press('Enter');
    await expect(page.getByTestId('budget-bar').first()).toContainText('of $100');
    await app.open('/recipes');
    await expect(app.button(t('library.recipes.cheapEats'))).toBeVisible();
    await setting(app, t('account.budget.title'), t('common.off'));
    await app.nav('list');
    await expect(page.getByTestId('budget-bar')).toHaveCount(0);
  });

  test('the size helper suggests a portion from height, weight, age, activity and goal, and Use picks it', async ({ app, page, t }) => {
    await app.start();
    await app.nav('taste');
    await app.button(t('account.profile.sizeHelper.open')).click();
    await expect(page.getByText(t('account.profile.sizeHelper.incomplete'))).toBeVisible();
    // 6'5", 250 lb, 35, light exercise: about 3,000 calories a day.
    await page.getByLabel(t('account.profile.sizeHelper.feetLabel')).fill('6');
    await page.getByLabel(t('account.profile.sizeHelper.inchesLabel')).fill('5');
    await page.getByLabel(t('account.profile.sizeHelper.poundsLabel')).fill('250');
    await page.getByLabel(t('account.profile.sizeHelper.ageLabel')).fill('35');
    await app.button(t('account.profile.sizeHelper.male')).click();
    await app.button(t('account.profile.sizeHelper.activity.light')).click();
    const xl = t('account.household.portions.xl_adult');
    await expect(page.getByText(t('account.profile.sizeHelper.result', { calories: '3,000', size: xl }))).toBeVisible();
    await app.button(t('account.profile.sizeHelper.use', { size: xl })).click();
    await expect(app.button(xl)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText(t('account.profile.sizeHelper.chosen', { size: xl }))).toBeVisible();
    const adult = t('account.household.portions.adult');
    // Losing weight: 500 a day less, which is an adult's.
    await app.button(t('account.profile.sizeHelper.goal.lose')).click();
    await expect(page.getByText(t('account.profile.sizeHelper.result', { calories: '2,500', size: adult }))).toBeVisible();
    // An average-size man (5'10", 180 lb) keeping his weight is an adult too.
    await app.button(t('account.profile.sizeHelper.goal.maintain')).click();
    await page.getByLabel(t('account.profile.sizeHelper.feetLabel')).fill('5');
    await page.getByLabel(t('account.profile.sizeHelper.inchesLabel')).fill('10');
    await page.getByLabel(t('account.profile.sizeHelper.poundsLabel')).fill('180');
    await expect(page.getByText(t('account.profile.sizeHelper.result', { calories: '2,400', size: adult }))).toBeVisible();
    await expect(app.button(t('account.profile.sizeHelper.use', { size: adult }))).toBeVisible();
    // A typo (inches in the feet box) is questioned, not turned into a size.
    await page.getByLabel(t('account.profile.sizeHelper.feetLabel')).fill('65');
    await expect(page.getByText(t('account.profile.sizeHelper.range'))).toBeVisible();
    // The size picked stays after a reload; what was typed isn't kept.
    await app.reload();
    await app.nav('taste');
    await expect(app.button(xl)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel(t('account.profile.sizeHelper.feetLabel'))).toHaveCount(0);
  });

  test('with metric units the size helper asks for centimeters and kilograms', async ({ app, page, t }) => {
    await app.start();
    await setting(app, t('account.profile.unitsTitle'), t('account.profile.unitsMetric'));
    await app.button(t('account.profile.sizeHelper.open')).click();
    await expect(page.getByLabel(t('account.profile.sizeHelper.feetLabel'))).toHaveCount(0);
    // 196 cm, 113 kg, 35, mostly sitting, no sex given: about 2,500 calories a day, an adult's.
    await page.getByLabel(t('account.profile.sizeHelper.centimetersLabel')).fill('196');
    await page.getByLabel(t('account.profile.sizeHelper.kilogramsLabel')).fill('113');
    await page.getByLabel(t('account.profile.sizeHelper.ageLabel')).fill('35');
    await app.button(t('account.profile.sizeHelper.activity.sitting')).click();
    const adult = t('account.household.portions.adult');
    await expect(page.getByText(t('account.profile.sizeHelper.result', { calories: '2,500', size: adult }))).toBeVisible();
  });

  test('servings on a recipe scale its amounts, stay at 1 or more, and odd ?servings= values are kept sane', async ({ app, page, t }) => {
    await app.start('/recipe/roasted-broccoli-parm');
    await expect(page.getByText('2 servings', { exact: true })).toBeVisible();
    const more = page.getByRole('button', { name: t('plan.batch.more'), exact: true });
    const fewer = page.getByRole('button', { name: t('plan.batch.fewer'), exact: true });
    await more.click();
    await more.click();
    await expect(page.getByText('4 servings', { exact: true })).toBeVisible();
    await expect(page.getByText('½ cup grated parmesan')).toBeVisible();
    for (let i = 0; i < 3; i++) await fewer.click();
    await expect(page.getByText('1 serving', { exact: true })).toBeVisible();
    // At 1 the button is off, and pressing it anyway changes nothing.
    await expect(fewer).toBeDisabled();
    await fewer.click({ force: true });
    await expect(page.getByText('1 serving', { exact: true })).toBeVisible();
    for (const [q, want] of [
      ['servings=100', '48 servings'],
      ['servings=0', '2 servings'],
      ['servings=-3', '2 servings'],
      ['servings=abc', '2 servings'],
      ['servings=2.6', '3 servings'],
      ['batch=99', '24 servings'],
    ]) {
      await app.open(`/recipe/roasted-broccoli-parm?${q}`);
      await expect(page.getByText(want, { exact: true }), q).toBeVisible();
    }
  });

  test('the servings buttons say when they can\'t go further', async ({ app, page, t }) => {
    await app.start('/recipe/roasted-broccoli-parm?servings=1');
    await expect(page.getByText('1 serving', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: t('plan.batch.fewer'), exact: true })).toBeDisabled({ timeout: 2_000 });
    await app.open('/recipe/roasted-broccoli-parm?servings=48');
    await expect(page.getByText('48 servings', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: t('plan.batch.more'), exact: true })).toBeDisabled({ timeout: 2_000 });
  });
});
