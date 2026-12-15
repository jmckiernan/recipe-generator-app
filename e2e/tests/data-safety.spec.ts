// What you save stays saved: reloads right after a change, the first launch's recipe-bank
// download running at the same time, and the app open in two tabs (on the web one tab
// holds the on-device database and the others use it through that tab: src/db/tabs.ts).

import { App } from '../support/app';
import { expect, test } from '../support/fixtures';

test.describe('saving', () => {
  test('food added just before a reload is still there @es', async ({ app }) => {
    await app.start('/fridge');
    await app.addFood('chicken, rice');
    await app.reload();
    await expect(app.foodRows()).toHaveCount(2);
  });

  test('food added while the first launch is still saving the recipe bank survives a reload', async ({ app, page, control, t }) => {
    // Was E2E-045: the food's INSERTs run inside the recipe bank's open transaction (one
    // connection on the web; withTransactionAsync isn't exclusive) and are rolled back with
    // it when the page goes away before COMMIT. A big bank makes that window wide; with the
    // normal one it's ~25% of quick reloads after the first launch.
    const [row] = (await control.rows('recipe_bank')).filter((r) => r.status === 'published');
    const recipe = row.recipe as Record<string, unknown>;
    const steps = ['Cook it slowly. '.repeat(625)];
    await control.insert(
      'recipe_bank',
      Array.from({ length: 500 }, (_, i) => ({
        ...row,
        id: `bank-bulk-${i}`,
        updated_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
        recipe: { ...recipe, id: `bank-bulk-${i}`, title: `Bulk dish ${i}`, steps },
      })),
    );
    // My Food first (no first-run setup there), adding as soon as the bank has downloaded.
    const bank = page.waitForResponse(/recipe_bank/);
    await page.goto('/fridge');
    await app.ready();
    await bank;
    await page.getByPlaceholder(t('food.fridge.addPlaceholder')).fill('chicken, rice');
    await app.button(t('common.add')).first().click();
    await expect(page.getByRole('button', { name: /^rice · / })).toBeVisible();
    await app.reload();
    await page.waitForLoadState('networkidle');
    await app.reload();
    await expect(app.foodRows()).toHaveCount(2);
  });

  test('using up and tossing food survive a reload', async ({ app, page, t }) => {
    await app.start('/fridge');
    await app.addFood('milk, eggs');
    await app.foodRows().filter({ hasText: /^milk/ }).click();
    await app.button(t('food.fridge.usedIt')).click();
    await expect(app.foodRows()).toHaveCount(1);
    await app.reload();
    await expect(app.foodRows()).toHaveCount(1);
    await expect(page.getByRole('button', { name: /^egg · / })).toBeVisible();
  });
});

test.describe('two tabs', () => {
  test('the app works in two tabs at once, each shows what the other changed, and the second carries on when the first closes', async ({ app, page, context }) => {
    await app.start('/fridge');
    await app.addFood('chicken, rice');

    // A second tab works too (it uses the data through the first): no "open in another tab".
    const other = new App(await context.newPage(), app.t, app.control, app.lang, app.wide, app.watch);
    await other.open('/fridge');
    await expect(other.foodRows()).toHaveCount(2);
    await expect(other.page.getByText(app.t('account.tabs.elsewhereTitle'))).toHaveCount(0);

    // What's added in either tab shows in the other, without a reload.
    await other.addFood('milk');
    await expect(app.foodRows()).toHaveCount(3);
    await app.addFood('eggs');
    await expect(other.foodRows()).toHaveCount(4);

    // The first tab holds the data. Close it: the second opens it itself and keeps going.
    await page.close();
    await other.addFood('butter');
    await expect(other.foodRows()).toHaveCount(5);
    await other.reload();
    await expect(other.foodRows()).toHaveCount(5);
  });

  test('a recipe open in one tab follows what you add in My Food in the other', async ({ app, context }) => {
    const { t } = app;
    await app.start('/fridge');
    await app.addFood('bread');

    const recipe = new App(await context.newPage(), app.t, app.control, app.lang, app.wide, app.watch);
    await recipe.open('/recipe/grilled-cheese');
    const haveIt = recipe.live(recipe.page.getByText(t('plan.recipe.haveIt'), { exact: true }));
    const need = recipe.live(recipe.page.getByText(t('plan.recipe.need'), { exact: true }));
    await expect(haveIt.first()).toBeVisible();
    const [had, needed] = [await haveIt.count(), await need.count()];
    expect(needed).toBeGreaterThan(0);

    // Cheese goes in the fridge in the first tab; the recipe in the second says you have it now.
    await app.addFood('cheese');
    await expect(haveIt).toHaveCount(had + 1);
    await expect(need).toHaveCount(needed - 1);
  });
});
