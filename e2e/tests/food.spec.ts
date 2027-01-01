// My Food: quick add (the README's example and every awkward input we could think of),
// changing, using and tossing food, search, and that it all survives a reload.

import type { Page } from '@playwright/test';
import type { App } from '../support/app';
import { bug, expect, test, type T } from '../support/fixtures';

const rowNamed = (name: string) => new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · `);

test.describe('quick add', () => {
  test.beforeEach(async ({ app }) => {
    await app.start('/fridge');
  });

  test('Add stays off for empty and whitespace-only text @es', async ({ app, page, t }) => {
    const box = page.getByPlaceholder(t('food.fridge.addPlaceholder'));
    const add = app.button(t('common.add')).first();
    await expect(add).toBeDisabled();
    for (const text of ['   ', '\n\n', '\t', ',,,', ' , ; ']) {
      await box.fill(text);
      await box.press('Enter');
      await expect(app.foodRows()).toHaveCount(0);
    }
  });

  // [typed, the rows that should appear ("name · amount")]
  const CASES: [string, string[], string?][] = [
    ['2 onions, milk, half a bag of spinach, a dozen eggs', ['onion · 2', 'milk · 1', 'spinach · ½', 'egg · 12']],
    // Was E2E-032: the quick-add box is a one-line input on the web, so a pasted list loses its line breaks.
    ['milk\neggs\nbread', ['milk · 1', 'egg · ', 'bread · ']],
    ['milk and eggs', ['milk · 1', 'egg · ']],
    ['MILK', ['milk · 1']],
    ['  Mozzarella  ', ['mozzarella · ']],
    ['🥚 eggs', ['egg · ']],
    ['2 dozen eggs', ['egg · 24']],
    ['12 huevos', ['huevo · 12']],
    ['حليب', ['حليب · ']],
    ['ghee', ['ghee · ']],
    ['eggplant', ['eggplant · ']],
    // Units and numbers belong in the amount, not the name.
    ['1.5 kg rice', ['rice · ']],
    ['½ cup milk', ['milk · ']],
    ['1/2 lb butter', ['butter · ']],
    ['1 1/2 cups flour', ['flour · ']],
    ['1,5 kg rice', ['rice · ']],
    ['-3 eggs', ['egg · ']],
    ['½ dozen eggs', ['egg · 6']],
    ['a dozen and a half eggs', ['egg · 18']],
    ['chicken use by tomorrow', ['chicken · ']],
    // Markup is text: no tags in names, nothing rendered as HTML.
    ['<b>milk</b>', ['milk · ']],
  ];

  for (const [typed, rows, finding] of CASES) {
    test(`"${typed.replace(/\n/g, '\\n').slice(0, 40)}" adds ${rows.length} row(s)`, async ({ app, page }) => {
      if (finding) bug(finding);
      await app.addFood(typed);
      for (const r of rows) await expect(page.getByRole('button', { name: new RegExp(`^${r.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`) }).first()).toBeVisible();
      await expect(app.foodRows()).toHaveCount(rows.length);
    });
  }

  test('script tags are shown as text, never run', async ({ app, page }) => {
    let ran = false;
    page.on('dialog', () => (ran = true));
    await app.addFood('<img src=x onerror=alert(1)>, <script>alert(2)</script>');
    await expect(app.foodRows().first()).toBeVisible();
    await app.reload();
    await expect(app.foodRows().first()).toBeVisible();
    expect(ran).toBe(false);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
  });

  test('a very long name is kept to a sane length and the screen still works', async ({ app }) => {
    // Was E2E-033: no length limit: a 900-character "food" is stored and shown whole.
    await app.addFood(`${'very long cheese name '.repeat(40)}`);
    const row = app.foodRows().first();
    await expect(row).toBeVisible();
    const name = await row.innerText();
    expect(name.length).toBeLessThan(400);
  });

  test('the same food twice in one go becomes one row with both amounts', async ({ app, page }) => {
    // Was E2E-031: "milk, milk" makes two separate milk rows.
    await app.addFood('milk, milk');
    await expect(page.getByRole('button', { name: rowNamed('milk') })).toHaveCount(1);
  });

  test('double-clicking Add adds the food once', async ({ app, page, t }) => {
    // Was E2E-034: a double tap on Add saves the food twice.
    const box = page.getByPlaceholder(t('food.fridge.addPlaceholder'));
    await box.fill('carrots');
    await app.button(t('common.add')).first().dblclick();
    await expect(box).toHaveValue('');
    await expect(page.getByRole('button', { name: rowNamed('carrot') })).toHaveCount(1);
  });

  test('Enter adds, and the chosen place is used (Freezer)', async ({ app, page, t }) => {
    const box = page.getByPlaceholder(t('food.fridge.addPlaceholder'));
    await app.button(t('food.places.freezer')).first().click();
    await box.fill('peas');
    await box.press('Enter');
    await expect(page.getByRole('button', { name: /^pea(s)? · .*Freezer$/ })).toBeVisible();
  });

  test('pasting a whole list adds every line and survives a reload @es', async ({ app }) => {
    // Was E2E-032: line breaks are lost in the one-line box, so this is one food named "milk 2 onions …".
    await app.addFood('milk\n2 onions\nspinach\n\n  \nbutter');
    await expect(app.foodRows()).toHaveCount(4);
    await app.reload();
    await expect(app.foodRows()).toHaveCount(4);
  });
});

test.describe('changing food', () => {
  test.beforeEach(async ({ app }) => {
    await app.start('/fridge');
    await app.addFood('milk, 2 onions, spinach');
    await expect(app.foodRows()).toHaveCount(3);
  });

  test('food bought again is one entry with the total; open it for each purchase and its own date @desktop @es', async ({ app, page, t }) => {
    await app.addFood('2 blueberries best by Jan 5 2030');
    await app.addFood('blueberries');
    const day = new Date().toLocaleDateString(t('common.cancel') === 'Cancel' ? 'en-US' : 'es-MX', { month: 'short', day: 'numeric', timeZone: 'America/New_York' });
    const entry = page.getByRole('button', { name: /^(blueberry|blueberries) · 3/ });
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText(t('food.fridge.purchases', { count: 2 }));
    await expect(app.foodRows()).toHaveCount(4);

    await entry.click();
    const purchase = page.getByRole('button', { name: new RegExp(`^${t('food.fridge.addedOn', { date: day })} · `) });
    await expect(purchase).toHaveCount(2);
    // Using up one purchase leaves the other, now an ordinary row.
    await purchase.first().click();
    await app.button(t('food.fridge.tossed')).click();
    await expect(purchase).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(blueberry|blueberries) · 2/ })).toHaveCount(1);
  });

  test('Used it, Tossed and Delete take food off the list, and it stays off after a reload', async ({ app, page, t }) => {
    const steps: [string, string][] = [
      ['milk', t('food.fridge.usedIt')],
      ['onion', t('food.fridge.tossed')],
      ['spinach', t('common.delete')],
    ];
    for (const [name, action] of steps) {
      const row = page.getByRole('button', { name: rowNamed(name) });
      await row.click();
      await app.button(action).click();
      await expect(row).toHaveCount(0);
    }
    await expect(app.foodRows()).toHaveCount(0);
    await app.reload();
    await expect(app.foodRows()).toHaveCount(0);
  });

  test('the app asks yes/no in its own dialog, not the browser’s: Escape and a tap outside keep the food, its Delete deletes it', async ({ app, page, t, watch }) => {
    watch.dialogAnswer = 'leave';
    let browserBox = false;
    page.on('dialog', () => (browserBox = true));
    const row = page.getByRole('button', { name: rowNamed('spinach') });
    const dialog = page.getByRole('alertdialog');
    const ask = async () => {
      await app.button(t('common.delete')).click();
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(t('food.fridge.deleteOneTitle', { name: 'spinach' }), { exact: true })).toBeVisible();
      await expect(dialog.getByText(t('food.fridge.deleteOneBody'), { exact: true })).toBeVisible();
      // react-native-web's Modal takes Escape once its fade-in ends; it's marked role=dialog then.
      await expect(page.getByRole('dialog')).toBeVisible();
    };
    await row.click();

    await ask();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveCount(1);

    await ask();
    await page.mouse.click(4, 4);
    await expect(dialog).toHaveCount(0);
    await expect(row).toHaveCount(1);

    await ask();
    await dialog.getByRole('button', { name: t('common.delete'), exact: true }).click();
    await expect(row).toHaveCount(0);
    await expect(app.foodRows()).toHaveCount(2);
    expect(watch.dialogs).toEqual(Array(3).fill(`confirm: ${t('food.fridge.deleteOneTitle', { name: 'spinach' })}\n\n${t('food.fridge.deleteOneBody')}`));
    expect(browserBox).toBe(false);
  });

  test('moving food to the freezer changes where it is and pushes its date out', async ({ app, page, t }) => {
    const row = page.getByRole('button', { name: rowNamed('milk') });
    const before = await row.innerText();
    await row.click();
    await app.button(t('food.moveTo.freezer')).click();
    const moved = page.getByRole('button', { name: /^milk · .*Freezer$/ });
    await expect(moved).toBeVisible();
    expect(await moved.innerText()).not.toEqual(before);
    await app.reload();
    await expect(page.getByRole('button', { name: /^milk · .*Freezer$/ })).toBeVisible();
  });

  test('search finds food by part of its name and shows nothing for no match', async ({ page, t }) => {
    const search = page.getByRole('textbox', { name: t('food.fridge.searchLabel') });
    await search.fill('oni');
    await expect(page.getByRole('button', { name: rowNamed('onion') })).toBeVisible();
    await expect(page.getByRole('button', { name: rowNamed('milk') })).toBeHidden();
    await search.fill('zzzz-no-such-food');
    await expect(page.getByRole('button', { name: / · / })).toHaveCount(0);
    await search.fill('<b>');
    await expect(page.getByRole('button', { name: / · / })).toHaveCount(0);
    await search.fill('');
    await expect(page.getByRole('button', { name: / · / })).toHaveCount(3);
  });
});

test.describe('dates', () => {
  // The browser's clock is set to Jan 2, 10:00 in New York (the suite's time zone).
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date('2027-01-02T15:00:00Z'));
  });

  test('a date later this month is days away', async ({ app, page }) => {
    await app.start('/fridge');
    await app.addFood('yogurt use by Jan 9, cheese best by 1/20');
    await expect(page.getByRole('button', { name: rowNamed('yogurt') })).toContainText('7 days');
    await expect(page.getByRole('button', { name: rowNamed('cheese') })).toContainText('18 days');
  });

  test('a "use by" date that passed just before New Year shows as expired', async ({ app, page }) => {
    // Was E2E-047: Dec 30 typed on Jan 2 is read as next Dec 30 ("12 mo").
    await app.start('/fridge');
    await app.addFood('milk use by Dec 30, bread best by 12/31');
    await expect(page.getByRole('button', { name: rowNamed('milk') })).toContainText('expired', { timeout: 3_000 });
    await expect(page.getByRole('button', { name: rowNamed('bread') })).toContainText('check it', { timeout: 3_000 });
  });
});

test.describe('Food report', () => {
  test.beforeEach(async ({ app }) => {
    await app.start('/fridge');
  });

  test('after Tossed, an optional "what happened?" goes on the report @desktop @es', async ({ app, page, t }) => {
    await app.addFood('spinach, milk');
    await expect(app.foodRows()).toHaveCount(2);
    const ask = (name: string) => page.getByText(t('food.fridge.tossedWhyOne', { name }));

    await page.getByRole('button', { name: rowNamed('spinach') }).click();
    await app.button(t('food.fridge.tossed')).click();
    await expect(ask('spinach')).toBeVisible();
    await app.button(t('food.reasons.forgot')).click();
    await expect(page.getByText(t('food.fridge.tossedWhyThanks'))).toBeVisible();
    await expect(page.getByText(t('food.fridge.tossedWhyThanks'))).toBeHidden();

    // Skip closes it and records no reason.
    await page.getByRole('button', { name: rowNamed('milk') }).click();
    await app.button(t('food.fridge.tossed')).click();
    await expect(ask('milk')).toBeVisible();
    await app.button(t('food.fridge.tossedWhyClose')).click();
    await expect(ask('milk')).toBeHidden();

    await app.open('/report');
    await expect(page.getByText(t('food.report.why'), { exact: true })).toBeVisible();
    // Both were dated days ahead, both were in the fridge, and neither had been used.
    await expect(page.getByText(t('food.report.beforeDate', { count: 2 }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.report.placeCount', { count: 2, place: t('food.placesLower.fridge') }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.report.allLeft', { count: 2 }), { exact: true })).toBeVisible();
    await expect(page.getByText(`${t('food.reasons.forgot')}\u00a01`, { exact: true })).toBeVisible();
    // History: the answer next to spinach, nothing extra next to milk.
    const note = (extra: string) => new RegExp(`^${t('food.report.outcome.tossed')}${extra} · [^·]+$`);
    await expect(page.getByText(note(` · ${t('food.reasons.forgot')}`))).toHaveCount(1);
    await expect(page.getByText(note(''))).toHaveCount(1);
    // What you toss, by kind of food.
    await expect(page.getByText(t('food.report.byKind'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.report.byKindRow', { count: 1, percent: 50 }), { exact: true })).toHaveCount(2);
    // A tie: no "Dairy is 50% of what you toss".
    for (const section of ['dairy', 'vegetables'] as const) {
      await expect(page.getByText(t('food.report.byKindLead', { section: t(`groups.sections.${section}`), percent: 50 }))).toHaveCount(0);
    }
  });

  test('Use these soon lists food near its date and finds recipes for it', async ({ app, page, t }) => {
    await app.addFood('chicken use by tomorrow, rice');
    await expect(app.foodRows()).toHaveCount(2);
    await app.open('/report');
    await expect(page.getByText(t('food.report.useSoon'), { exact: true })).toBeVisible();
    // (My food's rows stay in the page on its hidden tab: look at the report only.)
    await expect(app.live(page.getByText('chicken', { exact: true }))).toBeVisible();
    await expect(app.live(page.getByText('rice', { exact: true }))).toHaveCount(0);
    await app.button(t('food.report.findRecipes')).click();
    await expect(page).toHaveURL(/\/cook-with\?ids=\d+$/);
  });
});

test.describe('Spending page', () => {
  test('is paid by default: the free plan sees a lock with See plans', async ({ app, page, t }) => {
    await app.start('/spending');
    await expect(page.getByText(t('food.spending.lockedHint'), { exact: true })).toBeVisible();
    await expect(app.button(t('food.spending.addButton'))).toHaveCount(0);
    await app.link(`${t('account.features.seePlans')} ›`).click();
    await expect(page).toHaveURL(/\/my-plan$/);
  });

  test('eating out stays free: the free plan adds a meal out and sees it against groceries @es', async ({ app, page, t }) => {
    await app.start('/spending');
    await expect(page.getByText(t('food.spending.lockedHint'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.eatingOut.lockedLead'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.eatingOut.noneYet'), { exact: true })).toBeVisible();

    const save = app.button(t('food.spending.eatingOut.addButton'));
    await expect(save).toBeDisabled();
    await page.getByLabel(t('food.spending.eatingOut.placeLabel'), { exact: true }).fill('Chipotle');
    await page.getByLabel(t('food.spending.eatingOut.totalLabel'), { exact: true }).fill('24.85');
    await app.button(t('food.spending.eatingOut.categories.fast_food')).click();
    await app.button(t('food.spending.eatingOut.hows.takeout')).click();
    await save.click();
    await expect(page.getByText(t('food.spending.eatingOut.added', { place: 'Chipotle', amount: '$24.85' }), { exact: true })).toBeVisible();
    await expect(page.getByText('$24.85', { exact: true })).toBeVisible();
    await expect(page.getByText('100%', { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.eatingOut.mealsCount', { count: 1 }), { exact: true })).toBeVisible();
    // Where it went: Chipotle, all of it; its visit opens to fix the total or take it out.
    await expect(page.getByText(t('food.spending.eatingOut.whereTitle'), { exact: true })).toBeVisible();
    const chipotle = page.getByRole('button', { name: new RegExp(`^Chipotle: \\$24\\.85, 100%`) });
    await chipotle.click();
    await page.getByRole('button', { name: new RegExp(`^Chipotle, .*: \\$24\\.85$`) }).click();
    await expect(page.getByText(t('food.spending.eatingOut.noDishes'), { exact: true })).toBeVisible();
    // Still no grocery prices for the free plan.
    await expect(app.button(t('food.spending.addButton'))).toHaveCount(0);

    // Fix its total, then take it out.
    const total = page.getByLabel(t('food.spending.eatingOut.totalOf', { place: 'Chipotle' }), { exact: true });
    await total.fill('26.85');
    await app.button(t('food.spending.savePrice')).click();
    await expect(page.getByText('$26.85', { exact: true }).first()).toBeVisible();
    await app.button(t('food.spending.eatingOut.removeOf', { place: 'Chipotle' })).click();
    await expect(page.getByText(t('food.spending.eatingOut.noneYet'), { exact: true })).toBeVisible();
  });

  test('the admin can make eating out paid or switch it off', async ({ app, page, t, control }) => {
    await control.setting('paid_features', { eating_out: 'paid' });
    await app.start('/spending');
    await expect(page.getByText(t('food.spending.lockedHint'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.eatingOut.title'), { exact: true })).toHaveCount(0);

    const email = 'diner@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await app.open('/spending');
    await expect(page.getByText(t('food.spending.eatingOut.title'), { exact: true })).toBeVisible();

    // Switched off: the card goes (settings reach an open app live).
    await control.setting('feature_switches', { eating_out: 'off' });
    await expect(page.getByText(t('food.spending.eatingOut.title'), { exact: true })).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText(t('food.spending.emptyTitle'), { exact: true })).toBeVisible();
    await expect(app.button(t('food.spending.eatingOut.addButton'))).toHaveCount(0);
  });

  test('groceries vs eating out: this month’s share against the groceries @desktop', async ({ app, page, t, control }) => {
    const email = 'cook@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await app.start('/spending');
    await page.getByLabel(t('food.spending.nameLabel'), { exact: true }).fill('Ground beef');
    await page.getByLabel(t('food.spending.priceLabel'), { exact: true }).fill('60');
    await app.button(t('food.spending.addButton')).click();
    await page.getByLabel(t('food.spending.eatingOut.placeLabel'), { exact: true }).fill('Thai Basil');
    await page.getByLabel(t('food.spending.eatingOut.totalLabel'), { exact: true }).fill('20');
    await app.button(t('food.spending.eatingOut.addButton')).click();
    await expect(page.getByText(t('food.spending.eatingOut.added', { place: 'Thai Basil', amount: '$20.00' }), { exact: true })).toBeVisible();
    await expect(page.getByText('25%', { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.eatingOut.inclTax'), { exact: true })).toBeVisible();
  });

  test('type a price, see it this month and on the report, fix it, take it out @desktop @es', async ({ app, page, t, control }) => {
    const email = 'spender@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await app.start('/spending');
    await expect(page.getByText(t('food.spending.emptyTitle'), { exact: true })).toBeVisible();
    await expect(app.button(t('food.spending.scanReceipt'))).toBeVisible();

    // A price typed in by hand.
    const save = app.button(t('food.spending.addButton'));
    await expect(save).toBeDisabled();
    await page.getByLabel(t('food.spending.nameLabel'), { exact: true }).fill('Chicken breasts');
    await page.getByLabel(t('food.spending.priceLabel'), { exact: true }).fill('9.50');
    await page.getByLabel(t('food.spending.sizeLabel'), { exact: true }).fill('2 lb');
    await page.getByLabel(t('food.spending.storeLabel'), { exact: true }).fill('Aldi');
    await save.click();
    await expect(page.getByText(t('food.spending.added', { name: 'Chicken breasts', amount: '$9.50' }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.emptyTitle'), { exact: true })).toHaveCount(0);
    await expect(page.getByText(t('food.spending.monthTitle'), { exact: true })).toBeVisible();
    await expect(page.getByText(`${t('food.spending.lines', { count: 1 })} · ${t('food.spending.trips', { count: 1 })}`, { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.pricesTitle'), { exact: true })).toBeVisible();
    // Under Your prices, and under What you spend the most on.
    await expect(page.getByText('chicken breast', { exact: true })).toHaveCount(2);
    // This month, groceries vs eating out, the in-store total, and the food's last price.
    await expect(page.getByText('$9.50', { exact: true })).toHaveCount(4);

    // The Food report's Spending card says the same and opens the page.
    await app.open('/report');
    await expect(page.getByText(t('food.report.spendingLead', { amount: '$9.50' }), { exact: true })).toBeVisible();
    await app.link(`${t('food.report.seeSpending')} ›`).click();
    await expect(page).toHaveURL(/\/spending$/);

    // Fix the price.
    await app.button(/^chicken breast/, false).click();
    const price = page.getByLabel(t('food.spending.priceOf', { name: 'chicken breast' }), { exact: true });
    await expect(price).toHaveValue('9.50');
    await price.fill('8.75');
    await app.button(t('food.spending.savePrice')).click();
    await expect(page.getByText('$8.75', { exact: true })).toHaveCount(4);
    await expect(page.getByText('$9.50', { exact: true })).toHaveCount(0);

    // Take it out: back to empty.
    await app.button(t('food.spending.removeOf', { name: 'chicken breast' })).click();
    await expect(page.getByText(t('food.spending.emptyTitle'), { exact: true })).toBeVisible();
  });
});

test.describe('Spending report', () => {
  /**
   * Today as the app sees it: in the browser's time zone, not this test's. On the evening
   * of the last day of a month in New York it's already next month in UTC, and months
   * worked out here would be one ahead of the app's.
   */
  const appToday = () => {
    const timeZone = test.info().project.use.timezoneId ?? 'America/New_York';
    const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' })
      .format(new Date())
      .split('-')
      .map(Number);
    return new Date(y, m - 1, d);
  };
  /** "2026-12-05" for a day of the month `ago` months back, as the app counts months. */
  const dayOf = (ago: number, d: number) => {
    const now = appToday();
    const x = new Date(now.getFullYear(), now.getMonth() - ago, d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };
  const monthName = (ago: number, lang: string, opts: Intl.DateTimeFormatOptions) => {
    const now = appToday();
    return new Date(now.getFullYear(), now.getMonth() - ago, 1).toLocaleDateString(lang === 'es' ? 'es-MX' : 'en-US', opts);
  };

  test('months, kinds of food against the usual month, groups, stores, habits and what isn’t counted @desktop @es', async ({ app, page, t, control, lang }) => {
    const email = 'reporter@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await app.start('/spending');
    await app.createHousehold('Report house');
    const household = String((await control.rows('households'))[0].id);

    // Three past months of $100 ground beef and $20 milk at Safeway; this month $142 of beef.
    // One past month also has a $30 delivery order, and there's a price in Canadian dollars.
    let id = 0;
    const row = (name: string, paid: number, bought_at: string, store: string, extra: Record<string, unknown> = {}) => ({
      id: `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`,
      household_id: household,
      name,
      paid,
      count: 1,
      bought_at,
      store,
      source: 'receipt',
      currency: 'USD',
      receipt: `r-${bought_at}-${store}`,
      ...extra,
    });
    await control.insert('prices', [
      ...[1, 2, 3].flatMap((ago) => [row('ground beef', 100, dayOf(ago, 5), 'Safeway'), row('milk', 20, dayOf(ago, 5), 'Safeway')]),
      row('milk', 30, dayOf(2, 9), 'Safeway · Instacart'),
      row('ground beef', 142, dayOf(0, 1), 'Safeway'),
      row('milk', 20, dayOf(0, 1), 'Safeway'),
      row('lait', 5.25, dayOf(0, 1), 'Metro', { currency: 'CAD' }),
    ]);
    await app.open('/spending');

    // Month by month: a bar for each month, the usual month, and a table to read.
    await expect(page.getByText(t('food.spending.report.monthsTitle'), { exact: true })).toBeVisible();
    const thisMonth = monthName(0, lang, { month: 'long', year: 'numeric' });
    await expect(app.button(t('food.spending.report.monthBarSelected', { month: thisMonth, amount: '$162.00' }))).toBeVisible();
    await expect(page.getByText(new RegExp(`^${t('food.spending.report.average', { amount: '$130.00', count: 3 }).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`))).toBeVisible();
    await app.button(t('food.spending.report.showTable')).click();
    await expect(page.getByText(monthName(2, lang, { month: 'long', year: 'numeric' }), { exact: true })).toBeVisible();
    await expect(page.getByText('$150.00', { exact: true })).toBeVisible();
    await app.button(t('food.spending.report.hideTable')).click();

    // Where it went this month, against the usual month.
    await expect(page.getByText(t('food.spending.report.leadMonth', { total: '$162.00', month: thisMonth }), { exact: false })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.moreThanUsual', { amount: '$42.00' }), { exact: true })).toBeVisible();
    // This month isn't over: dairy is $10 under the usual month so far, which isn't said.
    await expect(page.getByText(t('food.spending.report.lessThanUsual', { amount: '$10.00' }), { exact: true })).toHaveCount(0);

    // Drill into meat: its groups.
    await app.button(new RegExp(`^${t('groups.sections.meat')}: \\$142\\.00`), false).click();
    await expect(page.getByText(t('groups.groups.beef_pork'), { exact: true })).toBeVisible();

    // Another month: tap its bar.
    const twoAgo = monthName(2, lang, { month: 'long', year: 'numeric' });
    await app.button(t('food.spending.report.monthBar', { month: twoAgo, amount: '$150.00' })).click();
    await expect(page.getByText(t('food.spending.report.leadMonth', { total: '$150.00', month: twoAgo }), { exact: true })).toBeVisible();
    // A past month is compared in full: dairy $50 against the other past months' $20.
    await expect(page.getByText(t('food.spending.report.moreThanUsual', { amount: '$30.00' }), { exact: true })).toBeVisible();


    // The last 12 months.
    await app.button(t('food.spending.report.period12')).first().click();
    await expect(page.getByText(t('food.spending.report.leadPeriod', { total: '$552.00', perMonth: '$138.00' }), { exact: true })).toBeVisible();

    // Stores: in the store and delivery apart; foods; habits.
    await expect(page.getByText(t('food.spending.report.delivery'), { exact: true })).toBeVisible();
    await expect(page.getByText('Safeway · Instacart', { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.storeRow', { amount: '$522.00', count: 4, perTrip: '$130.50' }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.foodsTitle'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.times', { count: 4 }), { exact: true }).first()).toBeVisible();
    await expect(page.getByText(t('food.spending.report.habitsTitle'), { exact: true })).toBeVisible();

    // What isn't counted: the Canadian price, and before tax.
    const cad = t('food.spending.report.currencyLine', { count: 1, currency: 'CAD', amount: '5.25 CAD' });
    await expect(page.getByText(t('food.spending.report.notCounted', { list: cad }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.coverage'), { exact: true })).toBeVisible();
  });

  test('groceries vs eating out over the months, shared from the household, heading down @desktop @es', async ({ app, page, t, control, lang }) => {
    const email = 'trends@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await app.start('/spending');
    await app.createHousehold('Trend house');
    const household = String((await control.rows('households'))[0].id);
    let id = 0;
    const uuid = () => `00000000-0000-4000-8000-${String(++id).padStart(12, '0')}`;
    // Groceries go up as meals out come down: 40%, 33%, 26% of food money, and 18% this month.
    const groceries: [number, number][] = [[3, 300], [2, 320], [1, 350], [0, 360]];
    const out: [number, number, string][] = [[3, 200, 'Chipotle'], [2, 160, 'Chipotle'], [1, 120, 'Thai Basil'], [0, 80, 'Chipotle']];
    await control.insert(
      'prices',
      groceries.map(([ago, paid]) => ({ id: uuid(), household_id: household, name: 'ground beef', paid, count: 1, bought_at: dayOf(ago, 2), store: 'Safeway', source: 'receipt', currency: 'USD' })),
    );
    await control.insert(
      'meals_out',
      out.map(([ago, total, place]) => ({
        id: uuid(),
        household_id: household,
        place,
        eaten_at: dayOf(ago, 1),
        total,
        category: 'fast_food',
        how: 'takeout',
        people: 2,
        dishes: ['burrito bowl'],
        source: 'receipt',
        currency: 'USD',
      })),
    );
    await app.open('/spending');

    await expect(page.getByText(t('food.spending.eatingOut.title'), { exact: true })).toBeVisible();
    await expect(page.getByText('18%', { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.eatingOut.trendDown', { before: 33, months: 3 }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.eatingOut.mealsCount', { count: 1 }), { exact: true })).toBeVisible();
    // The chart reads out each month; the table says the same.
    const lastMonth = monthName(1, lang, { month: 'long', year: 'numeric' });
    await expect(page.getByRole('img', { name: new RegExp(t('food.spending.eatingOut.chartLabel')) })).toBeVisible();
    await app.button(t('food.spending.eatingOut.showTable')).click();
    await expect(page.getByText(lastMonth, { exact: true }).last()).toBeVisible();
    await expect(page.getByText('26%', { exact: true })).toBeVisible();
    // Where it went, by restaurant: over 12 months Chipotle is 79% over 3 visits; a visit opens to what was bought.
    await expect(page.getByText(t('food.spending.eatingOut.whereTitle'), { exact: true })).toBeVisible();
    await app.button(t('food.spending.report.period12')).last().click();
    const chipotle = page.getByRole('button', { name: new RegExp(`^Chipotle: \\$440\\.00, 79%.*${t('food.spending.eatingOut.visits', { count: 3 })}$`) });
    await expect(chipotle).toBeVisible();
    await expect(page.getByRole('button', { name: new RegExp(`^Thai Basil: \\$120\\.00, 21%`) })).toBeVisible();
    await chipotle.click();
    const visits = page.getByRole('button', { name: /^Chipotle, / });
    await expect(visits).toHaveCount(3);
    await expect(visits.first()).toContainText(t('food.spending.eatingOut.people', { count: 2 }));
    await visits.first().click();
    await expect(page.getByText('burrito bowl', { exact: true })).toBeVisible();
  });

  test('which store is cheaper for the same item, and where most of the money goes @desktop @es', async ({ app, page, t, control }) => {
    const email = 'comparer@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await app.start('/spending');
    await app.createHousehold('Compare house');
    const household = String((await control.rows('households'))[0].id);
    let id = 0;
    const row = (name: string, paid: number, ago: number, store: string, extra: Record<string, unknown> = {}) => ({
      id: `00000000-0000-4000-9000-${String(++id).padStart(12, '0')}`,
      household_id: household,
      name,
      paid,
      count: 1,
      bought_at: dayOf(ago, 4),
      store,
      source: 'receipt',
      currency: 'USD',
      receipt: `r-${ago}-${store}`,
      ...extra,
    });
    await control.insert('prices', [
      // Milk by the gallon: 2 prices at each store. Aldi's middle is $3.30, Safeway's $4.60.
      row('milk', 4.5, 1, 'Safeway', { size: '1 gal' }),
      row('milk', 4.7, 2, 'Safeway', { size: '1 gal' }),
      row('milk', 3.2, 1, 'Aldi', { size: '1 gal' }),
      row('milk', 3.4, 2, 'Aldi', { size: '1 gal' }),
      // Ground beef by the pound: Safeway $5.50/lb, its Instacart orders $6.50/lb.
      row('ground beef', 10, 1, 'Safeway', { weight_lb: 2 }),
      row('ground beef', 6, 2, 'Safeway', { weight_lb: 1 }),
      row('ground beef', 9.6, 1, 'Safeway · Instacart', { weight_lb: 1.5 }),
      row('ground beef', 6.6, 2, 'Safeway · Instacart', { weight_lb: 1 }),
      // Eggs: only one price at Aldi, so no store is named cheaper.
      row('eggs', 5, 1, 'Safeway', { size: '12 ct' }),
      row('eggs', 5.2, 2, 'Safeway', { size: '12 ct' }),
      row('eggs', 4, 1, 'Aldi', { size: '12 ct' }),
      // Bread with no size: never compared.
      row('bread', 3, 1, 'Safeway'),
      row('bread', 3, 2, 'Safeway'),
      row('bread', 2, 1, 'Aldi'),
      row('bread', 2, 2, 'Aldi'),
    ]);
    await app.open('/spending');
    // The comparison follows the period: over the last 12 months each store has 2 prices.
    await expect(page.getByText(t('food.spending.report.dealsTitle'), { exact: true })).toBeVisible();
    await app.button(t('food.spending.report.period12')).first().click();
    await expect(page.getByText(t('food.spending.report.dealsWinner', { store: 'Aldi', count: 1, total: 2 }), { exact: true })).toBeVisible();
    await expect(page.getByText('milk · 1 gal', { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.dealSave', { pct: 28, store: 'Aldi' }), { exact: true })).toBeVisible();
    await expect(page.getByText('Aldi: $3.30; Safeway: $4.60', { exact: true })).toBeVisible();
    await expect(page.getByText(`ground beef · ${t('food.spending.report.dealPerLb')}`, { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.dealSave', { pct: 15, store: 'Safeway' }), { exact: true })).toBeVisible();
    await expect(page.getByText(`Safeway: $5.50/lb; Safeway · Instacart: $6.50/lb (${t('food.spending.report.dealDelivery')})`, { exact: true })).toBeVisible();
    await expect(page.getByText('eggs · 12 ct', { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.dealFew'), { exact: true })).toBeVisible();
    await expect(page.getByText(`Aldi: $4.00 (${t('food.spending.report.dealOnePrice')}); Safeway: $5.10`, { exact: true })).toBeVisible();
    await expect(page.getByText(/^bread · /)).toHaveCount(0);

    // Where most of the money goes, and that online orders are a store of their own.
    await expect(page.getByText(t('food.spending.report.storesTop', { store: 'Safeway', amount: '$41.40', share: 57 }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.spending.report.storesLead'), { exact: true })).toBeVisible();
  });
});

test.describe('Online order', () => {
  // A real 1×1 picture: the browser shrinks each screenshot on a canvas before it's sent.
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const shot = (name: string) => ({ name, mimeType: 'image/png', buffer: PNG });

  test('screenshots of one order: one AI request with all of them, prices to check, one trip on Spending @es', async ({ app, page, t, control }) => {
    const email = 'orderer@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await app.start('/spending');
    await app.button(t('food.spending.readOrder')).click();
    await expect(page).toHaveURL(/\/scan\?mode=order$/);
    await expect(page.getByText(t('food.scan.orderHint', { max: 6 }), { exact: true })).toBeVisible();

    const chooser = page.waitForEvent('filechooser');
    await app.button(t('food.scan.pickScreenshots')).click();
    await (await chooser).setFiles([shot('order-1.png'), shot('order-2.png')]);

    await expect(page.getByText(t('food.scan.fromStore', { store: 'Safeway · Instacart' }), { exact: true })).toBeVisible();
    const calls = await control.aiCalls();
    expect(calls.map((c) => [c.route, c.images])).toEqual([['order', 2]]);
    expect(calls[0].prompt).toMatch(/These 2 screenshots show one online order\. Today is \d{4}-\d{2}-\d{2}/);
    await expect(page.getByLabel(t('food.scan.priceOf', { name: 'banana' }), { exact: true })).toHaveValue('1.74');
    await expect(page.getByLabel(t('food.scan.priceOf', { name: 'chicken thigh' }), { exact: true })).toHaveValue('8.47');
    await expect(page.getByText(t('food.scan.receiptTotal', { amount: '$16.20' }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.scan.orderPricesHint'), { exact: true })).toBeVisible();

    // Saved: the Scan screen stays, says so, and offers the way to Spending.
    await app.button(t('food.addCount', { count: 3 })).click();
    await expect(page.getByText(t('food.list.movedToFood', { count: 3 }), { exact: true })).toBeVisible();
    await app.link(`${t('food.report.seeSpending')} ›`).click();
    await expect(page).toHaveURL(/\/spending$/);
    await expect(page.getByText(`${t('food.spending.lines', { count: 3 })} · ${t('food.spending.trips', { count: 1 })}`, { exact: true })).toBeVisible();
    await expect(page.getByText(/Safeway · Instacart/).first()).toBeVisible();

    await app.open('/fridge');
    await expect(app.foodRows()).toHaveCount(3);
  });
});

test.describe('Food photo', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

  /** My food has milk and yogurt in the fridge and rice in the pantry; the test photo shows milk, spinach and peas. */
  async function photo(app: App, page: Page, t: T, email: string) {
    await app.injectSession(email);
    await app.start('/fridge');
    await app.addFood('2 milk\nyogurt\nrice');
    await expect(app.foodRows()).toHaveCount(3);
    await app.open('/scan?mode=photo');
    const chooser = page.waitForEvent('filechooser');
    await app.button(t('food.fromPhotos')).click();
    await (await chooser).setFiles([{ name: 'fridge.png', mimeType: 'image/png', buffer: PNG }]);
    await expect(page.getByLabel(t('food.review.keep', { name: 'spinach' }), { exact: true })).toBeVisible();
  }

  test('Replace clears only the fridge, and Undo brings it all back @es', async ({ app, page, t }) => {
    await photo(app, page, t, 'photo-replace@e2e.test');
    await app.button(t('food.photo.replace')).click();
    await expect(page.getByText(t('food.photo.replaceHint', { count: 2 }), { exact: true })).toBeVisible();
    await app.button(t('food.photo.save')).click();
    await expect(page).toHaveURL(/\/fridge$/);
    // Milk, spinach and peas from the photo, and the pantry's rice; the yogurt is gone.
    await expect(app.foodRows()).toHaveCount(4);
    await expect(app.foodRows().filter({ hasText: 'rice' })).toHaveCount(1);
    await expect(app.foodRows().filter({ hasText: 'yogurt' })).toHaveCount(0);

    await page.reload();
    await app.button(t('food.photo.undo')).click();
    await expect(app.foodRows()).toHaveCount(3);
    await expect(app.foodRows().filter({ hasText: 'yogurt' })).toHaveCount(1);
    await expect(app.button(t('food.photo.undo'))).toHaveCount(0);
  });

  test('Combine asks about food already on the list before it saves', async ({ app, page, t }) => {
    await photo(app, page, t, 'photo-combine@e2e.test');
    await expect(page.getByText(t('food.photo.already', { name: 'milk', amount: '2' }), { exact: true })).toBeVisible();
    await expect(app.button(t('food.photo.save'))).toBeDisabled();
    await app.button(t('food.photo.replaceOne')).click();
    await app.button(t('food.photo.save')).click();
    await expect(page).toHaveURL(/\/fridge$/);
    await expect(app.foodRows()).toHaveCount(5);
    await expect(app.foodRows().filter({ hasText: 'milk' })).toHaveCount(1);
    await expect(app.foodRows().filter({ hasText: 'yogurt' })).toHaveCount(1);
  });
});

test.describe('Receipt saved', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

  /** Read the test receipt (E2E Mart: milk, eggs, bananas) and add all three. */
  async function saveReceipt(app: App, page: Page, t: T) {
    await app.start('/scan?mode=receipt');
    const chooser = page.waitForEvent('filechooser');
    await app.button(t('food.fromPhotos')).click();
    await (await chooser).setFiles([{ name: 'receipt.png', mimeType: 'image/png', buffer: PNG }]);
    await expect(page.getByText(t('food.scan.fromStore', { store: 'E2E Mart' }), { exact: true })).toBeVisible();
    await app.button(t('food.addCount', { count: 3 })).click();
  }

  test('the Scan screen says what was added and offers See spending; on the free plan Spending shows its lock @es', async ({ app, page, t }) => {
    await app.injectSession('receipt-saver@e2e.test');
    await saveReceipt(app, page, t);
    await expect(page).toHaveURL(/\/scan\?mode=receipt$/);
    await expect(page.getByText(t('food.list.movedToFood', { count: 3 }), { exact: true })).toBeVisible();
    await expect(page.getByText(t('food.scan.pricesSaved'), { exact: true })).toBeVisible();
    await app.link(`${t('food.report.seeSpending')} ›`).click();
    await expect(page).toHaveURL(/\/spending$/);
    await expect(page.getByText(t('food.spending.lockedHint'), { exact: true })).toBeVisible();
  });

  test('switched off for everyone: no link to Spending; Go to My food opens the food', async ({ app, page, t, control }) => {
    await control.setting('feature_switches', { spending: 'off' });
    await app.injectSession('receipt-off@e2e.test');
    // The app reads the switches once at start (and keeps them on this device): wait until it
    // has, or under load the Scan screen can be checked before they arrive.
    await app.start('/spending');
    await expect(page.getByText(t('account.features.off', { feature: t('account.features.names.spending') }))).toBeVisible({ timeout: 15_000 });
    await saveReceipt(app, page, t);
    await expect(page.getByText(t('food.list.movedToFood', { count: 3 }), { exact: true })).toBeVisible();
    await expect(app.link(`${t('food.report.seeSpending')} ›`)).toHaveCount(0);
    await expect(page.getByText(t('food.scan.pricesSaved'), { exact: true })).toHaveCount(0);
    await app.button(t('library.cookWith.goToFood')).click();
    await expect(page).toHaveURL(/\/fridge$/);
    await expect(app.foodRows()).toHaveCount(3);
  });

  test('Not groceries takes a food off My food and its price off Spending; Delete keeps the price', async ({ app, page, t, control }) => {
    const email = 'not-groceries@e2e.test';
    await app.injectSession(email);
    await control.setPlan(email, 'paid', new Date(Date.now() + 30 * 864e5).toISOString());
    await saveReceipt(app, page, t);
    await expect(page.getByText(t('food.list.movedToFood', { count: 3 }), { exact: true })).toBeVisible();
    await app.open('/fridge');
    await page.getByRole('button', { name: rowNamed('milk') }).click();
    await app.button(t('food.fridge.notGroceries')).click();
    await expect(page.getByRole('button', { name: rowNamed('milk') })).toHaveCount(0);
    // Plain Delete (eaten, say): the food goes, what was paid stays.
    await page.getByRole('button', { name: rowNamed('banana') }).click();
    await expect(app.button(t('food.fridge.notGroceries'))).toBeVisible();
    await app.button(t('common.delete')).click();
    await expect(app.foodRows()).toHaveCount(1);
    await app.open('/spending');
    await expect(page.getByText(`${t('food.spending.lines', { count: 2 })} · ${t('food.spending.trips', { count: 1 })}`, { exact: true })).toBeVisible();
  });
});

test.describe('Restaurant receipt', () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const KIND = { subtotal: 0, tax: 0, tip: 0, total: 0, category: 'other', how: 'unknown', people: 0 };
  const line = (name: string, count: number, price: number) => ({ name, count, price, weightLb: 0, brand: '', size: '' });
  /** The Chipotle receipt: the name is only in its feedback web address. */
  const CHIPOTLE = {
    store: 'Chipotle',
    date: '',
    currency: 'USD',
    items: [line('smoked brisket bowl', 2, 29.7), line('guacamole', 1, 2.95)],
    ...KIND,
    kind: 'restaurant',
    sure: true,
    subtotal: 32.65,
    tax: 2.3,
    total: 34.95,
    category: 'fast_food',
    how: 'takeout',
  };
  const GROCERIES = { store: 'E2E Mart', date: '', currency: 'USD', items: [line('milk', 1, 3.49)], ...KIND, kind: 'grocery', sure: true };

  async function scan(app: App, page: Page, t: T, files = 1) {
    await app.start('/scan?mode=receipt');
    const chooser = page.waitForEvent('filechooser');
    await app.button(t('food.fromPhotos')).click();
    await (await chooser).setFiles(Array.from({ length: files }, (_, i) => ({ name: `receipt-${i}.png`, mimeType: 'image/png', buffer: PNG })));
  }

  test('goes to Eating out with its total, tax included, and nothing goes on My food', async ({ app, page, t, control }) => {
    await app.injectSession('chipotle@e2e.test');
    await control.ai('receipt', [{ json: CHIPOTLE }, { json: CHIPOTLE }]);
    await scan(app, page, t);
    await expect(page.getByText(t('food.scan.meal.title', { place: 'Chipotle' }), { exact: true })).toBeVisible();
    await expect(page.getByLabel(t('food.spending.eatingOut.totalLabel'), { exact: true })).toHaveValue('34.95');
    await expect(app.button(t('food.addCount', { count: 2 }))).toHaveCount(0);
    await app.button(t('food.scan.meal.save')).click();
    await expect(page.getByText(t('food.scan.meal.saved', { place: 'Chipotle', amount: '$34.95' }), { exact: true })).toBeVisible();

    // The same receipt again (its emailed copy): it says it's saved already.
    await app.button(t('food.scan.scanAnother')).click();
    const chooser = page.waitForEvent('filechooser');
    await app.button(t('food.fromPhotos')).click();
    await (await chooser).setFiles([{ name: 'again.png', mimeType: 'image/png', buffer: PNG }]);
    await expect(page.getByText(/^Already saved: Chipotle|^Ya guardada: Chipotle/)).toBeVisible();

    await app.open('/fridge');
    await expect(app.foodRows()).toHaveCount(0);
    await app.open('/spending');
    // What was on the receipt, line by line, under Chipotle's visit.
    await page.getByRole('button', { name: /^Chipotle: \$34\.95, 100%/ }).click();
    await page.getByRole('button', { name: /^Chipotle, .*: \$34\.95$/ }).click();
    await expect(page.getByText('smoked brisket bowl ×2 · $29.70', { exact: true })).toBeVisible();
    await expect(page.getByText('guacamole · $2.95', { exact: true })).toBeVisible();
  });

  test('screenshots of an emailed receipt are read together, as one receipt', async ({ app, page, t, control }) => {
    await app.injectSession('emailed@e2e.test');
    await control.ai('receipt', [{ json: CHIPOTLE }]);
    await scan(app, page, t, 2);
    await expect(page.getByText(t('food.scan.meal.title', { place: 'Chipotle' }), { exact: true })).toBeVisible();
    const calls = await control.aiCalls();
    expect(calls.map((c) => [c.route, c.images])).toEqual([['receipt', 2]]);
    expect(calls[0].prompt).toMatch(/These 2 screenshots show one receipt/);
  });

  test('when the AI is not sure it asks, and either way can be switched in one tap', async ({ app, page, t, control }) => {
    await app.injectSession('unsure@e2e.test');
    await control.ai('receipt', [{ json: { ...GROCERIES, store: 'Corner Deli', sure: false } }, { json: GROCERIES }]);
    await scan(app, page, t);
    await expect(page.getByText(t('food.scan.meal.ask'), { exact: true })).toBeVisible();
    await app.button(t('food.scan.meal.eatingOut')).click();
    await expect(page.getByText(t('food.scan.meal.title', { place: 'Corner Deli' }), { exact: true })).toBeVisible();
    // No total printed: the food is the starting total.
    await expect(page.getByLabel(t('food.spending.eatingOut.totalLabel'), { exact: true })).toHaveValue('3.49');
    await app.button(t('food.scan.meal.isGroceries')).click();
    await expect(app.button(t('food.addCount', { count: 1 }))).toBeVisible();

    // A grocery receipt that was really a meal out
    await scan(app, page, t);
    await expect(page.getByText(t('food.scan.fromStore', { store: 'E2E Mart' }), { exact: true })).toBeVisible();
    await app.button(t('food.scan.meal.isMealOut')).click();
    await expect(page.getByText(t('food.scan.meal.title', { place: 'E2E Mart' }), { exact: true })).toBeVisible();
  });
});
