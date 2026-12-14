// The caches behind fast screens: they must give exactly the answers of the
// uncached code, follow changing inputs, and not grow without end.

import type { InventoryItem, Recipe } from '../src/domain/types';
import { memoPair, memoString } from '../src/domain/memo';
import { isSpicy, violatesAllergies } from '../src/domain/taste';
import { findItemFor } from '../src/domain/inventory';
import { isStaple } from '../src/domain/matcher';
import { coreName, ingredientMatches, normalizeName } from '../src/domain/normalize';

function recipe(id: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 30,
    kind: 'recipe',
    tags: [],
    ingredients: [{ name: 'chicken breast', use: 'all' }],
    steps: ['Cook.'],
    source: 'bank',
    ...extra,
  };
}

let nextId = 1;
function item(name: string, expiresAt: string): InventoryItem {
  return {
    id: nextId++,
    name,
    category: 'dairy',
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-01',
    expiresAt,
    expiryEstimated: false,
  };
}

describe('memoString', () => {
  it('works each key out once', () => {
    const fn = jest.fn((k: string) => ({ k }));
    const m = memoString(fn);
    expect(m('a')).toBe(m('a'));
    expect(m('b')).toEqual({ k: 'b' });
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('remembers "no answer" too', () => {
    const fn = jest.fn((): string | undefined => undefined);
    const m = memoString(fn);
    m('x');
    m('x');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('starts over when full instead of growing', () => {
    const fn = jest.fn((k: string) => k.length);
    const m = memoString(fn, 2);
    m('a');
    m('bb');
    m('ccc'); // full: forgets a and bb
    m('a');
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe('memoPair', () => {
  it('keeps each pair apart, in order', () => {
    const fn = jest.fn((a: string, b: string) => `${a}>${b}`);
    const m = memoPair(fn);
    expect(m('a', 'b')).toBe('a>b');
    expect(m('b', 'a')).toBe('b>a');
    expect(m('a', 'b')).toBe('a>b');
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('remembers false and starts over when full', () => {
    const fn = jest.fn((a: string, b: string) => a === b);
    const m = memoPair(fn, 2);
    expect(m('a', 'b')).toBe(false);
    expect(m('a', 'b')).toBe(false);
    expect(fn).toHaveBeenCalledTimes(1);
    m('a', 'c');
    m('c', 'c'); // full: forgets the first two
    expect(m('c', 'c')).toBe(true);
    m('a', 'b');
    expect(fn).toHaveBeenCalledTimes(4);
  });
});

describe('cached name matching gives the same answers', () => {
  it('normalizes and matches as before, again and again', () => {
    for (let i = 0; i < 2; i++) {
      expect(normalizeName('2 Large Onions')).toBe(normalizeName('2 Large Onions'));
      expect(coreName('fresh basil')).toBe('basil');
      expect(ingredientMatches('chicken breast', 'chicken')).toBe(true);
      expect(ingredientMatches('chicken', 'chicken broth')).toBe(false);
    }
  });

  it('isStaple follows the staples list it is given', () => {
    expect(isStaple('salt', ['salt', 'pepper'])).toBe(true);
    expect(isStaple('salt', ['pepper'])).toBe(false);
    expect(isStaple('salt', ['salt'])).toBe(true);
  });

  it('findItemFor follows the inventory list and the day', () => {
    const soon = item('milk', '2026-12-15');
    const later = item('milk', '2026-12-20');
    const today = new Date(2026, 11, 14);
    const list = [later, soon];
    expect(findItemFor(list, 'milk', today)).toBe(soon);
    expect(findItemFor(list, 'milk', today)).toBe(soon);
    // A new list (after a change) is looked up afresh.
    expect(findItemFor([later], 'milk', today)).toBe(later);
    // The next day, food that expired is skipped.
    expect(findItemFor(list, 'milk', new Date(2026, 11, 16))).toBe(later);
    expect(findItemFor(list, 'eggs', today)).toBeUndefined();
  });
});

describe('cached allergy checks', () => {
  const pesto = recipe('pesto pasta', { ingredients: [{ name: 'pesto', use: 'some', contains: ['pine nut', 'parmesan'] }] });
  const butter = recipe('butter toast', { ingredients: [{ name: 'butter', use: 'some' }] });

  it('follows the allergies given on each call', () => {
    expect(violatesAllergies(butter, ['dairy'])).toBe(true);
    expect(violatesAllergies(butter, ['tree nuts'])).toBe(false);
    expect(violatesAllergies(butter, [' Dairy '])).toBe(true);
    expect(violatesAllergies(butter, [])).toBe(false);
    expect(violatesAllergies(butter, ['dairy'])).toBe(true);
  });

  it('checks what packaged food contains', () => {
    expect(violatesAllergies(pesto, ['pine nut'])).toBe(true);
    expect(violatesAllergies(pesto, ['parmesan'])).toBe(true);
    expect(violatesAllergies(pesto, ['shellfish'])).toBe(false);
  });

  it('spots spicy food the same way every time', () => {
    const hot = recipe('x', { ingredients: [{ name: 'jalapeño', use: 'some' }] });
    expect(isSpicy(hot)).toBe(isSpicy(hot));
    expect(isSpicy(recipe('x', { ingredients: [{ name: 'red pepper flakes', use: 'some' }] }))).toBe(true);
    expect(isSpicy(recipe('x', { ingredients: [{ name: 'bell pepper', use: 'all' }] }))).toBe(false);
  });
});

describe('what is remembered by name', () => {
  // The caches key on the name alone, so these answers must not depend on the app
  // language: the same name has to give the same answer in English and in Spanish.
  const names = ['pimientos rojos', 'queso crema', 'Cebollas', 'limones', 'pechuga de pollo', 'Bell Peppers', 'cream cheese', 'chicken breast'];
  const butter = recipe('butter toast', { ingredients: [{ name: 'mantequilla', use: 'some' }, { name: 'butter', use: 'some' }] });

  function answers(lang: 'en' | 'es') {
    let out: unknown;
    jest.isolateModules(() => {
      // Fresh modules: empty caches, and the language set before anything is worked out.
      /* eslint-disable @typescript-eslint/no-require-imports */
      require('../src/i18n/core').setLanguage(lang);
      const n = require('../src/domain/normalize');
      const es = require('../src/domain/spanishFood');
      const { classify } = require('../src/domain/taxonomy');
      const taste = require('../src/domain/taste');
      const { isStaple: staple } = require('../src/domain/matcher');
      /* eslint-enable @typescript-eslint/no-require-imports */
      out = {
        names: names.map((x) => [
          n.normalizeName(x),
          n.coreName(x),
          n.singularize(x),
          es.spanishName(x),
          es.englishFood(x),
          classify(x),
          n.ingredientMatches(x, 'bell pepper'),
          staple(x, ['onion']),
        ]),
        allergies: [['lácteos'], ['dairy'], ['nueces']].map((a) => taste.violatesAllergies(butter, a)),
      };
    });
    return out;
  }

  it('does not depend on the app language', () => {
    expect(answers('es')).toEqual(answers('en'));
  });

  it('matches Spanish names through their English meaning', () => {
    expect(ingredientMatches('pimientos rojos', 'bell pepper')).toBe(true);
    expect(violatesAllergies(butter, ['lácteos'])).toBe(true);
  });
});
