// Every recipe with protein powder links to its options on Amazon from the ingredient
// list: a search for that powder, tagged when the Associates id is set, and never a
// link to something you're allergic to.

import { isProteinPowder, proteinPowderLink } from '../src/domain/affiliate';

const search = (url: string) => new URL(url).searchParams.get('k');

describe('protein powder in ingredient names', () => {
  test('is found in its forms', () => {
    const powders = [
      'protein powder', 'Vanilla Whey Protein Powder', 'unflavored whey protein powder', 'chocolate protein powder',
      'plant protein powder', 'pea protein powder', 'whey protein', 'protein powders',
    ];
    expect(powders.filter((n) => !isProteinPowder(n))).toEqual([]);
  });

  test('is not other protein food', () => {
    const other = ['protein bar', 'high-protein bread', 'protein milk', 'high-protein chocolate milk', 'protein elbow macaroni', 'powdered sugar', 'powdered peanut butter'];
    expect(other.filter(isProteinPowder)).toEqual([]);
  });
});

describe('protein powder options on Amazon', () => {
  test('are a search for that powder, tagged when the id is set', () => {
    const link = proteinPowderLink('Vanilla Whey Protein Powder', [], 'fridgechef-20')!;
    expect(link.plant).toBe(false);
    const url = new URL(link.url);
    expect(`${url.origin}${url.pathname}`).toBe('https://www.amazon.com/s');
    expect(url.searchParams.get('k')).toBe('vanilla whey protein powder');
    expect(url.searchParams.get('tag')).toBe('fridgechef-20');
    expect(new URL(proteinPowderLink('protein powder', [])!.url).searchParams.has('tag')).toBe(false);
    expect(new URL(proteinPowderLink('protein powder', [], 'bad tag&x=1')!.url).searchParams.has('tag')).toBe(false);
  });

  test('search for the powder alone, without notes in brackets', () => {
    expect(search(proteinPowderLink('protein powder (optional)', [])!.url)).toBe('protein powder');
  });

  test('are only for protein powder', () => {
    expect(proteinPowderLink('protein bar', [])).toBeUndefined();
    expect(proteinPowderLink('greek yogurt', [])).toBeUndefined();
  });

  test('never lead to an allergen: plant protein powder instead, or no link', () => {
    const plant = proteinPowderLink('vanilla whey protein powder', ['whey'])!;
    expect(plant.plant).toBe(true);
    expect(search(plant.url)).toBe('plant protein powder');
    expect(search(proteinPowderLink('plant protein powder', ['dairy'])!.url)).toBe('plant protein powder');
    expect(proteinPowderLink('protein powder', ['protein powder'])).toBeUndefined();
  });

  test('count protein powder as milk unless it says plant protein', () => {
    // Most protein powder is whey or casein, so a dairy allergy gets plant protein powder.
    for (const allergies of [['dairy'], ['milk'], ['lácteos'], ['whey'], ['casein']]) {
      for (const name of ['vanilla protein powder', 'chocolate protein powder', 'protein powder', 'whey protein', 'unflavored whey protein powder']) {
        const link = proteinPowderLink(name, allergies)!;
        expect([allergies, name, link.plant, search(link.url)]).toEqual([allergies, name, true, 'plant protein powder']);
      }
    }
    // Plant protein is already dairy-free: a search for that powder, labelled plant protein.
    expect(proteinPowderLink('pea protein powder', ['dairy'])).toEqual(expect.objectContaining({ plant: true }));
    expect(search(proteinPowderLink('pea protein powder', ['dairy'])!.url)).toBe('pea protein powder');
    expect(proteinPowderLink('plant protein powder', [])).toEqual(expect.objectContaining({ plant: true }));
    // Other allergies keep the recipe's powder.
    expect(proteinPowderLink('vanilla protein powder', ['peanut'])).toEqual(expect.objectContaining({ plant: false }));
    // Soy protein with a soy allergy: plant protein powder instead.
    expect(proteinPowderLink('soy protein powder', ['soy'])).toEqual(expect.objectContaining({ plant: true }));
  });
});
