// Simple meals (2, 3 or 4 ingredients), Drinks (off by default; zero-proof, or all drinks
// after the age question on the web) and Store meals: filters, what you can make, what to
// buy, the shopping list, and that drinks never mix with food.

import type { Page } from '@playwright/test';
import { BUILTIN_DRINKS } from '../../src/data/drinks';
import { COCKTAILS } from '../../src/data/cocktails.web';
import { expect, test } from '../support/fixtures';
import type { App } from '../support/app';
import { pageLines } from '../support/recipes';

/** "Any · 50" → 50, for a chip label that starts with `name`. */
async function chipCount(page: Page, name: string): Promise<number> {
  const label = await page.getByRole('button', { name: new RegExp(`^${name} · \\d+$`) }).innerText();
  return Number(/· (\d+)$/.exec(label)![1]);
}

/** The ingredient counts the screen shows on its cards ("3 ingredients + oil" → 3). */
async function cardCounts(page: Page, app: App): Promise<number[]> {
  const re = new RegExp(`^(\\d+) (?:${app.t('library.simpleMealsScreen.count', { count: 1 }).replace(/^1 /, '')}|${app.t('library.simpleMealsScreen.count', { count: 2 }).replace(/^2 /, '')})\\b`);
  return (await pageLines(page)).map((l) => re.exec(l)).filter((m): m is RegExpExecArray => !!m).map((m) => Number(m[1]));
}

test.describe('simple meals', () => {
  test('the chips add up, and each filter shows only its dishes @es @desktop', async ({ app, page, t }) => {
    await app.start('/simple-meals');
    const any = t('library.simpleMealsScreen.any');
    const all = t('library.simpleMealsScreen.kinds.all');
    await expect(page.getByRole('button', { name: new RegExp(`^${any} · [1-9]`) })).toBeVisible();
    const total = await chipCount(page, any);
    const byCount = [await chipCount(page, '2'), await chipCount(page, '3'), await chipCount(page, '4')];
    expect(byCount.reduce((a, b) => a + b)).toBe(total);
    const kinds = ['breakfast', 'main', 'snack', 'sweet'] as const;
    const byKind = await Promise.all(kinds.map((k) => chipCount(page, t(`library.simpleMealsScreen.kinds.${k}`))));
    expect(await chipCount(page, all)).toBe(total);
    expect(byKind.reduce((a, b) => a + b)).toBe(total);

    // 3 ingredients: the address keeps it, and every card says 3.
    await page.getByRole('button', { name: new RegExp(`^3 · `) }).click();
    await expect(page).toHaveURL(/count=3/);
    await expect.poll(async () => new Set(await cardCounts(page, app))).toEqual(new Set([3]));
    expect(await chipCount(page, all)).toBe(byCount[1]);
    // 2 includes the one-ingredient dishes.
    await page.getByRole('button', { name: new RegExp(`^2 · `) }).click();
    await expect.poll(async () => [...new Set(await cardCounts(page, app))].every((n) => n === 1 || n === 2)).toBe(true);

    // A kind with none at this count says so.
    for (const k of kinds) {
      await page.getByRole('button', { name: new RegExp(`^${t(`library.simpleMealsScreen.kinds.${k}`)} · `) }).click();
      await expect(page).toHaveURL(new RegExp(`kind=${k}`));
      if ((await chipCount(page, any)) === 0) continue;
      if ((await chipCount(page, '2')) === 0) await expect(page.getByText(t('library.simpleMealsScreen.empty'))).toBeVisible();
    }
    await page.getByRole('button', { name: new RegExp(`^${any} · `) }).click();
    await page.getByRole('button', { name: new RegExp(`^${all} · `) }).click();
    await expect(page).not.toHaveURL(/count=|kind=/);
  });

  test('the filters stay when you open a dish and come back', async ({ app, page }) => {
    await app.start('/simple-meals?count=2&kind=breakfast');
    const first = page.getByRole('link').filter({ hasText: /\d+ ingredients?/ }).first();
    await expect(first).toBeVisible();
    const title = (await first.innerText()).split('\n')[0];
    await first.click();
    await expect(page).toHaveURL(/\/recipe\//);
    await expect(page.getByText(title, { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/count=2/);
    await expect(page).toHaveURL(/kind=breakfast/);
    await expect.poll(async () => [...new Set(await cardCounts(page, app))].every((n) => n <= 2)).toBe(true);
  });

  test('odd filters in the address are ignored', async ({ app, page, t }) => {
    await app.start('/simple-meals');
    const total = await chipCount(page, t('library.simpleMealsScreen.any'));
    for (const q of ['count=9&kind=zzz', 'count=-1', 'count=2.5', 'kind=__proto__', 'count=%F0%9F%8D%95']) {
      await app.open(`/simple-meals?${q}`);
      await expect(page.getByRole('button', { name: new RegExp(`^${t('library.simpleMealsScreen.any')} · ${total}$`) })).toBeVisible();
      await expect(page.getByRole('button', { name: new RegExp(`^${t('library.simpleMealsScreen.kinds.all')} · ${total}$`) })).toBeVisible();
    }
  });

  test('with food: make now, one thing away, and the one thing worth buying goes on the list once', async ({ app, page, t }) => {
    // Tonight, mounted under this screen and hidden, shows some of the same dishes and the
    // same "finishes N meals" section: look at this screen only.
    const text = (what: string | RegExp, exact?: boolean) => app.live(page.getByText(what, { exact }));
    await app.start();
    await app.addFood('bread, tortillas, eggs');
    await app.open('/simple-meals');
    const now = t('library.simpleMealsScreen.canMakeTitle');
    await expect(text(now)).toBeVisible();
    // Fried egg on toast: egg and bread, both had.
    await expect(text('Fried egg on toast', true)).toBeVisible();
    // Cheese finishes grilled cheese and a quesadilla.
    await expect(text(t('tonight.unlocks.title'))).toBeVisible();
    const cheese = text(/^cheese: finishes \d+ meals: /);
    await expect(cheese).toContainText('Grilled cheese');
    await expect(cheese).toContainText('Cheese quesadilla');
    const unlockCard = page.locator('div').filter({ has: cheese }).filter({ has: page.getByRole('button', { name: t('tonight.unlocks.addToList'), exact: true }) }).last();
    await unlockCard.getByRole('button', { name: t('tonight.unlocks.addToList'), exact: true }).first().click();
    await expect(text(t('tonight.unlocks.added', { item: 'cheese' }))).toBeVisible();
    await unlockCard.getByRole('button', { name: t('tonight.unlocks.addToList'), exact: true }).first().click();
    await expect(text(t('tonight.unlocks.alreadyOnList', { item: 'cheese' }))).toBeVisible();
    await app.nav('list');
    await expect(text('cheese', true).first()).toBeVisible();

    // Buy it: grilled cheese is ready.
    await app.addFood('cheese');
    await app.open('/simple-meals');
    const ready = page.locator('div').filter({ has: text(now, true) }).filter({ has: text('Grilled cheese', true) }).last();
    await expect(ready).toBeVisible();
  });
});

const ZERO = BUILTIN_DRINKS.map((d) => d.title);
const COCKTAIL_TITLES = COCKTAILS.map((d) => d.title);

/**
 * Choose a Drinks setting on Taste & settings. Unless `changes` is false, wait until it took:
 * Tonight then shows its Drinks shortcut.
 */
async function drinksSetting(app: App, label: string, changes = true) {
  await app.nav('taste');
  const chip = app.page.getByRole('button', { name: label, exact: true });
  await chip.scrollIntoViewIfNeeded();
  await chip.click();
  if (!changes) return;
  await app.nav('tonight');
  const { t } = app;
  await expect(app.page.getByText(t('drinks.shortcutBody')).or(app.page.getByText(t('drinks.shortcutBodyAll'))).first()).toBeVisible();
}

async function shown(page: Page, titles: string[]) {
  const set = new Set(titles);
  return (await pageLines(page)).filter((l) => set.has(l));
}

test.describe('drinks', () => {
  test('off until you turn them on: Drinks, a drink and Tonight say so @es @desktop', async ({ app, page, t }) => {
    await app.start('/drinks');
    await expect(page.getByText(t('drinks.offTitle'))).toBeVisible();
    await app.open('/recipe/zp-lime-mint-fizz');
    await expect(page.getByText(t('drinks.hidden.offBody'))).toBeVisible();
    await expect(page.getByText('Lime & mint fizz')).toHaveCount(0);
    await app.button(t('drinks.hidden.openSettings')).click();
    await expect(page).toHaveURL(/\/profile/);
    await app.nav('tonight');
    await expect(page.getByText(t('drinks.shortcutBody'))).toHaveCount(0);
    await expect(page.getByText(t('drinks.shortcutBodyAll'))).toHaveCount(0);
  });

  test('zero-proof only: what you can make, one thing away, and no cocktails anywhere', async ({ app, page, t }) => {
    await app.start();
    await drinksSetting(app, t('drinks.setting.zeroProof'));
    await app.addFood('lime juice, soda water, mint, simple syrup, lemon juice, orange juice');
    await app.open('/drinks');
    await expect(page.getByText(t('drinks.intro'))).toBeVisible();
    const makeNow = page.locator('div').filter({ has: page.getByText(t('drinks.makeNow'), { exact: true }) }).filter({ has: page.getByText('Lime & mint fizz', { exact: true }) }).last();
    await expect(makeNow.getByText('Fresh lemon soda', { exact: true })).toBeVisible();
    await expect(page.getByText(t('drinks.oneAwayItem', { item: 'grenadine' }), { exact: false }).first()).toBeVisible();
    expect(await shown(page, COCKTAIL_TITLES)).toEqual([]);
    expect((await shown(page, ZERO)).length).toBeGreaterThan(10);
    // A cocktail's page explains why it isn't shown.
    await app.open('/recipe/cocktail-margarita');
    await expect(page.getByText(t('drinks.hidden.alcoholBodyWeb'))).toBeVisible();
    await expect(page.getByText('Margarita', { exact: true })).toHaveCount(0);
    // A drink's own page: ingredients, and what's missing goes on the list.
    await app.open('/recipe/zp-orange-sunrise');
    await expect(page.getByText('Orange sunrise', { exact: true }).first()).toBeVisible();
    await app.button(t('drinks.detail.addMissing', { count: 1 })).click();
    // Saved once it says so (going to the list by URL reloads the page).
    await expect(page.getByText(t('plan.shopping.added', { count: 1 }))).toBeVisible();
    await app.nav('list');
    await expect(page.getByText('grenadine', { exact: true }).first()).toBeVisible();
  });

  test('all drinks asks your age first; no keeps zero-proof, yes adds cocktails, never as shopping', async ({ app, page, t, watch }) => {
    await app.start();
    await app.addFood('lime juice, soda water, mint, simple syrup, lemon juice');
    watch.dialogAnswer = 'dismiss';
    await drinksSetting(app, t('drinks.setting.all'), false);
    await expect.poll(() => watch.dialogs.length).toBe(1);
    expect(watch.dialogs[0]).toContain(t('drinks.setting.ageUs'));
    await app.open('/drinks');
    await expect(page.getByText(t('drinks.offTitle'))).toBeVisible();

    watch.dialogAnswer = 'accept';
    await drinksSetting(app, t('drinks.setting.all'));
    await app.open('/drinks');
    await expect(page.getByText(t('drinks.introAll'))).toBeVisible();
    await expect(page.getByText('Mojito', { exact: true }).first()).toBeVisible();
    await expect(page.getByText(t('drinks.oneAwayItem', { item: 'white rum' }), { exact: false }).first()).toBeVisible();
    // Alcohol is never suggested as the one thing to buy.
    await expect(page.getByText(/^(white rum|gin|bourbon|tequila blanco|sparkling wine): \d+ more drinks?$/)).toHaveCount(0);
    // The zero-proof filter hides the cocktails again.
    await page.getByRole('button', { name: t('drinks.filterZero'), exact: true }).click();
    await expect(page.getByText('Mojito', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Lime & mint fizz', { exact: true }).first()).toBeVisible();
    // Kept on this device after a reload.
    await app.reload();
    await expect(page.getByText(t('drinks.introAll'))).toBeVisible();
  });

  test('drinks never show up as food: Tonight, search, Collections and the week plan', async ({ app, page, t, watch }) => {
    test.slow();
    await app.start();
    watch.dialogAnswer = 'accept';
    await drinksSetting(app, t('drinks.setting.all'));
    await app.addFood('lime juice, soda water, mint, simple syrup, lemon juice, chicken, rice, eggs, bread');
    await app.nav('tonight');
    await expect(page.getByRole('link', { name: t('drinks.shortcutTitle') }).or(page.getByText(t('drinks.shortcutBodyAll'))).first()).toBeVisible();
    const drinks = [...ZERO, ...COCKTAIL_TITLES];
    expect(await shown(page, drinks)).toEqual([]);
    const box = page.getByPlaceholder(t('library.search.placeholderShort'));
    for (const q of ['mojito', 'lemonade', 'fizz']) {
      await box.fill(q);
      await expect(page.getByRole('link', { name: /Collections ›$/ }).or(page.getByText(t('library.search.emptyTitle', { what: `“${q}”` }))).first()).toBeVisible();
      expect(await shown(page, drinks), `Tonight's search for ${q}`).toEqual([]);
    }
    await app.open('/collections?q=mojito');
    expect(await shown(page, drinks)).toEqual([]);
    await app.nav('plan');
    await page.getByRole('button', { name: t('plan.week.planMyWeek') }).click();
    await expect(page.getByRole('button', { name: t('plan.week.replan') })).toBeVisible({ timeout: 20_000 });
    expect(await shown(page, drinks)).toEqual([]);
  });

  test('a dairy allergy hides the drinks with milk or cream', async ({ app, page, t }) => {
    await app.start();
    await drinksSetting(app, t('drinks.setting.zeroProof'));
    await app.open('/drinks');
    await expect(page.getByText('Brazilian lemonade', { exact: true })).toBeVisible();
    await app.addTaste('allergies', 'dairy');
    await app.open('/drinks');
    await expect(page.getByText('Lime & mint fizz', { exact: true })).toBeVisible();
    await expect(page.getByText('Brazilian lemonade', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Cream-topped coffee', { exact: true })).toHaveCount(0);
  });
});

test.describe('store meals', () => {
  test('pick a store, say you shop there, and add a meal\'s missing items under that store', async ({ app, page, t }) => {
    await app.start('/store-meals');
    await page.getByRole('button', { name: 'Costco', exact: true }).click();
    await app.button(t('library.storeMealsScreen.shopHereOff')).click();
    await expect(page.getByRole('button', { name: 'Costco ✓', exact: true })).toBeVisible();
    await expect(app.button(t('library.storeMealsScreen.shopHereOn'))).toBeVisible();
    const add = page.getByRole('button', { name: /^\+ List \(\d+\)$/ }).first();
    const n = Number(/\((\d+)\)/.exec(await add.innerText())![1]);
    await add.click();
    await expect(page.getByText(t('library.storeMealsScreen.added', { count: n, store: 'Costco' }))).toBeVisible();
    await app.reload();
    await expect(page.getByRole('button', { name: 'Costco ✓', exact: true })).toBeVisible();
    await app.nav('list');
    await expect(page.getByText('Costco').first()).toBeVisible();
  });

  test("add your own meal to Trader Joe's, find it there, edit it, and shop for it under the store", async ({ app, page, t }) => {
    const tj = "Trader Joe's";
    await app.start('/store-meals');
    await page.getByRole('button', { name: tj, exact: true }).click();
    await expect(page.getByText(t('library.storeMealsScreen.yoursEmpty', { store: tj }))).toBeVisible();
    await app.button(t('library.storeMealsScreen.addYours')).click();

    await expect(page.getByText(t('library.newRecipe.addStoreSubtitle', { store: tj })).first()).toBeVisible();
    await expect(app.button(tj)).toBeVisible();
    await page.getByPlaceholder(t('library.newRecipe.storeNamePlaceholder')).fill('Orange chicken fried rice bowls');
    // A store meal needs something from the store.
    await app.button(t('common.save')).click();
    await expect(page.getByText(t('library.newRecipe.productFirst', { store: tj }))).toBeVisible();
    // The products box shows two of the store's own products as an example.
    await page.getByPlaceholder(/Thai Red Curry Sauce/).fill('1 bag Mandarin Orange Chicken\nVegetable Fried Rice');
    await page.getByPlaceholder(t('library.newRecipe.plusAnythingPlaceholder')).fill('green onions');
    await app.button(t('common.save')).click();

    // The recipe says where each product comes from.
    await expect(app.live(page.getByText('Orange chicken fried rice bowls', { exact: true }))).toBeVisible();
    await expect(app.live(page.getByText(`${tj}: Mandarin Orange Chicken`))).toBeVisible();
    await app.button(t('common.edit')).click();
    await expect(app.live(page.getByPlaceholder(/Thai Red Curry Sauce/))).toHaveValue('1 bag Mandarin Orange Chicken\nVegetable Fried Rice');
    await expect(app.live(page.getByPlaceholder(t('library.newRecipe.plusAnythingPlaceholder')))).toHaveValue('green onion');
    await app.button(t('common.cancel')).click();
    await app.link(t('plan.recipe.moreStore', { store: tj })).click();

    // On the store's page, above the built-in ideas, still there after a reload.
    await expect(app.live(page.getByText(t('library.storeMealsScreen.yoursTitle', { store: tj })))).toBeVisible();
    await app.reload();
    await expect(page.getByText('Orange chicken fried rice bowls')).toBeVisible();
    await expect(page.getByText(t('library.storeMealsScreen.yoursEmpty', { store: tj }))).toHaveCount(0);
    await expect(page.getByText(t('library.storeMealsScreen.ideasTitle', { store: tj }))).toBeVisible();
    await app.button(t('library.storeMealsScreen.addToList', { count: 3 })).first().click();
    await expect(page.getByText(t('library.storeMealsScreen.added', { count: 3, store: tj }))).toBeVisible();
    await app.nav('list');
    await expect(page.getByText(tj).first()).toBeVisible();
    await expect(page.getByText('mandarin orange chicken').first()).toBeVisible();
  });
});

test.describe('web recipes', () => {
  // Was: with one food picked, unpicking it turned the two soonest-to-expire foods back on,
  // so the chip next to it lit up instead of the one you pressed going off.
  test('find on my sites: each food chip turns only itself on and off, down to none @es', async ({ app, page, t }) => {
    await app.start();
    await app.addFood('blackberries, blueberries, carrots');
    await app.open('/import');
    await app.button(`+ budgetbytes.com`).click();
    const blackberry = app.button('blackberry');
    const blueberry = app.button('blueberry');
    const carrot = app.button('carrot');
    const on = async (want: { blackberry: boolean; blueberry: boolean; carrot: boolean }) => {
      await expect(blackberry).toHaveAttribute('aria-pressed', String(want.blackberry));
      await expect(blueberry).toHaveAttribute('aria-pressed', String(want.blueberry));
      await expect(carrot).toHaveAttribute('aria-pressed', String(want.carrot));
    };
    // Quick add keeps one of each ("blackberry"). To start with: the two that expire soonest.
    await on({ blackberry: true, blueberry: true, carrot: false });
    await blueberry.click();
    await on({ blackberry: true, blueberry: false, carrot: false });
    await blackberry.click();
    await on({ blackberry: false, blueberry: false, carrot: false });
    await expect(page.getByText(t('library.importScreen.using', { terms: t('library.importScreen.anything') }))).toBeVisible();
    await carrot.click();
    await on({ blackberry: false, blueberry: false, carrot: true });
    await blackberry.click();
    await on({ blackberry: true, blueberry: false, carrot: true });
  });

  // Was: every site was sent to AI search, which most big recipe sites block, so after a
  // long wait it said to search them yourself, with the links last. Now the links come
  // first (a row per food), and a site AI search can't use is said so before searching.
  test('find on my sites: links for each food first; a site that blocks AI search is said so before searching @es', async ({ app, page, t }) => {
    await app.start();
    await app.addFood('blackberries, blueberries');
    await app.open('/import');
    await app.button(`+ budgetbytes.com`).click();
    await app.button(t('library.importScreen.editSites')).click();
    const box = page.getByPlaceholder('budgetbytes.com');
    await box.fill('seriouseats.com');
    await box.press('Enter');
    await expect(page.getByText(t('account.sites.noAi', { count: 1, sites: 'seriouseats.com' }))).toBeVisible();
    await app.button(t('common.done')).click();

    // Before any search: which sites it covers, and the links to search the others yourself.
    await expect(page.getByText(t('library.importScreen.partlyBlocked', { count: 1, searchable: 'budgetbytes.com', blocked: 'seriouseats.com' }))).toBeVisible();
    await expect(app.button(t('library.importScreen.searchMySites'))).toBeVisible();
    // blackberry, blueberry, and both together.
    await expect(app.link('seriouseats.com ↗')).toHaveCount(3);
    await expect(app.link('budgetbytes.com ↗')).toHaveCount(3);
    await expect(page.getByText(t('library.importScreen.together'))).toBeVisible();
    await app.button('blueberry').click();
    await expect(app.link('seriouseats.com ↗')).toHaveCount(1);

    // Only sites AI search can't use: no button to wait on, just the links.
    await app.button(t('library.importScreen.editSites')).click();
    await app.button('budgetbytes.com ✕').click();
    await expect(page.getByText(t('library.importScreen.noAiSites', { count: 1, sites: 'seriouseats.com' }))).toBeVisible();
    await expect(app.button(t('library.importScreen.searchMySites'))).toHaveCount(0);
    await expect(app.link('seriouseats.com ↗')).toHaveCount(1);
  });
});
