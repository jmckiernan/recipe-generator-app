// Meal prep plans its dishes from the Meal prep collection: the page says so, the
// collection is on the page (search to add any recipe, tap one to take it out), a planned
// dish can be taken out (and put back), and the collection is on Collections too, where
// recipes can be added and taken out but it can't be renamed or deleted.

import { expect, test } from '../support/fixtures';
import { escape } from '../support/app';

/** The app picks it: chicken and rice keeps and reheats. */
const PICKED = 'Garlic chicken and rice';
/** Not one of the app's picks: prawns don't reheat well. */
const ADDED = 'Lemon prawn orzo';

test.describe('meal prep and its collection', () => {
  test('the plan comes from the collection; search and add there, take a dish out and undo @es @desktop', async ({ app, page, t }) => {
    await app.start();
    await app.addFood('chicken, rice, garlic, onions, carrots, black beans, ground beef, tomatoes');
    await app.open('/meal-prep');
    await expect(page.getByText(t('plan.mealPrep.fromCollection'))).toBeVisible();
    const card = page.getByTestId('meal-prep-collection');
    await expect(card.getByText(t('plan.mealPrep.nothingAdded'))).toBeVisible();

    // Take the first planned dish out: the plan picks another, and Undo puts it back.
    const [pre, post] = t('plan.mealPrep.takeOutLabel', { title: '\u0000' }).split('\u0000');
    const firstX = app.button(new RegExp(`^${escape(pre)}.+${escape(post)}$`), false).first();
    const label = (await firstX.getAttribute('aria-label'))!;
    const dish = label.slice(pre.length, label.length - post.length);
    await firstX.click();
    await expect(page.getByText(t('plan.mealPrep.tookOut', { title: dish }))).toBeVisible();
    await expect(app.button(t('plan.mealPrep.takeOutLabel', { title: dish }))).toHaveCount(0);
    // It's listed as taken out, a tap from going back.
    await expect(card.getByText(t('plan.mealPrep.takenOut', { count: 1 }))).toBeVisible();
    await app.button(t('common.undo')).click();
    await expect(app.button(t('plan.mealPrep.takeOutLabel', { title: dish }))).toBeVisible();
    await expect(card.getByText(t('plan.mealPrep.takenOut', { count: 1 }))).toHaveCount(0);

    // Search: one of the app's picks is already in; anything else can be added.
    const search = page.getByPlaceholder(t('plan.mealPrep.searchToAdd'));
    await search.fill('garlic chicken');
    await expect(app.button(t('library.myCollections.removeAddedLabel', { title: PICKED }))).toBeVisible();
    await search.fill('prawn orzo');
    await app.button(t('library.myCollections.addLabel', { title: ADDED })).click();
    await expect(app.button(t('library.myCollections.removeAddedLabel', { title: ADDED }))).toBeVisible();
    await search.fill('');
    await expect(card.getByText(t('plan.mealPrep.addedByYou', { count: 1 }))).toBeVisible();
    await expect(card.getByText(ADDED, { exact: true })).toBeVisible();

    // Kept after a reload, and on Collections: yours first, no rename or delete.
    await app.reload();
    await app.open('/meal-prep');
    await expect(page.getByTestId('meal-prep-collection').getByText(ADDED, { exact: true })).toBeVisible();
    await page.getByTestId('meal-prep-collection').getByRole('link', { name: /›$/ }).click();
    await expect(page).toHaveURL(/\/collections\?c=meal-prep/);
    await expect(page.getByRole('link', { name: new RegExp(escape(ADDED)) }).first()).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(escape(PICKED)) }).first()).toBeVisible();
    for (const key of ['common.edit', 'library.myCollections.deleteCollection'] as const) await expect(app.button(t(key))).toHaveCount(0);
    await expect(app.button(t('library.myCollections.addRecipes'))).toBeVisible();

    // Take the one you added out here; Plan a prep day goes back to Meal prep.
    await app.button(t('library.myCollections.removeLabel', { title: ADDED })).click();
    await expect(page.getByRole('link', { name: new RegExp(escape(ADDED)) })).toHaveCount(0);
    await app.button(t('library.mealPrepCollection.planIt')).click();
    await expect(page).toHaveURL(/\/meal-prep$/);
    // A new Meal prep screen on top of the one you came from (still there for Back).
    await expect(page.getByTestId('meal-prep-collection').getByText(t('plan.mealPrep.nothingAdded')).filter({ visible: true })).toBeVisible();
  });

  test('on Collections it leads yours, and a recipe page can put a dish in it', async ({ app, page, t }) => {
    await app.start('/collections');
    const title = t('library.mealPrepCollection.title');
    await expect(page.getByText(`🥡 ${title}`, { exact: true })).toBeVisible();
    // Nothing of your own yet: the invitation to make one is still there.
    await expect(page.getByText(t('library.myCollections.emptyTitle'), { exact: true })).toBeVisible();

    await app.open('/recipe/bank-prawn-orzo');
    await app.button(t('library.myCollections.addToCollection')).click();
    await app.button(`🥡 ${title}`).click();
    await expect(page.getByText(t('library.myCollections.addedTo', { name: title }))).toBeVisible();
    await expect(app.button(t('library.myCollections.inCollections', { count: 1 }))).toBeVisible();
    await app.open('/collections?c=meal-prep');
    await expect(page.getByRole('link', { name: new RegExp(escape(ADDED)) }).first()).toBeVisible();
  });
});
