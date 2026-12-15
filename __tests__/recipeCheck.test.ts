// Saved recipes are checked before the app uses them (src/domain/recipeCheck.ts):
// a household member's synced copy can't break a screen or open a link that isn't
// what it says, and a recipe that's already right comes back unchanged.

import { BUILTIN_RECIPES } from '../src/data/recipes';
import { BUILTIN_DRINKS } from '../src/data/drinks';
import { COCKTAILS } from '../src/data/cocktails';
import { STORE_MEALS } from '../src/data/storeMeals';
import { listSavedRecipes } from '../src/db/repo';
import { checkRecipe, videoLink, webLink } from '../src/domain/recipeCheck';
import { violatesAllergies } from '../src/domain/taste';
import { babyReviewTips } from '../src/domain/baby';
import type { Recipe } from '../src/domain/types';

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

const good: Recipe = {
  id: 'user-1',
  title: 'Peanut noodles',
  minutes: 20,
  kind: 'recipe',
  tags: ['quick'],
  ingredients: [
    { name: 'noodles', use: 'all', amount: '8 oz' },
    { name: 'peanut butter', use: 'some', optional: false, contains: ['peanut'] },
  ],
  steps: ['Boil the noodles.', 'Toss with the sauce.'],
  source: 'user',
  sourceUrl: 'https://www.example.com/peanut-noodles',
  servings: 2,
  video: {
    platform: 'youtube',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    creator: 'Cook',
    thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    recipeFrom: 'caption',
  },
};

describe('checkRecipe', () => {
  test('every recipe, drink and store meal in the app comes through unchanged', () => {
    for (const r of [...BUILTIN_RECIPES, ...BUILTIN_DRINKS, ...COCKTAILS, ...STORE_MEALS]) {
      expect(checkRecipe(clone(r))).toEqual(clone(r));
    }
  });

  test('a good saved recipe comes through unchanged', () => {
    expect(checkRecipe(clone(good))).toEqual(good);
  });

  test.each([
    ['not an object', 'recipe'],
    ['null', null],
    ['an array', [good]],
    ['no id', { ...good, id: undefined }],
    ['a blank id', { ...good, id: '  ' }],
    ['no title', { ...good, title: '' }],
    ['a number for a title', { ...good, title: 42 }],
    ['ingredients that are not a list', { ...good, ingredients: { name: 'peanut' } }],
    ['ingredients as text', { ...good, ingredients: 'peanuts' }],
  ])('%s is not a recipe', (_label, raw) => {
    expect(checkRecipe(raw)).toBeNull();
  });

  test('odd fields are fixed so no screen breaks on them', () => {
    const r = checkRecipe({
      ...good,
      minutes: 'soon',
      kind: 'magic',
      tags: ['quick', 3, null],
      steps: 'Boil.',
      servings: -2,
      source: 'evil',
      ingredients: [{ name: 'noodles', use: 'lots', amount: 3, contains: 'peanut' }, 'peanuts', { name: 7 }, { name: '  ' }, null],
      nutrition: { kcal: 'many' },
      copycat: { restaurant: 'X' },
      addOns: [{ name: 'egg', note: 'on top', product: { evil: true } }, { name: 'x' }],
      drink: { zeroProof: 'yes', method: 'teleport', glass: 'boot' },
    });
    expect(r).not.toBeNull();
    expect(r).toMatchObject({ minutes: 0, kind: 'recipe', tags: ['quick'], steps: [], source: 'user' });
    expect(r!.servings).toBeUndefined();
    expect(r!.ingredients).toEqual([{ name: 'noodles', use: 'some' }]);
    expect(r!.nutrition).toBeUndefined();
    expect(r!.copycat).toBeUndefined();
    expect(r!.addOns).toEqual([{ name: 'egg', note: 'on top' }]);
    expect(r!.drink).toEqual({ zeroProof: false, method: 'build' });
    // The allergy check works on it rather than throwing.
    expect(() => violatesAllergies(r!, ['peanut'])).not.toThrow();
  });

  test('links that are not web links, or video links to somewhere else, are dropped', () => {
    for (const sourceUrl of ['javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'intent://x#Intent;end', 'not a link']) {
      expect(checkRecipe({ ...good, sourceUrl })!.sourceUrl).toBeUndefined();
    }
    for (const url of ['https://evil.example/watch?v=dQw4w9WgXcQ', 'javascript:alert(1)', 'https://www.instagram.com/p/ABCDEFG/']) {
      expect(checkRecipe({ ...good, video: { ...good.video, url } })!.video).toBeUndefined();
    }
    expect(checkRecipe({ ...good, video: { ...good.video, platform: 'tiktok' } })!.video).toBeUndefined();
    expect(checkRecipe({ ...good, video: { ...good.video, thumbnail: 'javascript:alert(1)' } })!.video).toEqual({
      platform: 'youtube',
      url: good.video!.url,
      creator: 'Cook',
      recipeFrom: 'caption',
    });
    expect(checkRecipe({ ...good, video: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' })!.video).toBeUndefined();
    // AI wrote it for a video with no written recipe: it keeps saying so.
    expect(checkRecipe({ ...good, video: { ...good.video, recipeFrom: 'inspired' } })!.video?.recipeFrom).toBe('inspired');
  });
});

describe('the baby-friendly review on a synced recipe', () => {
  test('a good review comes through unchanged', () => {
    const baby = { ok: true, tips: ['Mash the rice.'], tipsEs: ['Haz puré el arroz.'] };
    expect(checkRecipe({ ...good, baby })!.baby).toEqual(baby);
    expect(checkRecipe({ ...good, baby: { ok: false } })!.baby).toEqual({ ok: false });
  });

  test('an odd one is fixed or dropped, and the tips screen reads it without breaking', () => {
    expect(checkRecipe({ ...good, baby: 'yes' })!.baby).toBeUndefined();
    expect(checkRecipe({ ...good, baby: { ok: 'yes', tips: ['x'] } })!.baby).toBeUndefined();
    const r = checkRecipe({ ...good, baby: { ok: true, tips: 'Mash it.', tipsEs: [3, 'Haz puré.'] } })!;
    expect(r.baby).toEqual({ ok: true, tipsEs: ['Haz puré.'] });
    expect(babyReviewTips(r, 'en')).toEqual([]);
    expect(babyReviewTips(r, 'es')).toEqual(['Haz puré.']);
  });
});

describe('webLink and videoLink', () => {
  test('only http and https links', () => {
    expect(webLink('https://example.com/a')).toBe('https://example.com/a');
    expect(webLink('http://example.com/a')).toBe('http://example.com/a');
    expect(webLink('javascript:alert(1)')).toBeUndefined();
    expect(webLink('mailto:a@example.com')).toBeUndefined();
    expect(webLink(undefined)).toBeUndefined();
    expect(webLink(42)).toBeUndefined();
  });

  test('a video link must be on the platform the recipe names', () => {
    expect(videoLink('youtube', 'https://youtu.be/dQw4w9WgXcQ')).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(videoLink('instagram', 'https://www.instagram.com/reel/ABCDEFG/')).toBe('https://www.instagram.com/reel/ABCDEFG/');
    expect(videoLink('youtube', 'https://www.instagram.com/reel/ABCDEFG/')).toBeUndefined();
    expect(videoLink('youtube', 'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')).toBeUndefined();
  });
});

describe('listSavedRecipes', () => {
  test('checks every saved row and skips the ones that are not recipes', async () => {
    const rows = [
      { json: JSON.stringify(good) },
      { json: '{not json' },
      { json: JSON.stringify({ ...good, id: 'user-2', ingredients: 'peanuts' }) },
      { json: JSON.stringify({ ...good, id: 'user-3', sourceUrl: 'javascript:alert(1)' }) },
      { json: 'null' },
    ];
    const db = { getAllAsync: async () => rows } as unknown as Parameters<typeof listSavedRecipes>[0];
    const saved = await listSavedRecipes(db);
    expect(saved.map((r) => r.id)).toEqual(['user-1', 'user-3']);
    expect(saved[0]).toEqual(good);
    expect(saved[1].sourceUrl).toBeUndefined();
  });
});
