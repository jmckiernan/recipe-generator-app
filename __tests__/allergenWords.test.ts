// The allergy filter's words (src/domain/taste.ts, src/domain/packagedAllergens.ts):
// every food that has the allergen is flagged, under any of its names.

import { isAllergen, violatesAllergies } from '../src/domain/taste';
import { hiddenAllergens } from '../src/domain/packagedAllergens';
import type { Recipe } from '../src/domain/types';

function recipe(...names: string[]): Recipe {
  return { id: 'r', title: 'r', minutes: 10, kind: 'recipe', tags: [], steps: [], ingredients: names.map((name) => ({ name, use: 'some' })) };
}

describe('dairy foods without a dairy word in their name', () => {
  test('half-and-half and crème fraîche are dairy', () => {
    for (const n of ['half-and-half', 'half and half', 'Half & Half', 'creme fraiche', 'crème fraîche']) {
      expect([n, isAllergen(n, ['dairy'])]).toEqual([n, true]);
    }
    expect(isAllergen('half-and-half', ['lácteos'])).toBe(true);
    // A soup with nothing else from milk.
    expect(violatesAllergies(recipe('corn', 'potato', 'chicken broth', 'half-and-half'), ['dairy'])).toBe(true);
  });

  test('protein powder is whey or casein unless it says it is from plants', () => {
    expect(isAllergen('protein powder', ['dairy'])).toBe(true);
    expect(isAllergen('vanilla protein powder', ['dairy'])).toBe(true);
    expect(isAllergen('pea protein powder', ['dairy'])).toBe(false);
    expect(isAllergen('vegan vanilla protein powder', ['dairy'])).toBe(false);
    expect(isAllergen('plant-based protein powder', ['dairy'])).toBe(false);
  });

  test('granola, muesli and trail mix can have milk; plain nuts do not', () => {
    for (const n of ['granola', 'muesli', 'trail mix']) expect([n, isAllergen(n, ['dairy'])]).toEqual([n, true]);
    expect(hiddenAllergens('granola')).toEqual(expect.arrayContaining(['almond', 'cashew', 'peanut', 'wheat flour', 'milk']));
    expect(isAllergen('mixed nuts', ['dairy'])).toBe(false);
    expect(isAllergen('mixed nuts', ['tree nuts'])).toBe(true);
  });
});
