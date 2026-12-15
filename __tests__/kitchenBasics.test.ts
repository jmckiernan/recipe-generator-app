// Kitchen basics: the starter kit's products, and that basics never reach recipe gear
// detection, "needs" tags, the gear filter, search or collections.

import {
  BASIC_GEAR,
  COMMON_GEAR,
  EQUIPMENT,
  cleanGear,
  equipmentById,
  gearLabel,
  gearNeeds,
  isBasicGear,
  missingGear,
} from '../src/domain/equipment';
import { KITCHEN_BASICS, kitchenBasicsGroups, kitchenBasicsIds, unlistedBasics } from '../src/domain/kitchenBasics';
import { gearLinks } from '../src/domain/affiliate';
import { addWish, cleanWishlist, gotGear } from '../src/domain/gearWishlist';
import { gearCounts, matchesGear, parseQuery, recipeGear } from '../src/domain/search';
import { setLanguage } from '../src/i18n';
import type { Recipe } from '../src/domain/types';
import sample from './support/bankGearSample.json';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

const BASIC_IDS = BASIC_GEAR.map((e) => e.id);
const NOW = new Date('2026-12-15T12:00:00Z');

function recipe(id: string, steps: string[], title = id): Recipe {
  return { id, title, minutes: 20, kind: 'recipe', tags: [], ingredients: [{ name: 'salt' }], steps, source: 'bank' };
}

// Steps that name nearly every basic, and a few special tools for contrast.
const BASICS_HEAVY = recipe('basics-heavy', [
  'Whisk the eggs in a mixing bowl. Heat a nonstick skillet over medium heat.',
  'Drain the pasta in a colander, then strain the sauce through a fine-mesh strainer.',
  'Use tongs to flip the chicken. Ladle the soup into bowls. Mash with a potato masher.',
  'Grate the cheese on a box grater and zest the lemon with a Microplane.',
  'Peel with a vegetable peeler, press the garlic in a garlic press and spin the greens in a salad spinner.',
  'Measure with measuring cups and spoons. Open the can with a can opener. Cut with kitchen shears.',
  'Stir with a wooden spoon and scrape with a silicone spatula. Flip with a fish spatula.',
  'Simmer in a saucepan with a lid, then in a stockpot. Cool on a cooling rack; use oven mitts.',
  'Store in glass food storage containers. Sharpen your chef’s knife on a knife sharpener.',
]);

describe('kitchen basics products', () => {
  it('every basic has a valid ASIN, unique across all gear, and no Walmart id yet', () => {
    for (const e of BASIC_GEAR) {
      expect(e.amazonAsin).toMatch(/^[A-Z0-9]{10}$/);
      expect(e.walmartItemId ?? null).toBeNull();
      expect(e.query.trim().length).toBeGreaterThan(2);
    }
    const all = [...EQUIPMENT, ...BASIC_GEAR].map((e) => e.amazonAsin);
    expect(new Set(all).size).toBe(all.length);
  });

  it('ids are unique and never clash with a special tool', () => {
    const ids = [...EQUIPMENT, ...BASIC_GEAR].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of BASIC_IDS) expect(id).toMatch(/^[a-z0-9-]+$/);
  });

  it('basics are marked basic and have nothing to match recipes with', () => {
    for (const e of BASIC_GEAR) {
      expect(e.basic).toBe(true);
      expect(e.patterns).toEqual([]);
      expect(e.titlePatterns).toBeUndefined();
      expect(e.common).toBeFalsy();
      expect(isBasicGear(e.id)).toBe(true);
    }
    for (const e of EQUIPMENT) {
      expect(e.basic).toBeFalsy();
      expect(isBasicGear(e.id)).toBe(false);
    }
  });

  it('links go to the hand-picked product on Amazon and a Walmart search', () => {
    for (const e of BASIC_GEAR) {
      const links = gearLinks(e, { amazonTag: 'fridgechef-20' });
      expect(links.amazon).toBe(`https://www.amazon.com/dp/${e.amazonAsin}?tag=fridgechef-20`);
      expect(links.amazonCurated).toBe(true);
      expect(links.walmart).toMatch(/^https:\/\/www\.walmart\.com\/search\?q=/);
      expect(links.walmartCurated).toBe(false);
    }
  });
});

describe('the kit', () => {
  it('lists every basic once, plus existing special tools, and nothing unknown', () => {
    const ids = kitchenBasicsIds();
    expect(new Set(ids).size).toBe(ids.length);
    expect(unlistedBasics()).toEqual([]);
    for (const id of ids) expect(equipmentById(id)).toBeDefined();
    // Reuses the special tools rather than duplicating them.
    for (const id of ['sheet-pan', 'cast-iron-skillet', 'dutch-oven', 'kitchen-scale', 'meat-thermometer']) expect(ids).toContain(id);
    expect(kitchenBasicsGroups().map((g) => g.id)).toEqual(KITCHEN_BASICS.map((g) => g.id));
    for (const g of kitchenBasicsGroups()) expect(g.tools.length).toBeGreaterThan(0);
  });

  it('has an English and a Spanish name for every item', () => {
    for (const label of kitchenBasicsIds().map(gearLabel)) expect(label).not.toMatch(/^tonight\./);
    setLanguage('es');
    try {
      const es = kitchenBasicsIds().map(gearLabel);
      for (const label of es) expect(label).not.toMatch(/^tonight\./);
      for (const id of BASIC_IDS) expect(gearLabel(id)).not.toBe(equipmentById(id)!.label);
      expect(gearLabel('whisk')).toBe('Batidor de globo');
    } finally {
      setLanguage('en');
    }
    for (const id of BASIC_IDS) expect(gearLabel(id)).toBe(equipmentById(id)!.label);
  });
});

describe('basics never reach recipe gear', () => {
  it('a recipe full of basics needs no gear and nothing is missing', () => {
    expect(gearNeeds(BASICS_HEAVY)).toEqual([]);
    expect(missingGear(BASICS_HEAVY, [])).toEqual([]);
    expect([...recipeGear(BASICS_HEAVY)]).toEqual([]);
  });

  it('no bank sample recipe needs a basic', () => {
    for (const r of sample as { title: string; steps: string[] }[]) {
      for (const n of gearNeeds(r)) for (const id of n.ids) expect(BASIC_IDS).not.toContain(id);
    }
  });

  it('the gear filter, search and collections never use basics', () => {
    expect(matchesGear(BASICS_HEAVY, ['whisk'])).toBe(false);
    expect(gearCounts([BASICS_HEAVY], [...EQUIPMENT, ...BASIC_GEAR].map((e) => e.id))).toEqual([]);
    expect(parseQuery('whisk colander tongs').gear).toEqual([]);
    expect(parseQuery('salad spinner').gear).toEqual([]);
    // The special tools are still found as before.
    expect(parseQuery('air fryer').gear).toEqual(['air-fryer']);
  });

  it('My kitchen gear never stores basics', () => {
    expect(cleanGear(['whisk', 'air-fryer', 'colander'])).toEqual(['air-fryer']);
    expect(COMMON_GEAR).toEqual(['sheet-pan', 'baking-dish-9x13', 'baking-dish-8x8']);
  });
});

describe('basics on the gear wishlist', () => {
  it('can be saved and kept', () => {
    const list = addWish(addWish([], 'knife-block-set', undefined, NOW), 'air-fryer', undefined, NOW);
    expect(cleanWishlist(list).map((w) => w.id)).toEqual(['knife-block-set', 'air-fryer']);
  });

  it('"Got it" takes a basic off the list without touching your gear', () => {
    const wishlist = addWish([], 'whisk', undefined, NOW);
    expect(gotGear({ gear: undefined, gearWishlist: wishlist }, 'whisk')).toEqual({ gear: undefined, gearWishlist: [] });
    expect(gotGear({ gear: ['wok'], gearWishlist: wishlist }, 'whisk')).toEqual({ gear: ['wok'], gearWishlist: [] });
    // Special tools still go into your gear.
    expect(gotGear({ gear: ['wok'], gearWishlist: addWish([], 'smoker', undefined, NOW) }, 'smoker').gear).toEqual(['wok', 'smoker']);
  });
});

describe('admin shop link settings', () => {
  // Admin → Content can switch gear links off and set the affiliate ids (components/useShopLinks).
  // Every screen that builds gear links must read them there, not the build's ids.
  function tsxFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) return tsxFiles(full);
      return name.endsWith('.tsx') ? [full] : [];
    });
  }

  it('gear links on every screen, Kitchen basics included, follow useShopLinks', () => {
    const files = tsxFiles(join(__dirname, '..', 'src')).filter((f) => readFileSync(f, 'utf8').includes('gearLinks('));
    expect(files.some((f) => f.endsWith('kitchen-basics.tsx'))).toBe(true);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      expect({ f, shop: src.includes('useShopLinks()'), gate: /shop\.gear/.test(src), buildIds: src.includes('AFFILIATE_IDS') }).toEqual({
        f,
        shop: true,
        gate: true,
        buildIds: false,
      });
    }
  });
});
