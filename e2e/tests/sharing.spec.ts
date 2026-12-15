// Share buttons: on a browser without the Web Share API (most desktop browsers, and this
// headless Chromium) lists are copied instead, and the screen says so. Recipes open
// FridgeChef's own share menu (components/ShareMenu).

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

// The recipe page's Share opens FridgeChef's own share menu, not the browser's share sheet.
test.describe('share menu', () => {
  test.beforeEach(async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  });

  test('a bank recipe shares its public page: copy the link or post it @desktop', async ({ app, page, t, control }) => {
    const [row] = (await control.rows('recipe_bank')).filter((r) => r.status === 'published');
    const id = String(row.id);
    const link = `http://localhost:8100/r/${id}`;
    await app.start(`/recipe/${id}`);
    await app.button(t('plan.recipe.share')).click();
    const menu = page.getByTestId('share-menu');
    await expect(menu.getByText(t('account.shareMenu.recipeTitle'), { exact: true })).toBeVisible();
    await expect(page.getByTestId('share-menu-preview')).toHaveText(`localhost:8100/r/${id}`);
    // Messages only shows where sms: links work (phones and Macs), and More only where the
    // browser has a share sheet: neither on this headless Linux Chromium.
    for (const tile of ['whatsapp', 'email', 'facebook', 'pinterest', 'x']) await expect(page.getByTestId(`share-${tile}`)).toBeVisible();
    await expect(page.getByTestId('share-messages')).toHaveCount(0);
    await expect(page.getByTestId('share-more')).toHaveCount(0);

    await menu.getByRole('button', { name: t('account.shareMenu.copyLink') }).click();
    await expect(menu.getByText(`✓ ${t('account.shareMenu.copied')}`)).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);

    // Facebook opens its share page in a new tab, with the recipe's link, and the menu closes.
    const popup = page.waitForEvent('popup');
    await page.getByTestId('share-facebook').click();
    const tab = await popup;
    expect(new URL(tab.url()).searchParams.get('u')).toBe(link);
    await expect(menu).toBeHidden();
  });

  test('a built-in recipe goes as text, and Escape closes the menu', async ({ app, page, t }) => {
    await app.start('/recipe/grilled-cheese');
    await app.button(t('plan.recipe.share')).click();
    const menu = page.getByTestId('share-menu');
    await expect(menu).toBeVisible();
    // No link of its own, so no social sites; it isn't only on this device, so no note saying so.
    await expect(page.getByTestId('share-facebook')).toHaveCount(0);
    await expect(page.getByTestId('share-whatsapp')).toBeVisible();
    await expect(menu.getByText(t('account.shareMenu.textNote'))).toHaveCount(0);
    await menu.getByRole('button', { name: t('account.shareMenu.copyText') }).click();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied).toContain(t('account.shareText.ingredients'));
    expect(copied).toContain('/recipe/grilled-cheese');
    // react-native-web takes Escape once the dialog has faded in (it's then role="dialog").
    await expect(page.getByRole('dialog')).toContainText(t('account.shareMenu.recipeTitle'));
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  });
});
