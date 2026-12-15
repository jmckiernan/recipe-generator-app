// No connection. FridgeChef keeps your kitchen on the device, so everything but AI and
// household sync should keep working offline; what you change offline should reach the
// household once the connection is back.
//
// context.setOffline() cuts the browser off from the local fakes too, so requests the app
// makes meanwhile (the recipe bank check, sync, realtime) fail: those are allowed here.

import { bug, expect, test } from '../support/fixtures';
import { escape, type App } from '../support/app';
import { titlesShown } from '../support/recipes';

const OFFLINE = /net::ERR_INTERNET_DISCONNECTED|WebSocket connection to 'ws:\/\/localhost:8101\/realtime/;

/** The sidebar's household line: "Synced · 2 members", "Offline: changes saved here · 2 members". */
const status = (app: App, key: 'nav.sidebar.synced' | 'nav.sidebar.offlineSaved') =>
  app.page.getByText(new RegExp(`^${escape(app.t(key))} · `)).filter({ visible: true });

/**
 * Back to the tab screens with the browser's Back: offline, the tab bar is the only way
 * around (App.nav loads the address instead when a pushed screen hides the tab bar).
 */
async function backToTabs(app: App) {
  if (app.wide) return;
  const tabs = app.page.getByRole('tab').first();
  for (let i = 0; i < 4 && !(await tabs.isVisible()); i++) {
    await app.page.goBack();
    await tabs.waitFor({ state: 'visible', timeout: 2_000 }).catch(() => undefined);
  }
}

test.describe('offline', () => {
  test('My Food, Tonight, search, a recipe and the list work with no connection; AI ideas say they can\'t reach the AI @desktop', async ({ app, page, t, allow }) => {
    allow(OFFLINE);
    await app.start();
    await page.context().setOffline(true);

    await app.addFood('chicken, rice, onion');
    await expect(app.foodRows().filter({ hasText: /^rice · / })).toHaveCount(1);

    await app.nav('tonight');
    await expect.poll(async () => (await titlesShown(page)).length, 'Tonight suggests dinners').toBeGreaterThan(0);

    const box = page.getByPlaceholder(t('library.search.placeholderShort'));
    await box.fill('roasted broccoli');
    await box.press('Enter');
    await expect(page).toHaveURL(/\/collections\?q=roasted/);
    const result = page.getByText('Roasted broccoli with parmesan', { exact: true }).filter({ visible: true }).first();
    await result.click();
    await expect(page).toHaveURL(/\/recipe\/roasted-broccoli-parm/);
    await page.getByRole('button', { name: /^Add 2 missing to shopping list$/ }).click();
    await backToTabs(app);
    await app.nav('list');
    await expect(page.getByText('broccoli', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('parmesan', { exact: true }).first()).toBeVisible();

    // AI needs the connection: it says so, and nothing raw reaches the screen.
    await app.nav('tonight');
    await page.getByRole('button', { name: t('tonight.results.getFreshIdeas'), exact: true }).first().click();
    await expect(page.getByText(t('lang.ai.unreachable')).first()).toBeVisible();

    // Back online, everything is still there after a reload.
    await page.context().setOffline(false);
    await app.reload();
    await app.nav('food');
    await expect(app.foodRows().filter({ hasText: /^rice · / })).toHaveCount(1);
    await app.nav('list');
    await expect(page.getByText('parmesan', { exact: true }).first()).toBeVisible();
  });

  /** Two phones in one household; the first adds `food` with no connection, then reconnects. */
  async function addedOffline(app: App, newDevice: () => Promise<App>, food: string) {
    await app.injectSession('owner@example.com');
    await app.start();
    await app.createHousehold('Maple St');
    const code = await app.inviteCode();
    const other = await newDevice();
    await other.injectSession('member@example.com');
    await other.start();
    await other.joinHousehold(code);
    await other.nav('food');
    await app.nav('food');
    await app.page.waitForLoadState('networkidle');

    await app.page.context().setOffline(true);
    // Wait until the upload has really been tried and failed, not just scheduled.
    const failed = app.page.waitForEvent('requestfailed', (r) => r.method() === 'POST' && r.url().includes(':8101/rest/v1/items'));
    await app.addFood(food);
    await failed;
    if (app.wide) await expect(status(app, 'nav.sidebar.offlineSaved')).toBeVisible();
    await app.page.context().setOffline(false);
    return other;
  }

  test('in a household, food added offline reaches the other phone once the connection is back @desktop', async ({ app, newDevice, allow }) => {
    // E2E-054: nothing retries the upload when the connection comes back; it waits for the
    // next change on this phone (or the app coming back to the front).
    bug('E2E-054');
    allow(OFFLINE);
    const other = await addedOffline(app, newDevice, '3 leeks');
    await expect(other.page.getByRole('button', { name: /^leek · 3/ })).toBeVisible({ timeout: 15_000 });
    if (app.wide) await expect(status(app, 'nav.sidebar.synced')).toBeVisible();
  });

  test('food added offline in a household isn\'t lost: the next change uploads it too @desktop', async ({ app, newDevice, allow }) => {
    allow(OFFLINE);
    const other = await addedOffline(app, newDevice, '3 leeks');
    await app.addFood('kale');
    await expect(other.page.getByRole('button', { name: /^leek · 3/ })).toBeVisible({ timeout: 20_000 });
    await expect(other.page.getByRole('button', { name: /^kale · / })).toBeVisible();
    if (app.wide) await expect(status(app, 'nav.sidebar.synced')).toBeVisible();
  });
});
