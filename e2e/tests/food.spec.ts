// My Food: quick add (the README's example and every awkward input we could think of),
// changing, using and tossing food, search, and that it all survives a reload.

import { bug, expect, test } from '../support/fixtures';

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
    // E2E-032: the quick-add box is a one-line input on the web, so a pasted list loses its line breaks.
    ['milk\neggs\nbread', ['milk · 1', 'egg · ', 'bread · '], 'E2E-032'],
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
    ['1.5 kg rice', ['rice · '], 'E2E-030'],
    ['½ cup milk', ['milk · '], 'E2E-030'],
    ['1/2 lb butter', ['butter · '], 'E2E-030'],
    ['1 1/2 cups flour', ['flour · '], 'E2E-030'],
    ['1,5 kg rice', ['rice · '], 'E2E-030'],
    ['-3 eggs', ['egg · '], 'E2E-030'],
    ['½ dozen eggs', ['egg · 6'], 'E2E-030'],
    ['a dozen and a half eggs', ['egg · 18'], 'E2E-030'],
    ['chicken use by tomorrow', ['chicken · '], 'E2E-030'],
    // Markup is text: no tags in names, nothing rendered as HTML.
    ['<b>milk</b>', ['milk · '], 'E2E-030'],
  ];

  for (const [typed, rows, finding] of CASES) {
    test(`"${typed.replace(/\n/g, '\\n').slice(0, 40)}" adds ${rows.length} row(s)`, async ({ app, page }) => {
      // E2E-030: quick add leaves units, signs, date words and markup in food names.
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
    // E2E-033: no length limit: a 900-character "food" is stored and shown whole.
    bug('E2E-033');
    await app.addFood(`${'very long cheese name '.repeat(40)}`);
    const row = app.foodRows().first();
    await expect(row).toBeVisible();
    const name = await row.innerText();
    expect(name.length).toBeLessThan(400);
  });

  test('the same food twice in one go becomes one row with both amounts', async ({ app, page }) => {
    // E2E-031: "milk, milk" makes two separate milk rows.
    bug('E2E-031');
    await app.addFood('milk, milk');
    await expect(page.getByRole('button', { name: rowNamed('milk') })).toHaveCount(1);
  });

  test('double-clicking Add adds the food once', async ({ app, page, t }) => {
    // E2E-034: a double tap on Add saves the food twice.
    bug('E2E-034');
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
    // E2E-032: line breaks are lost in the one-line box, so this is one food named "milk 2 onions …".
    bug('E2E-032');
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
    // E2E-047: Dec 30 typed on Jan 2 is read as next Dec 30 ("12 mo").
    bug('E2E-047');
    await app.start('/fridge');
    await app.addFood('milk use by Dec 30, bread best by 12/31');
    await expect(page.getByRole('button', { name: rowNamed('milk') })).toContainText('expired', { timeout: 3_000 });
    await expect(page.getByRole('button', { name: rowNamed('bread') })).toContainText('check it', { timeout: 3_000 });
  });
});
