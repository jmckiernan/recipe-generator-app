// Spanish for the recipe library: collection names and blurbs, sort options, what
// a recipe still needs, and store meal list reasons.

import { setLanguage } from '../src/i18n';
import { buildCollections, entryStatus, RULES, sortOptions, type CollectionEntry } from '../src/domain/collections';
import { missingLabel } from '../src/domain/bookmarks';
import { shoppingFor } from '../src/domain/storeMeals';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { Recipe } from '../src/domain/types';

function recipe(id: string, extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 15,
    kind: 'recipe',
    tags: [],
    ingredients: [{ name: 'chicken breast', use: 'all' }],
    steps: ['Cook.'],
    source: 'bank',
    ...extra,
  };
}
const many = (n: number, prefix: string, extra: Partial<Recipe> = {}) => Array.from({ length: n }, (_, i) => recipe(`${prefix}-${i}`, extra));
const entry = (missing: string[], canMake = false): CollectionEntry => ({ recipe: recipe('x'), missing, canMake, usesExpiring: [] });

afterEach(() => setLanguage('en'));

describe('collections in Spanish', () => {
  test('fixed collection titles and blurbs follow the language', () => {
    const quick = RULES.find((r) => r.id === 'weeknight-20')!;
    expect(quick.title).toBe('Weeknight in 20');
    setLanguage('es');
    expect(quick.title).toBe('Entre semana en 20');
    expect(quick.blurb).toBe('En la mesa en 20 minutos o menos');
    expect(RULES.find((r) => r.id === 'no-bake')!.title).toBe('Postres sin horno');
  });

  test('built collections, cuisines and dish counts', () => {
    setLanguage('es');
    const cs = buildCollections({
      recipes: [...many(8, 'q'), ...many(12, 'm', { cuisine: 'tex-mex', minutes: 40 })],
      inventory: [],
      staples: DEFAULT_STAPLES,
      allergies: [],
      expiryWarnDays: 3,
    });
    const quick = cs.find((c) => c.id === 'weeknight-20')!;
    expect(quick.title).toBe('Entre semana en 20');
    const mex = cs.find((c) => c.id === 'cuisine-mexican')!;
    expect(mex.title).toBe('Mexicana y Tex-Mex');
    expect(mex.blurb).toBe('12 platillos');
  });

  test('sort options and entry status', () => {
    setLanguage('es');
    expect(sortOptions().map((o) => o.label)).toEqual(['Sugeridas', 'Puedes hacerlas ya', 'Más rápidas', 'A–Z']);
    expect(entryStatus(entry([], true))).toBe('Puedes hacerla ya');
    expect(entryStatus(entry(['lime', 'cilantro']))).toBe('Te falta: lime y cilantro');
    expect(entryStatus(entry(['a', 'b', 'c']))).toBe('Te faltan 3 cosas');
  });
});

describe('library labels in Spanish', () => {
  test('Want to cook: what you still need', () => {
    setLanguage('es');
    expect(missingLabel([])).toBe('Tienes todo');
    expect(missingLabel(['eggs'])).toBe('Te falta: eggs');
    expect(missingLabel(['a', 'b', 'c', 'd'])).toBe('Te faltan 4: a, b, c, …');
  });

  test('store meal list reasons', () => {
    const r = recipe('tj', { title: 'Pesto pasta', store: 'trader-joes' });
    setLanguage('es');
    expect(shoppingFor(r, [{ name: 'pesto', use: 'all' }])[0].reason).toBe('para Pesto pasta');
  });
});
