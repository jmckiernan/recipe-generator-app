// Share buttons on a browser without the Web Share API (most desktop browsers, and this
// headless Chromium): the text is copied instead, and the screen says so.

import { expect, test } from '../support/fixtures';

test.describe('sharing without the Web Share API', () => {
  test.beforeEach(async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test("Share what's in my kitchen copies the list @desktop", async ({ app, page, t }) => {
    await app.start();
    await app.addFood('milk, eggs');
    await app.button(t('food.fridge.share')).click();
    await expect(page.getByText(t('food.fridge.shareCopied'), { exact: true })).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(t('food.fridge.shareHeader'));
    expect(copied).toMatch(/milk/i);
  });

  test('Share on the shopping list copies the list @desktop', async ({ app, page, t }) => {
    await app.start();
    await app.nav('list');
    await page.getByPlaceholder(t('food.list.addPlaceholder')).fill('lemons');
    await app.button(t('common.add')).first().click();
    await app.button(t('food.delivery.sendTo')).click();
    await app.button(t('food.delivery.share')).click();
    await expect(page.getByText(t('food.delivery.copied'), { exact: true })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toMatch(/lemon/i);
  });
});
