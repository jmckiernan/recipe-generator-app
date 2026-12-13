// "Want to cook" list logic: what you'd still need, allergens, and order.

import { cookLaterList, missingLabel } from '../src/domain/bookmarks';
import { categorize } from '../src/domain/shelfLife';
import { DEFAULT_STAPLES } from '../src/data/recipes';
import type { InventoryItem, Recipe } from '../src/domain/types';

const TODAY = new Date('2026-12-12T12:00:00');

let nextId = 1;
function item(name: string, daysLeft = 5): InventoryItem {
  const d = new Date(TODAY);
  d.setDate(d.getDate() + daysLeft);
  return {
    id: nextId++,
    name,
    category: categorize(name),
    location: 'fridge',
    count: 1,
    qtyLevel: 'full',
    purchasedAt: '2026-12-10',
    expiresAt: d.toISOString().slice(0, 10),
    expiryEstimated: true,
  };
}

function recipe(id: string, ingredients: string[], extra: Partial<Recipe> = {}): Recipe {
  return {
    id,
    title: id,
    minutes: 20,
    kind: 'recipe',
    tags: [],
    ingredients: ingredients.map((name) => ({ name })),
    steps: ['Cook it.'],
    ...extra,
  };
}

describe('cookLaterList', () => {
  const omelet = recipe('omelet', ['egg', 'salt', 'cheddar cheese']);
  const pasta = recipe('pasta', ['pasta', 'tomato', 'garlic', 'basil']);
  const pbj = recipe('pbj', ['bread', 'peanut butter', 'jam']);
  const all = [omelet, pasta, pbj];
  const find = (id: string) => all.find((r) => r.id === id);
  const fridge = [item('egg'), item('cheddar cheese'), item('pasta'), item('bread'), item('peanut butter'), item('jam')];

  it('puts what you can make now first, keeping bookmark order otherwise', () => {
    const list = cookLaterList(['pasta', 'omelet', 'pbj'], find, fridge, DEFAULT_STAPLES, [], TODAY);
    expect(list.map((e) => e.recipe.id)).toEqual(['omelet', 'pbj', 'pasta']);
    expect(list[0].missing).toEqual([]);
    expect(list[2].missing).toEqual(expect.arrayContaining(['tomato', 'basil']));
  });

  it('does not count staples as missing, or expired food as on hand', () => {
    const list = cookLaterList(['omelet'], find, [item('egg', -1), item('cheddar cheese')], DEFAULT_STAPLES, [], TODAY);
    // salt is a staple; the egg has gone off.
    expect(list[0].missing).toEqual(['egg']);
  });

  it('ignores optional ingredients', () => {
    const toast = recipe('toast', ['bread'], {});
    toast.ingredients.push({ name: 'avocado', optional: true });
    expect(cookLaterList(['toast'], (id) => (id === 'toast' ? toast : undefined), fridge, DEFAULT_STAPLES, [], TODAY)[0].missing).toEqual([]);
  });

  it('skips bookmarks whose recipe is gone', () => {
    expect(cookLaterList(['deleted', 'pbj'], find, fridge, DEFAULT_STAPLES, [], TODAY).map((e) => e.recipe.id)).toEqual(['pbj']);
  });

  it('flags recipes with an allergen and sorts them last', () => {
    const list = cookLaterList(['pbj', 'omelet'], find, fridge, DEFAULT_STAPLES, ['peanut'], TODAY);
    expect(list.map((e) => [e.recipe.id, e.unsafe])).toEqual([
      ['omelet', false],
      ['pbj', true],
    ]);
  });
});

describe('missingLabel', () => {
  it('reads naturally', () => {
    expect(missingLabel([])).toBe('Ready now');
    expect(missingLabel(['eggs'])).toBe('Need eggs');
    expect(missingLabel(['eggs', 'milk'])).toBe('Need 2: eggs, milk');
    expect(missingLabel(['a', 'b', 'c', 'd'])).toBe('Need 4: a, b, c, …');
  });
});
