// Week plan: dinners only and the daytime plans (breakfast and lunch too, leftovers for
// lunch), swap, skip, night off, re-plan, the shopping list, reloads, days passing, and who's
// cooking shared across a household. The browser's clock is fixed at Wednesday 2027-03-10,
// 10:00 in New York, so the days are known (and the week crosses the start of daylight time).

import type { Page } from '@playwright/test';
import { expect, test } from '../support/fixtures';
import { LIVE, type App } from '../support/app';

const KITCHEN =
  'milk, cheese, butter, 6 eggs, bread, pasta, chicken, rice, 2 onions, garlic, spinach, 3 tomatoes, black beans, tortillas, oats, banana, yogurt, ground beef, lettuce, potatoes';
const NOW = new Date('2027-03-10T15:00:00Z');
const LATER_DAYS = ['Fri 3/12', 'Sat 3/13', 'Sun 3/14', 'Mon 3/15', 'Tue 3/16'];

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
});

/** A day's card: the innermost block holding the day's label and a Swap button. */
function day(page: Page, label: string) {
  return page
    .locator('div')
    .filter({ has: page.getByText(label, { exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Swap', exact: true }) })
    .last();
}

/** One meal of a day card: from its heading ("Lunch") to the next one. */
function meal(page: Page, label: string, which: 'Breakfast' | 'Lunch' | 'Dinner') {
  return day(page, label)
    .locator('div')
    .filter({ has: page.getByText(which, { exact: true }) })
    .filter({ has: page.getByRole('button', { name: 'Swap', exact: true }) })
    .last();
}

/** The recipe titles of the plan, in order (not Tonight's, still in the page behind it). */
async function planTitles(page: Page) {
  return page.getByRole('link').filter({ hasNot: page.getByRole('img') }).and(page.locator(LIVE)).allInnerTexts();
}

async function startWithFood(app: App) {
  await app.start();
  await app.addFood(KITCHEN);
  await app.nav('plan');
}

async function makePlan(page: Page, t: App['t']) {
  await page.getByRole('button', { name: t('plan.week.planMyWeek') }).click();
  await expect(page.getByRole('button', { name: t('plan.week.replan') })).toBeVisible({ timeout: 20_000 });
}

// Tonight has Breakfast, Lunch and Dinner chips too, on its screen behind this one.
const chip = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).and(page.locator(LIVE));

test.describe('week plan', () => {
  test('Plan my week waits for food, and says so @es @desktop', async ({ app, page, t }) => {
    await app.start('/plan');
    await expect(page.getByText(t('plan.week.addFoodFirst'))).toBeVisible();
    await expect(page.getByRole('button', { name: t('plan.week.planMyWeek') })).toBeDisabled();
    await app.addFood('chicken, rice');
    await app.nav('plan');
    await expect(page.getByRole('button', { name: t('plan.week.planMyWeek') })).toBeEnabled();
    await expect(page.getByText(t('plan.week.addFoodFirst'))).toBeHidden();
  });

  test('dinners: one a night for 7 nights from tonight, kept after a reload @desktop', async ({ app, page, t }) => {
    await startWithFood(app);
    await expect(page.getByText(t('plan.week.startHeading'))).toBeVisible();
    await makePlan(page, t);
    for (const label of ['Tonight', 'Tomorrow', ...LATER_DAYS]) {
      await expect(day(page, label).getByRole('link')).toHaveCount(1);
    }
    // Dinner only: no breakfast or lunch, and no Skip (that's for daytime meals).
    await expect(day(page, 'Tonight').getByText(/^(Breakfast|Lunch)$/)).toHaveCount(0);
    await expect(day(page, 'Tonight').getByRole('button', { name: t('plan.week.skipMeal'), exact: true })).toHaveCount(0);
    const before = await planTitles(page);
    await app.reload();
    await expect(day(page, 'Tonight').getByRole('link')).toHaveCount(1);
    expect(await planTitles(page)).toEqual(before);
  });

  test('the last meal left on stays on, and leftovers for lunch needs both lunch and dinner', async ({ app, page, t }) => {
    await startWithFood(app);
    const leftovers = chip(page, t('plan.week.leftoverLunch'));
    // Dinner is the only meal: pressing it keeps it.
    await chip(page, 'Dinner').click();
    await expect(page.getByText(t('plan.week.startHeading'))).toBeVisible();
    await chip(page, 'Lunch').click();
    await expect(page.getByText(/^Picks lunch and dinner for each of the next 7 days/)).toBeVisible();
    await expect(leftovers).toBeVisible();
    await chip(page, 'Dinner').click();
    await expect(page.getByText(/^Picks lunch for each of the next 7 days/)).toBeVisible();
    await expect(leftovers).toBeHidden();
    // Lunch is the last one now.
    await chip(page, 'Lunch').click();
    await expect(page.getByText(/^Picks lunch for each of the next 7 days/)).toBeVisible();
    await chip(page, 'Breakfast').click();
    await expect(page.getByText(/^Picks breakfast and lunch for each of the next 7 days/)).toBeVisible();
    await expect(page.getByText('Breakfasts take up to 25 minutes and lunches up to 30.')).toBeVisible();
    await makePlan(page, t);
    await expect(meal(page, 'Today', 'Breakfast').getByRole('link')).toHaveCount(1);
    await expect(meal(page, 'Today', 'Lunch').getByRole('link')).toHaveCount(1);
    await expect(chip(page, t('plan.week.nightOff'))).toHaveCount(0);
  });

  test('breakfast, lunch and dinner with leftovers: dinner is cooked double and is the next lunch', async ({ app, page, t }) => {
    await startWithFood(app);
    await chip(page, 'Breakfast').click();
    await chip(page, 'Lunch').click();
    await expect(page.getByText(/^Picks breakfast, lunch and dinner for each of the next 7 days/)).toBeVisible();
    await chip(page, t('plan.week.leftoverLunch')).click();
    await makePlan(page, t);

    const labels = ['Today', 'Tomorrow', ...LATER_DAYS];
    let leftoverLunches = 0;
    for (let i = 1; i < labels.length; i++) {
      const lunch = meal(page, labels[i], 'Lunch');
      const text = await lunch.innerText();
      const m = /Leftovers: (.+)/.exec(text);
      if (!m) continue;
      leftoverLunches++;
      // The night before is that dish, cooked double.
      const dinner = meal(page, labels[i - 1], 'Dinner');
      await expect(dinner.getByRole('link', { name: m[1].trim(), exact: true })).toBeVisible();
      await expect(dinner.getByText(t('plan.week.cookDouble'))).toBeVisible();
      await expect(lunch.getByText(t('plan.week.leftoversNote'))).toBeVisible();
    }
    expect(leftoverLunches, 'lunches that are last night\'s leftovers').toBeGreaterThan(0);
    // Today's lunch has no dinner before it, so it's cooked.
    await expect(meal(page, 'Today', 'Lunch').getByRole('link')).toHaveCount(1);

    const before = await day(page, 'Fri 3/12').innerText();
    await app.reload();
    await expect.poll(() => day(page, 'Fri 3/12').innerText()).toBe(before);
  });

  test('swap, skip, plan this meal, night off and plan this night; kept after a reload', async ({ app, page, t }) => {
    await startWithFood(app);
    await chip(page, 'Breakfast').click();
    await makePlan(page, t);

    // Swap today's breakfast: another one, or a note that nothing else fits.
    const breakfast = meal(page, 'Today', 'Breakfast');
    const first = await breakfast.getByRole('link').innerText();
    await breakfast.getByRole('button', { name: t('plan.week.swap'), exact: true }).click();
    await expect(breakfast.getByRole('link').filter({ hasNotText: first }).or(page.getByText(t('plan.week.noOtherBreakfast')))).toBeVisible();

    // Skip tomorrow's breakfast, and take Friday night off.
    await meal(page, 'Tomorrow', 'Breakfast').getByRole('button', { name: t('plan.week.skipMeal'), exact: true }).click();
    await expect(day(page, 'Tomorrow').getByText(t('plan.week.mealSkipped'), { exact: true })).toBeVisible();
    await meal(page, 'Fri 3/12', 'Dinner').getByRole('button', { name: t('plan.week.nightOff'), exact: true }).click();
    await expect(day(page, 'Fri 3/12').getByRole('button', { name: t('plan.week.planThisNight'), exact: true })).toBeVisible();

    await app.reload();
    await expect(day(page, 'Tomorrow').getByText(t('plan.week.mealSkipped'), { exact: true })).toBeVisible();
    await expect(day(page, 'Fri 3/12').getByRole('button', { name: t('plan.week.planThisNight'), exact: true })).toBeVisible();

    // And back on.
    await day(page, 'Tomorrow').getByRole('button', { name: t('plan.week.planThisMeal'), exact: true }).click();
    await expect(meal(page, 'Tomorrow', 'Breakfast').getByRole('link')).toHaveCount(1);
    await day(page, 'Fri 3/12').getByRole('button', { name: t('plan.week.planThisNight'), exact: true }).click();
    await expect(meal(page, 'Fri 3/12', 'Dinner').getByRole('link')).toHaveCount(1);
  });

  test('turning lunch off in a plan drops lunches and double batches; on again brings them back', async ({ app, page, t }) => {
    await startWithFood(app);
    await chip(page, 'Lunch').click();
    await chip(page, t('plan.week.leftoverLunch')).click();
    await makePlan(page, t);
    await expect(page.getByText(t('plan.week.cookDouble')).first()).toBeVisible();
    await chip(page, 'Lunch').click();
    // Dinner only again: the days are dinner cards ("Tonight"), with no lunch.
    await expect(day(page, 'Tonight').getByRole('link')).toHaveCount(1);
    await expect(day(page, 'Tonight').getByText(/^Lunch$/)).toHaveCount(0);
    await expect(page.getByText(t('plan.week.cookDouble'))).toHaveCount(0);
    await expect(chip(page, t('plan.week.leftoverLunch'))).toBeHidden();
    await chip(page, 'Lunch').click();
    await expect(page.getByText(t('plan.week.cookDouble')).first()).toBeVisible();
  });

  test('Re-plan the week starts over with the meals you had', async ({ app, page, t }) => {
    await startWithFood(app);
    await chip(page, 'Breakfast').click();
    await makePlan(page, t);
    await page.getByRole('button', { name: t('plan.week.replan') }).click();
    await expect(page.getByText(t('plan.week.startHeadingMeals'))).toBeVisible();
    await expect(page.getByText(/^Picks breakfast and dinner for each of the next 7 days/)).toBeVisible();
  });

  test('two days later the past days are gone; a week later it offers a new plan with the same meals', async ({ app, page, t }) => {
    await startWithFood(app);
    await chip(page, 'Breakfast').click();
    await makePlan(page, t);
    // Friday's meals, without the day's name.
    const meals = async (label: string) => (await day(page, label).innerText()).split('\n').slice(1).join('\n');
    const friday = await meals('Fri 3/12');

    await page.clock.setFixedTime(new Date('2027-03-12T15:00:00Z'));
    await app.reload();
    await expect.poll(() => meals('Today')).toBe(friday);
    await expect(page.getByText('Tue 3/16', { exact: true })).toBeVisible();
    await expect(page.getByText('Thu 3/11', { exact: true })).toHaveCount(0);

    await page.clock.setFixedTime(new Date('2027-03-18T15:00:00Z'));
    await app.reload();
    await expect(page.getByText(t('plan.week.startHeadingMeals'))).toBeVisible();
    await expect(page.getByText(/^Picks breakfast and dinner for each of the next 7 days/)).toBeVisible();
  });

  test('To buy this week goes on the shopping list once', async ({ app, page, t }) => {
    await app.start();
    await app.addFood('chicken, pasta, eggs');
    await app.nav('plan');
    await page.getByRole('button', { name: t('plan.shopping.upTo', { count: 3 }), exact: true }).click();
    await makePlan(page, t);
    await expect(page.getByText(t('plan.week.toBuy'))).toBeVisible();
    const items = (await page.getByText(t('plan.week.toBuy')).locator('xpath=following-sibling::*[1]').innerText()).split(', ');
    expect(items.length).toBeGreaterThan(0);
    await app.button(t('plan.shopping.addToList')).click();
    await expect(page.getByText(t('plan.shopping.added', { count: items.length }))).toBeVisible();
    await app.button(t('plan.shopping.addToList')).click();
    await expect(page.getByText(t('plan.shopping.already'))).toBeVisible();
    await app.nav('list');
    for (const item of items) await expect(page.getByText(item, { exact: true }).first()).toBeVisible();
  });
});

test.describe("who's cooking", () => {
  test('a person you cook for can be picked to cook, and the other member sees it', async ({ app, page, t, newDevice }) => {
    test.slow();
    await app.injectSession('owner@example.com');
    await app.start();
    await app.createHousehold('Maple St');
    const code = await app.inviteCode();
    await app.button(t('account.people.addPerson')).click();
    await page.getByPlaceholder(t('account.people.namePlaceholder')).fill('Mia');
    await app.button(t('common.add')).click();
    await expect(page.getByText(/^Mia · /)).toBeVisible();
    await app.addFood(KITCHEN);
    await app.nav('plan');
    await makePlan(page, t);

    const tonight = day(page, 'Tonight');
    await tonight.getByRole('button', { name: t('tonight.cook.cookAnyone') }).click();
    await tonight.getByRole('button', { name: 'Mia', exact: true }).click();
    await expect(tonight.getByRole('button', { name: t('tonight.cook.cookName', { name: 'Mia' }) })).toBeVisible();
    await app.reload();
    await expect(day(page, 'Tonight').getByRole('button', { name: t('tonight.cook.cookName', { name: 'Mia' }) })).toBeVisible();

    const other = await newDevice();
    await other.page.clock.setFixedTime(NOW);
    await other.injectSession('member@example.com');
    await other.start();
    await other.joinHousehold(code);
    await other.nav('food');
    await expect(other.page.getByRole('button', { name: /^chicken · / })).toBeVisible({ timeout: 20_000 });
    await other.nav('plan');
    await makePlan(other.page, t);
    await expect(day(other.page, 'Tonight').getByRole('button', { name: t('tonight.cook.cookName', { name: 'Mia' }) })).toBeVisible({ timeout: 20_000 });
  });
});
