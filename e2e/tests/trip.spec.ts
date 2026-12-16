// Trip mode (going away): pick when you leave and how long, and food that won't last
// is sorted into what to freeze, what to cook then freeze, and what to give away.
// Recipes opens recipes that use a food; Freeze it moves it to the freezer; a saved trip shows on Tonight.

import { expect, test } from '../support/fixtures';

test.describe('going away', () => {
  test('sorts food that won’t last, freezes one, and saves the trip @es @desktop', async ({ app, page, t }) => {
    await app.start();
    // Estimated dates: chicken keeps 2 days, lettuce 5, mushrooms 7, rice for months.
    await app.addFood('chicken, lettuce, mushrooms, rice');
    await app.open('/trip');
    await expect(page.getByText(t('trip.intro'))).toBeVisible();

    // Leave today, 7 nights: food has to last 8 days.
    await app.button(t('trip.today')).click();
    for (let i = 0; i < 3; i++) await app.button('+').click();
    await expect(page.getByText(t('trip.nights', { count: 7 }))).toBeVisible();
    // The day you're back follows the nights, and picking it sets them.
    const back = page.getByLabel(t('trip.backDate'));
    const leave = await page.getByLabel(t('trip.leaveDate')).inputValue();
    const plus = (d: number) => new Date(new Date(`${leave}T12:00:00`).getTime() + d * 86_400_000).toLocaleDateString('en-CA');
    await expect(back).toHaveValue(plus(7));
    await back.fill(plus(9));
    await expect(page.getByText(t('trip.nights', { count: 9 }))).toBeVisible();
    await back.fill(plus(7));
    await expect(page.getByText(t('trip.nights', { count: 7 }))).toBeVisible();

    const group = (key: 'freeze' | 'cook' | 'giveAway' | 'fine') =>
      page.getByText(t(`trip.groups.${key}`), { exact: key !== 'fine' }).locator('xpath=..');
    await expect(group('freeze').getByText('chicken', { exact: true })).toBeVisible();
    await expect(group('freeze').getByText(t('trip.tips.wrapFlat'))).toBeVisible();
    await expect(group('cook').getByText(/mushroom/)).toBeVisible();
    await expect(group('giveAway').getByText('lettuce', { exact: true })).toBeVisible();
    await expect(page.getByText(t('trip.atRisk', { count: 3 }))).toBeVisible();

    // Freeze the chicken: it goes to the freezer, and off the list.
    await app.button(t('trip.freezeIt')).click();
    await expect(page.getByText(t('trip.frozen', { count: 1 }))).toBeVisible();
    await expect(page.getByText(t('trip.atRisk', { count: 2 }))).toBeVisible();

    // Lettuce doesn't freeze, but it can still go in a recipe before you leave.
    await group('giveAway').getByRole('link', { name: t('trip.recipes'), exact: true }).click();
    await expect(page).toHaveURL(/\/cook-with\?ids=\d+$/);
    await expect(page.getByText(t('library.cookWith.using'), { exact: true }).filter({ visible: true })).toBeVisible();
    await page.goBack();

    // Save it: Tonight shows the trip.
    await app.button(t('trip.save')).click();
    await expect(page.getByText(t('trip.saved'))).toBeVisible();
    await app.open('/');
    await expect(page.getByText(new RegExp(t('trip.upcoming', { date: '\u0000', count: 2 }).split('\u0000')[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
  });
});
