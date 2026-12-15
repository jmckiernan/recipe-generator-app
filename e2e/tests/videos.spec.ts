// Recipe videos: each search result says up front whether it has a written recipe, and
// a video without one offers AI to write a recipe for its dish, marked as AI-written and
// never as the creator's. YouTube is the fake in e2e/server/outside.ts: the third search
// result has no written recipe. The Claude API is the fake in e2e/server/anthropic.ts.

import { expect, test } from '../support/fixtures';

const EMAIL = 'cook@example.com';

test.describe('recipe videos', () => {
  test('results say which have a written recipe; AI writes one for a video without @desktop', async ({ app, page, t }) => {
    await app.injectSession(EMAIL);
    await app.start('/videos');
    await page.getByPlaceholder(t('library.videos.placeholderExample')).fill('noodles');
    await app.button(t('common.search')).click();

    // Two with the recipe in the description, one without: no "Get recipe" there.
    await expect(page.getByText(t('library.videos.hintWritten'))).toHaveCount(2);
    await expect(page.getByText(t('library.videos.hintNone'))).toHaveCount(1);
    await expect(app.button(t('library.videos.getRecipe'))).toHaveCount(2);

    // Write one: the dish starts as the title, and can be changed.
    await app.button(t('library.videos.writeWithAi')).click();
    const dish = page.getByLabel(t('library.importByLink.dish'));
    await expect(dish).toHaveValue('noodles video 3 & more');
    await dish.fill('Lobster mac and cheese');
    await app.button(t('library.importByLink.writeRecipe')).click();

    await expect(page.getByText('Lobster mac and cheese', { exact: true })).toBeVisible();
    await expect(page.getByText(t('library.importByLink.inspired'))).toBeVisible();
    await app.button(t('library.importByLink.save')).click();
    await expect(page).toHaveURL(/\/recipe\/yt-e2evid00003-ai$/);
    await expect(page.getByText(t('plan.recipe.inspired'))).toBeVisible();
  });

  test('"Get recipe" on a video with no written recipe offers AI right there', async ({ app, page, t }) => {
    await app.injectSession(EMAIL);
    await app.start('/videos');
    const link = page.getByPlaceholder('https://…');
    await link.fill('https://www.youtube.com/watch?v=e2eNoRecipe');
    await app.button(t('library.importByLink.import')).click();

    await expect(page.getByText(t('library.socialImport.noRecipeVideo'))).toBeVisible();
    await page.getByLabel(t('library.importByLink.dish')).fill('Garlic noodles');
    await app.button(t('library.importByLink.writeRecipe')).click();
    await expect(page.getByText('Garlic noodles', { exact: true })).toBeVisible();
    await expect(page.getByText(t('library.importByLink.inspired'))).toBeVisible();
  });
});
