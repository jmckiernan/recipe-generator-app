import { expect, test } from '../support/fixtures';

test('first launch shows setup; skipping it lands on Tonight @desktop @es', async ({ app, page, t }) => {
  await app.open('/');
  await expect(page).toHaveURL(/\/setup$/);
  await expect(app.title(t('account.setup.title'))).toBeVisible();
  await app.skipSetupIfShown();
  await expect(page).toHaveURL(/\/$/);
});

test('quick add from the README fills My Food and survives a reload', async ({ app, page }) => {
  await app.start();
  await app.addFood('2 onions, milk, half a bag of spinach, a dozen eggs');
  const rows = app.foodRows();
  await expect(rows).toHaveCount(4);
  await expect(page.getByRole('button', { name: /^egg · 12 / })).toBeVisible();
  await expect(page.getByRole('button', { name: /^onion · 2 / })).toBeVisible();
  await expect(page.getByRole('button', { name: /^spinach · ½ / })).toBeVisible();
  await app.reload();
  await expect(app.foodRows()).toHaveCount(4);
});
