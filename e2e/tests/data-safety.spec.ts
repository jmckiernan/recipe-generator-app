// What you save stays saved: reloads right after a change, the first launch's recipe-bank
// download running at the same time, and the app open in two tabs (only one tab can hold
// the on-device database on the web; the other pauses and can take it back).

import { bug, expect, test } from '../support/fixtures';

test.describe('saving', () => {
  test('food added just before a reload is still there @es', async ({ app }) => {
    await app.start('/fridge');
    await app.addFood('chicken, rice');
    await app.reload();
    await expect(app.foodRows()).toHaveCount(2);
  });

  test('food added while the first launch is still saving the recipe bank survives a reload', async ({ app, page, control, t }) => {
    // E2E-045: the food's INSERTs run inside the recipe bank's open transaction (one
    // connection on the web; withTransactionAsync isn't exclusive) and are rolled back with
    // it when the page goes away before COMMIT. A big bank makes that window wide; with the
    // normal one it's ~25% of quick reloads after the first launch.
    bug('E2E-045');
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
  test('a second tab asks before taking over, and each tab can take the data back', async ({ app, page, context, t }) => {
    await app.start('/fridge');
    await app.addFood('chicken, rice');

    const second = await context.newPage();
    await second.goto('/fridge');
    await expect(second.getByText(t('account.tabs.elsewhereTitle'))).toBeVisible();
    await second.getByRole('button', { name: t('account.tabs.useHere') }).click();
    await expect(second.getByRole('button', { name: /^rice · / })).toBeVisible();
    // The first tab pauses instead of writing over the second.
    await expect(page.getByText(t('account.tabs.movedTitle'))).toBeVisible();

    await second.getByPlaceholder(t('food.fridge.addPlaceholder')).fill('milk');
    await second.getByRole('button', { name: t('common.add'), exact: true }).first().click();
    await expect(second.getByRole('button', { name: /^milk · / })).toBeVisible();

    await page.getByRole('button', { name: t('account.tabs.useHere') }).click();
    await expect(page.getByRole('button', { name: /^milk · / })).toBeVisible();
    await expect(app.foodRows()).toHaveCount(3);
    await expect(second.getByText(t('account.tabs.movedTitle'))).toBeVisible();
  });
});
