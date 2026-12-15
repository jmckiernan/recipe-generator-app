// Collections you make yourself, on Collections: make one, add recipes from search and
// from other collections, take one out (and undo), rename, write a recipe into it, AI
// ideas that fit it, "Add to collection" on a recipe, and delete it. The built-in
// collections can't be changed. Meal prep, yours from the start, is in meal-prep.spec.ts.

import { expect, test } from '../support/fixtures';
import { escape, type App } from '../support/app';

const DISH = 'Garlic chicken and rice';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** Make a collection from the Collections overview; it opens on "Add recipes". */
async function newCollection(app: App, name: string) {
  const { page, t } = app;
  await app.button(t('library.myCollections.newCollection')).first().click();
  await page.getByLabel(t('library.myCollections.name'), { exact: true }).fill(name);
  await app.button(t('library.myCollections.create')).click();
  await expect(page).toHaveURL(new RegExp(`c=${UUID}`));
  await expect(app.button(t('library.myCollections.pickerTitle')).or(page.getByText(t('library.myCollections.pickerTitle'), { exact: true })).first()).toBeVisible();
}

/** The ✕ on a recipe in one of your collections. */
const removeButton = (app: App, title: string) => app.button(app.t('library.myCollections.removeLabel', { title }));

test.describe('your own collections', () => {
  test('make one, add from search, take one out and undo, rename, delete @es @desktop', async ({ app, page, t, watch }) => {
    await app.start('/collections');
    // Nothing of yours yet: the invitation, and the ready-made ones below it.
    await expect(page.getByText(t('library.myCollections.emptyTitle'), { exact: true })).toBeVisible();
    await expect(page.getByText(t('library.myCollections.readyMadeTitle'), { exact: true })).toBeVisible();

    await newCollection(app, 'Sunday dinners');
    await page.getByPlaceholder(t('library.myCollections.pickerSearch')).fill('garlic chicken');
    await app.button(t('library.myCollections.addLabel', { title: DISH })).click();
    await expect(app.button(t('library.myCollections.removeAddedLabel', { title: DISH }))).toBeVisible();
    await app.button(t('common.done')).click();
    await expect(page.getByRole('link', { name: new RegExp(escape(DISH)) })).toBeVisible();
    await expect(page.getByText(new RegExp(`${escape(t('library.myCollections.yourCollection'))} · ${escape(t('common.recipes', { count: 1 }))}`))).toBeVisible();

    // Take it out, then undo.
    await removeButton(app, DISH).click();
    await expect(page.getByText(t('library.myCollections.empty'))).toBeVisible();
    await app.button(t('common.undo')).click();
    await expect(page.getByRole('link', { name: new RegExp(escape(DISH)) })).toBeVisible();

    // Rename it and change the icon.
    await app.button(t('common.edit')).click();
    const name = page.getByLabel(t('library.myCollections.name'), { exact: true });
    await name.fill('Sunday suppers');
    await app.button(t('library.myCollections.iconLabel', { icon: '🎉' })).click();
    await app.button(t('common.save')).click();
    await expect(page.getByText('🎉 Sunday suppers', { exact: true }).filter({ visible: true }).first()).toBeVisible();

    // It's kept: still there after a reload, on the overview with its recipe.
    await app.reload();
    await app.open('/collections');
    await expect(page.getByText('🎉 Sunday suppers', { exact: true })).toBeVisible();
    await expect(page.getByText(t('library.myCollections.emptyTitle'), { exact: true })).toHaveCount(0);
    await page.getByRole('link', { name: t('library.collectionsScreen.seeAllLabel', { title: 'Sunday suppers' }) }).click();

    // Delete: asked first, then gone; the recipe itself is still there.
    await app.button(t('library.myCollections.deleteCollection')).click();
    await expect(page).toHaveURL(/\/collections$/);
    expect(watch.dialogs.some((d) => d.includes(t('library.myCollections.deleteTitle', { name: 'Sunday suppers' })))).toBe(true);
    await expect(page.getByText(t('library.myCollections.emptyTitle'), { exact: true }).filter({ visible: true })).toBeVisible();
    await page.getByPlaceholder(t('library.search.placeholder')).filter({ visible: true }).fill('garlic chicken');
    await expect(page.getByRole('link', { name: new RegExp(escape(DISH)) }).filter({ visible: true }).first()).toBeVisible();
  });

  test('add from another collection; a built-in one has nothing to change', async ({ app, page, t }) => {
    await app.start('/collections');
    await newCollection(app, 'Quick ones');
    const weeknight = t('library.collections.rules.weeknight20.title');
    await app.button(new RegExp(`${escape(weeknight)}$`), false).first().click();
    const first = page.getByTestId('pick-row').first();
    const label = (await first.getAttribute('aria-label'))!;
    expect(label.startsWith(t('library.myCollections.addLabel', { title: '' }))).toBe(true);
    const title = label.slice(t('library.myCollections.addLabel', { title: '' }).length);
    await first.click();
    await app.button(t('common.done')).click();
    await expect(removeButton(app, title)).toBeVisible();

    // The built-in collection it came from: no add, edit, delete or ✕.
    await app.open('/collections?c=weeknight-20');
    await expect(page.getByRole('link', { name: new RegExp(escape(title)) }).first()).toBeVisible();
    for (const key of ['library.myCollections.addRecipes', 'library.myCollections.deleteCollection', 'common.edit'] as const) {
      await expect(app.button(t(key))).toHaveCount(0);
    }
    await expect(removeButton(app, title)).toHaveCount(0);
  });

  test('"Add to collection" on a recipe: make one there, then take it out @desktop', async ({ app, page, t }) => {
    await app.start('/collections');
    await page.getByPlaceholder(t('library.search.placeholder')).fill('garlic chicken');
    await page.getByRole('link', { name: new RegExp(escape(DISH)) }).first().click();
    // Chicken and rice keeps and reheats, so it's already in Meal prep (the app's pick).
    await app.button(t('library.myCollections.inCollections', { count: 1 })).click();
    await expect(app.button(`🥡 ${t('library.mealPrepCollection.title')} ✓`)).toBeVisible();
    await page.getByPlaceholder(t('library.myCollections.newNamePlaceholder')).fill('Party food');
    await app.button(t('library.myCollections.createAndAdd')).click();
    await expect(page.getByText(t('library.myCollections.addedTo', { name: 'Party food' }))).toBeVisible();
    await expect(app.button(t('library.myCollections.inCollections', { count: 2 }))).toBeVisible();

    await app.open('/collections');
    await expect(page.getByText(`${'⭐'} Party food`, { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(escape(DISH)) }).first()).toBeVisible();

    // Take it out from the recipe's page.
    await page.getByRole('link', { name: new RegExp(escape(DISH)) }).first().click();
    await app.button(t('library.myCollections.inCollections', { count: 2 })).click();
    await app.button(/Party food ✓$/, false).click();
    await expect(page.getByText(t('library.myCollections.removedFrom', { name: 'Party food' }))).toBeVisible();
    await expect(app.button(t('library.myCollections.inCollections', { count: 1 }))).toBeVisible();
  });

  test('write a recipe into a collection: it goes there, not to Want to cook', async ({ app, page, t }) => {
    await app.start('/collections');
    await newCollection(app, 'Grandma’s recipes');
    await app.button(t('library.myCollections.writeRecipe')).click();
    await expect(page).toHaveURL(new RegExp(`/new-recipe\\?collection=${UUID}`));
    await expect(app.button(new RegExp(`Grandma’s recipes ✓$`), false)).toBeVisible();
    await expect(app.button(t('library.newRecipe.wantOff'))).toBeVisible();
    await page.getByPlaceholder(t('library.newRecipe.namePlaceholder')).fill('Grandma’s apple cake');
    await app.button(t('common.save')).click();
    await expect(page.getByText('Grandma’s apple cake', { exact: true }).filter({ visible: true }).first()).toBeVisible();
    await expect(app.button(t('library.myCollections.inCollections', { count: 1 }))).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('link', { name: /Grandma’s apple cake/ })).toBeVisible();
  });

  test('ideas with AI fit the collection; one added is saved and stays', async ({ app, page, t, control }) => {
    await app.injectSession('cook@example.com');
    const idea = (title: string) => ({
      title,
      minutes: 25,
      kind: 'recipe',
      cuisine: 'italian',
      tags: ['dinner'],
      ingredients: [{ name: 'pasta', use: 'all', optional: false, amount: '8 oz' }],
      steps: ['Cook.'],
      why: 'Cozy.',
      servings: 2,
      nutrition: { kcal: 500, protein: 20, carbs: 70, fat: 12 },
      copycat: null,
    });
    await control.ai('recipes', [{ json: { recipes: [idea('E2E Sunday ragu'), idea('E2E baked ziti')], tryNext: [] } }]);
    await app.start('/collections');
    await newCollection(app, 'Sunday dinners');
    await app.button(t('common.done')).click();
    await app.button(t('library.myCollections.aiIdeas')).click();
    await page.getByPlaceholder(t('library.myCollections.aiPlaceholder')).fill('no pork');
    await app.button(t('library.myCollections.aiGet')).click();
    await expect(page.getByRole('link', { name: 'E2E Sunday ragu' })).toBeVisible();
    const [call] = await control.aiCalls();
    expect(call.prompt).toContain('collection called "Sunday dinners"');
    expect(call.prompt).toContain('no pork');

    await app.button(t('library.myCollections.aiAdd')).first().click();
    await expect(app.button(t('library.myCollections.added')).first()).toBeVisible();
    await app.button(t('common.done')).click();
    await expect(removeButton(app, 'E2E Sunday ragu')).toBeVisible();
    await expect(removeButton(app, 'E2E baked ziti')).toHaveCount(0);

    // Saved for real: there after a reload, and in My recipes.
    await app.reload();
    await expect(removeButton(app, 'E2E Sunday ragu')).toBeVisible();
    await app.open('/recipes');
    await expect(page.getByRole('link', { name: /E2E Sunday ragu/ }).first()).toBeVisible();
  });
});
