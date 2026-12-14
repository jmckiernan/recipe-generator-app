// Gear wishlist: save for later, Got it, cleaning what's stored.

import { addWish, cleanWishlist, gotGear, isWished, removeWish, toggleWish } from '../src/domain/gearWishlist';
import { COMMON_GEAR } from '../src/domain/equipment';

const NOW = new Date('2026-12-14T12:00:00Z');

test('save a tool with the recipe that wanted it; saving again adds the recipe once', () => {
  let list = addWish(undefined, 'ninja-creami', 'protein-ice-cream', NOW);
  expect(list).toEqual([{ id: 'ninja-creami', recipeIds: ['protein-ice-cream'], addedAt: NOW.toISOString() }]);
  list = addWish(list, 'ninja-creami', 'sorbet', NOW);
  list = addWish(list, 'ninja-creami', 'sorbet', NOW);
  expect(list[0].recipeIds).toEqual(['protein-ice-cream', 'sorbet']);
  list = addWish(list, 'air-fryer', undefined, NOW);
  expect(list.map((w) => w.id)).toEqual(['ninja-creami', 'air-fryer']);
  expect(list[1].recipeIds).toEqual([]);
});

test('unknown tools are ignored', () => {
  expect(addWish([], 'flux-capacitor', 'x', NOW)).toEqual([]);
});

test('toggle and remove', () => {
  let list = toggleWish([], 'smoker', 'brisket', NOW);
  expect(isWished(list, 'smoker')).toBe(true);
  list = toggleWish(list, 'smoker', 'brisket', NOW);
  expect(isWished(list, 'smoker')).toBe(false);
  list = addWish(addWish([], 'smoker', undefined, NOW), 'wok', undefined, NOW);
  expect(removeWish(list, 'smoker').map((w) => w.id)).toEqual(['wok']);
});

test('Got it: off the wishlist, into your gear', () => {
  const wish = addWish([], 'ninja-creami', 'pint', NOW);
  expect(gotGear({ gear: ['air-fryer'], gearWishlist: wish }, 'ninja-creami')).toEqual({ gear: ['air-fryer', 'ninja-creami'], gearWishlist: [] });
  // Gear not set yet: keeps the common tools you start with.
  expect(gotGear({ gearWishlist: wish }, 'ninja-creami').gear).toEqual([...COMMON_GEAR, 'ninja-creami']);
  // Already owned: no duplicate.
  expect(gotGear({ gear: ['ninja-creami'], gearWishlist: wish }, 'ninja-creami').gear).toEqual(['ninja-creami']);
});

test('cleanWishlist drops junk, unknown tools and duplicates', () => {
  const raw = [
    { id: 'wok', recipeIds: ['a', 'a', 3, 'b'], addedAt: '2026-01-01' },
    { id: 'wok', recipeIds: [] },
    { id: 'nope' },
    null,
    'air-fryer',
    { id: 'air-fryer' },
  ];
  expect(cleanWishlist(raw)).toEqual([
    { id: 'wok', recipeIds: ['a', 'b'], addedAt: '2026-01-01' },
    { id: 'air-fryer', recipeIds: [], addedAt: new Date(0).toISOString() },
  ]);
  expect(cleanWishlist(undefined)).toEqual([]);
});
