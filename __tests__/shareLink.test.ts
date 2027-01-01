// domain/shareLink.ts: what the recipe page's Share button sends.

import { DEFAULT_SITE_URL, hasPublicPage, publicRecipeUrl, recipeAsText, shareContentFor, siteOrigin } from '../src/domain/shareLink';
import type { Recipe } from '../src/domain/types';

const base: Recipe = {
  id: 'spaghetti-bolognese',
  title: 'Spaghetti bolognese',
  minutes: 60,
  kind: 'recipe',
  cuisine: 'italian',
  tags: [],
  servings: 4,
  ingredients: [
    { name: 'ground beef', use: 'all', amount: '1 lb' },
    { name: 'spaghetti', use: 'all' },
    { name: 'basil', use: 'some', optional: true },
  ],
  steps: ['Brown the beef.', 'Toss with pasta.'],
  source: 'bank',
};

describe('share links', () => {
  it('cleans up the site origin and falls back to the hosted app', () => {
    expect(siteOrigin('https://fridgechef.example/')).toBe('https://fridgechef.example');
    expect(siteOrigin('http://localhost:8081')).toBe('http://localhost:8081');
    expect(siteOrigin(undefined)).toBe(DEFAULT_SITE_URL);
    expect(siteOrigin('javascript:alert(1)')).toBe(DEFAULT_SITE_URL);
    expect(siteOrigin('https://x.example/path')).toBe(DEFAULT_SITE_URL);
  });

  it('builds the public page link', () => {
    expect(publicRecipeUrl('https://x.example/', 'spaghetti-bolognese')).toBe('https://x.example/r/spaghetti-bolognese');
  });

  it('only bank recipes have a public page', () => {
    expect(hasPublicPage(base)).toBe(true);
    expect(hasPublicPage({ ...base, source: 'user' })).toBe(false);
    expect(hasPublicPage({ ...base, source: 'builtin' })).toBe(false);
    expect(hasPublicPage({ ...base, id: 'user-1712345678901' , source: 'user' })).toBe(false);
    expect(hasPublicPage({ ...base, id: 'Has Spaces' })).toBe(false);
  });

  it('shares the public link for a bank recipe', () => {
    const c = shareContentFor(base, { origin: 'https://x.example' });
    expect(c).toEqual({
      kind: 'link',
      title: 'Spaghetti bolognese',
      url: 'https://x.example/r/spaghetti-bolognese',
      message: 'Spaghetti bolognese, a recipe on Already Dinner: https://x.example/r/spaghetti-bolognese',
    });
  });

  it('shares your own recipe as text, without private notes, ending with an Already Dinner link', () => {
    const mine: Recipe = { ...base, id: 'user-123', source: 'user', notes: 'Secret family note', why: 'You like beef', sourceUrl: 'https://blog.example/bolo' };
    const c = shareContentFor(mine, { origin: 'https://x.example', amountOf: (n) => (n === 'spaghetti' ? '12 oz' : undefined) });
    expect(c.kind).toBe('text');
    expect(c.url).toBeUndefined();
    expect(c.message).toBe(
      [
        'Spaghetti bolognese',
        '60 min · 4 servings · italian',
        '',
        'Ingredients',
        '• 1 lb ground beef',
        '• 12 oz spaghetti',
        '• basil (optional)',
        '',
        'Steps',
        '1. Brown the beef.',
        '2. Toss with pasta.',
        '',
        'Original: https://blog.example/bolo',
        '',
        "Shared from Already Dinner, the app that tells you what to cook with what's in your fridge: https://x.example",
      ].join('\n'),
    );
    expect(c.message).not.toContain('Secret');
    expect(c.message).not.toContain('You like beef');
  });

  it('built-in recipes link into the app, since every copy has them', () => {
    const text = recipeAsText({ ...base, source: 'builtin', id: 'egg-fried-rice', kind: 'assembly', steps: ['Fry it.'] }, { origin: 'https://x.example', inAppLink: true });
    expect(text).toContain('How\nFry it.');
    expect(text).toContain('Open it in Already Dinner: https://x.example/recipe/egg-fried-rice');
    expect(shareContentFor({ ...base, source: 'builtin' }, { origin: 'https://x.example' }).message).toContain('/recipe/spaghetti-bolognese');
  });
});
