// Kitchen gear: inference from recipe text (checked against real recipe-bank recipes),
// the gear filter helpers, and the affiliate "get the gear" links.

import {
  COMMON_GEAR,
  EQUIPMENT,
  cleanGear,
  equipmentById,
  gearIds,
  gearNeeds,
  missingGear,
  needLabel,
  needsTag,
} from '../src/domain/equipment';
import { AMAZON_DISCLOSURE, amazonTagFrom, amazonUrl, gearLinks, storeRegionOk, walmartUrl } from '../src/domain/affiliate';
import { walmartSearchUrl } from '../src/domain/delivery';
import sample from './support/bankGearSample.json';

const recipe = (title: string, ...steps: string[]) => ({ title, steps });

describe('equipment list', () => {
  it('has 30-45 tools with unique ids, labels and search queries', () => {
    expect(EQUIPMENT.length).toBeGreaterThanOrEqual(30);
    expect(EQUIPMENT.length).toBeLessThanOrEqual(45);
    expect(new Set(EQUIPMENT.map((e) => e.id)).size).toBe(EQUIPMENT.length);
    for (const e of EQUIPMENT) {
      expect(e.id).toMatch(/^[a-z0-9-]+$/);
      expect(e.label.length).toBeGreaterThan(1);
      expect(e.query.trim().length).toBeGreaterThan(2);
    }
  });

  it('ships no invented product ids (the owner fills them in)', () => {
    for (const e of EQUIPMENT) {
      expect(e.amazonAsin ?? null).toBeNull();
      expect(e.walmartItemId ?? null).toBeNull();
    }
  });

  it('never lists the basics', () => {
    const labels = EQUIPMENT.map((e) => e.label.toLowerCase());
    for (const basic of ['pot', 'pan', 'skillet', 'knife', 'cutting board', 'oven', 'stovetop', 'microwave', 'whisk']) {
      expect(labels).not.toContain(basic);
    }
  });

  it('pre-ticks only common bakeware', () => {
    expect(COMMON_GEAR).toEqual(['sheet-pan', 'baking-dish-9x13', 'baking-dish-8x8']);
  });
});

describe('gear inference on real recipe-bank recipes', () => {
  // Steps copied verbatim from published recipe_bank rows.
  const expected: Record<string, string[][]> = {
    // "a large deep skillet or Dutch oven": a skillet works, so no Dutch oven needed.
    'spaghetti-bolognese': [],
    cioppino: [['dutch-oven']],
    // "a large Dutch oven or heavy pot".
    'one-pot-chicken-biryani': [],
    // "a large skillet or wok" everywhere: no wok needed.
    'kung-pao-chicken': [],
    'szechuan-shrimp': [],
    'skillet-breakfast-potatoes-with-peppers-and-onions': [['cast-iron-skillet']],
    // "a large cast-iron or heavy skillet".
    'carne-asada-tacos': [],
    // "(cast iron is best)": nice to have.
    'dutch-baby-pancake': [],
    gazpacho: [['blender']],
    'banana-oat-blender-pancakes': [['blender']],
    // "an immersion blender, or ladle 2 cups into a blender": either one.
    'black-bean-soup': [['immersion-blender', 'blender']],
    // "If you use a countertop blender, work in batches": the aside isn't a need.
    'palak-paneer': [['immersion-blender']],
    // "with a knife or food processor", "a food processor or box grater".
    'creamy-coleslaw': [],
    'zucchini-fritters-quick': [],
    'homemade-hummus': [['food-processor']],
    'slow-cooker-pulled-pork-sandwiches': [['slow-cooker']],
    // "an instant-read thermometer": a check you can do by eye too.
    'turkey-breakfast-sausage-patties': [],
    // "a large skillet or griddle".
    'french-toast': [],
    'chicken-satay-with-peanut-sauce': [['skewers'], ['sheet-pan']],
    // "no skewers needed".
    'chicken-satay-with-peanut-sauce-quick': [['sheet-pan']],
    // "per package or rice cooker directions".
    'korean-braised-tofu-dubu-jorim': [],
    'spinach-ricotta-stuffed-shells': [['baking-dish-9x13']],
    // "a rimmed baking sheet or 9x13 dish", then the baking sheet on its own.
    'chicken-parmesan': [['sheet-pan']],
    // English muffins aren't a muffin tin.
    'bacon-egg-and-cheese-breakfast-sandwich': [],
    'hash-brown-egg-nests': [['muffin-tin']],
    // "a small baking dish or muffin tin".
    'baked-eggs-in-avocado-halves-high-protein': [],
    'banana-bread': [['loaf-pan']],
    'spinach-and-feta-quiche': [['pie-dish']],
    // "a 9-inch pie plate or an 8x8-inch dish": either.
    'seven-layer-bean-dip': [['pie-dish', 'baking-dish-8x8']],
    // "with a meat mallet or heavy skillet": not on the list anyway, and a choice.
    'pork-schnitzel': [],
    // "Spiralize the zucchini into noodles, or use a vegetable peeler".
    'garlic-shrimp-zucchini-noodles': [],
    'baked-garlic-parmesan-chicken-tenders': [['sheet-pan']],
    // "griddle 2 sandwiches" is a verb.
    'patty-melt': [],
    // "mash with a fork or potato masher".
    'buffalo-chickpea-wraps': [],
    'eggs-benedict': [['blender']],
  };

  it('covers the whole sample', () => {
    expect(sample.map((r) => r.id).sort()).toEqual(Object.keys(expected).sort());
  });

  it.each(sample.map((r) => [r.id, r] as const))('%s', (id, r) => {
    expect(gearNeeds(r).map((n) => n.ids)).toEqual(expected[id]);
  });
});

describe('gear inference rules', () => {
  it('reads the title', () => {
    expect(gearIds(recipe('Air Fryer Chicken Wings', 'Toss the wings with oil and salt.'))).toEqual(['air-fryer']);
    expect(gearIds(recipe('Slow-Cooker Chili', 'Add everything and cook on low 8 hours.'))).toEqual(['slow-cooker']);
    expect(gearIds(recipe('Buttermilk Waffles', 'Mix the batter.'))).toEqual(['waffle-iron']);
    expect(gearIds(recipe('Mango smoothie', 'Add it all and blend.'))).toEqual(['blender']);
    expect(gearIds(recipe('Sheet-pan sausage and peppers', 'Roast 25 minutes.'))).toEqual(['sheet-pan']);
  });

  it('treats synonyms of one tool as one need', () => {
    expect(gearNeeds(recipe('Chili', 'Add the beans to an Instant Pot or pressure cooker and cook 10 minutes.'))).toEqual([{ ids: ['pressure-cooker'] }]);
    expect(gearNeeds(recipe('Ribs', 'Put the ribs in the crock pot.', 'Cover the slow cooker and cook 6 hours.'))).toEqual([{ ids: ['slow-cooker'] }]);
  });

  it('either of two tools is one need', () => {
    expect(gearNeeds(recipe('Cake', 'Beat the butter and sugar with a hand mixer or stand mixer until fluffy.'))).toEqual([
      { ids: ['hand-mixer', 'stand-mixer'] },
    ]);
  });

  it('skips negated, optional and "if you have one" mentions', () => {
    expect(gearIds(recipe('Kebabs', 'Thread onto the sheet... no skewers needed.'))).toEqual([]);
    expect(gearIds(recipe('Soup', 'Mash by hand, without a blender.'))).toEqual([]);
    expect(gearIds(recipe('Steak', 'Sear in a heavy skillet (cast iron is best).'))).toEqual([]);
    expect(gearIds(recipe('Wings', 'Line a baking sheet with foil and set a wire rack on top if you have one.'))).toEqual(['sheet-pan']);
    expect(gearIds(recipe('Bread', 'Use a kitchen scale if you have one.'))).toEqual([]);
  });

  it('a choice with a basic means the tool is not needed', () => {
    expect(gearIds(recipe('Stir-fry', 'Heat the oil in a wok or large skillet.'))).toEqual([]);
    expect(gearIds(recipe('Stew', 'Brown the beef in a Dutch oven or a heavy pot.'))).toEqual([]);
    expect(gearIds(recipe('Pesto', 'Pulse in a food processor, or chop by hand.'))).toEqual([]);
    expect(gearIds(recipe('Wings', 'Cook in the air fryer or oven at 400°F.'))).toEqual([]);
  });

  it("doesn't read numbers or unrelated choices as a choice", () => {
    expect(gearIds(recipe('Stir-fry', 'Stir-fry in a wok 3 or 4 minutes.'))).toEqual(['wok']);
    expect(gearIds(recipe('Pork', 'Season with salt or pepper and move to the slow cooker.'))).toEqual(['slow-cooker']);
  });

  it('tells the grill from a grill pan and skewer tests from skewers', () => {
    expect(gearIds(recipe('Burgers', 'Heat the grill pan over high.'))).toEqual(['grill-pan']);
    expect(gearIds(recipe('Burgers', 'Heat the grill to medium-high and oil the grates.'))).toEqual(['outdoor-grill']);
    expect(gearIds(recipe('Cake', 'Bake until a skewer inserted in the center comes out clean.'))).toEqual([]);
  });

  it('reads notes too, and caches per recipe', () => {
    const r = { title: 'Rice', steps: ['Rinse the rice.'], notes: 'Cook it in a rice cooker.' };
    expect(gearIds(r)).toEqual(['rice-cooker']);
    expect(gearNeeds(r)).toBe(gearNeeds(r));
  });

  it('flags only a few of the basics-heavy bank recipes outside bakeware', () => {
    // The sample is mostly skillet-and-pot cooking: nothing beyond pans and bakeware for most.
    const flagged = sample.filter((r) => gearNeeds(r).some((n) => n.ids.every((id) => !COMMON_GEAR.includes(id))));
    expect(flagged.length).toBeLessThan(sample.length / 2);
  });
});

describe('missing gear and labels', () => {
  const cake = recipe('Cake', 'Beat with a hand mixer or stand mixer.', 'Bake in a bundt pan.');

  it('nothing is missing before gear is set', () => {
    expect(missingGear(cake, undefined)).toEqual([]);
  });

  it('owning either choice meets the need', () => {
    expect(missingGear(cake, ['stand-mixer']).map((n) => n.ids)).toEqual([['bundt-pan']]);
    expect(missingGear(cake, ['stand-mixer', 'bundt-pan'])).toEqual([]);
    expect(missingGear(cake, []).map(needLabel)).toEqual(['hand mixer or stand mixer', 'bundt pan']);
  });

  it('makes a short tag', () => {
    expect(needsTag([])).toBeUndefined();
    expect(needsTag([{ ids: ['air-fryer'] }])).toBe('needs: air fryer');
    expect(needsTag([{ ids: ['wok'] }, { ids: ['mandoline'] }, { ids: ['pressure-cooker'] }])).toBe('needs: wok, mandoline +1');
    expect(needLabel({ ids: ['pressure-cooker'] })).toBe('Instant Pot / pressure cooker');
  });

  it('cleans stored gear', () => {
    expect(cleanGear(undefined)).toBeUndefined();
    expect(cleanGear(['wok', 'wok', 'teleporter', 3])).toEqual(['wok']);
  });
});

describe('affiliate links', () => {
  const skillet = equipmentById('cast-iron-skillet')!;
  const walmartIds = { publisherId: '111', adId: '222', campaignId: '333' };

  it('searches Amazon with an encoded query, untagged without an id', () => {
    const u = new URL(amazonUrl(skillet));
    expect(u.origin + u.pathname).toBe('https://www.amazon.com/s');
    expect(u.searchParams.get('k')).toBe('cast iron skillet 12 inch');
    expect(u.searchParams.has('tag')).toBe(false);
    expect(amazonUrl({ query: 'a&b=c #1' })).toBe('https://www.amazon.com/s?k=a%26b%3Dc+%231');
  });

  it('adds the Associates tag when set and valid', () => {
    expect(new URL(amazonUrl(skillet, 'fridgechef-20')).searchParams.get('tag')).toBe('fridgechef-20');
    expect(new URL(amazonUrl(skillet, 'bad tag&x=1')).searchParams.has('tag')).toBe(false);
    expect(amazonTagFrom('  ')).toBeUndefined();
  });

  it('prefers a curated product over a search', () => {
    expect(amazonUrl({ query: 'x', amazonAsin: 'B00ABCDEFG' }, 'fc-20')).toBe('https://www.amazon.com/dp/B00ABCDEFG?tag=fc-20');
    // Not an ASIN: fall back to the search.
    expect(amazonUrl({ query: 'x', amazonAsin: 'nope' })).toBe('https://www.amazon.com/s?k=x');
    expect(walmartUrl({ query: 'x', walmartItemId: '123456789' })).toBe('https://www.walmart.com/ip/123456789');
    expect(walmartUrl({ query: 'x', walmartItemId: '12ab' })).toBe('https://www.walmart.com/search?q=x');
  });

  it('wraps Walmart in the same affiliate link the grocery list uses', () => {
    expect(walmartUrl(skillet)).toBe('https://www.walmart.com/search?q=cast+iron+skillet+12+inch');
    const wrapped = new URL(walmartUrl(skillet, walmartIds));
    expect(wrapped.origin + wrapped.pathname).toBe('https://goto.walmart.com/c/111/222/333');
    expect(wrapped.searchParams.get('veh')).toBe('aff');
    expect(wrapped.searchParams.get('u')).toBe('https://www.walmart.com/search?q=cast+iron+skillet+12+inch');
    // Same wrapper shape as the grocery links (domain/delivery walmartSearchUrl).
    const grocery = new URL(walmartSearchUrl('milk', walmartIds));
    expect(grocery.origin + grocery.pathname).toBe(wrapped.origin + wrapped.pathname);
    // Partial ids: plain links, like the grocery links.
    expect(walmartUrl(skillet, { publisherId: '111' })).toBe('https://www.walmart.com/search?q=cast+iron+skillet+12+inch');
  });

  it('builds both links for a tool', () => {
    const l = gearLinks(skillet, { amazonTag: 'fc-20', walmart: walmartIds });
    expect(l.amazon).toContain('tag=fc-20');
    expect(l.walmart).toMatch(/^https:\/\/goto\.walmart\.com\//);
    expect(l.amazonCurated).toBe(false);
    expect(l.walmartCurated).toBe(false);
    expect(AMAZON_DISCLOSURE).toBe('As an Amazon Associate we earn from qualifying purchases.');
  });

  it('shows stores in the US, or when the region is unknown', () => {
    expect(storeRegionOk('en-US')).toBe(true);
    expect(storeRegionOk('es_US')).toBe(true);
    expect(storeRegionOk('en')).toBe(true);
    expect(storeRegionOk(undefined)).toBe(true);
    expect(storeRegionOk('en-GB')).toBe(false);
    expect(storeRegionOk('fr-CA')).toBe(false);
    expect(storeRegionOk('zh-Hans-CN')).toBe(false);
  });
});
