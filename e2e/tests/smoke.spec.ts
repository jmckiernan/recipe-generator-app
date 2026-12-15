import { escape } from '../support/app';
import { expect, test } from '../support/fixtures';

test('first launch shows setup; skipping it lands on Tonight @desktop @es', async ({ app, page, t }) => {
  await app.open('/');
  await expect(page).toHaveURL(/\/setup$/);
  await expect(app.title(t('account.setup.title'))).toBeVisible();
  await app.skipSetupIfShown();
  await expect(page).toHaveURL(/\/$/);
});

test('a link opened on a first launch shows its page; the setup waits until you go to Tonight @es', async ({ app, page, t }) => {
  // A screen opened by a link has Tonight under it, for its back button. Was: Tonight opened
  // the first-launch setup over it, so a shared recipe or an invite was hidden at once.
  await app.open('/recipe/grilled-cheese');
  await expect(app.title(t('plan.recipe.titleQuick'))).toBeVisible();
  // Settled: the first launch has stored the recipe bank, and Tonight has loaded underneath.
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL(/\/recipe\/grilled-cheese$/);
  await expect(app.title(t('account.setup.title'))).toHaveCount(0);
  await app.link(new RegExp(`^${escape(t('nav.tabs.tonight'))}, back$`)).click();
  await expect(page).toHaveURL(/\/setup$/, { timeout: 30_000 });
  await expect(app.title(t('account.setup.title'))).toBeVisible();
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
