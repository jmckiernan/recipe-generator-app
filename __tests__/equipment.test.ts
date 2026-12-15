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
  it('has 30-60 tools with unique ids, labels and search queries', () => {
    expect(EQUIPMENT.length).toBeGreaterThanOrEqual(30);
    expect(EQUIPMENT.length).toBeLessThanOrEqual(60);
    expect(new Set(EQUIPMENT.map((e) => e.id)).size).toBe(EQUIPMENT.length);
    for (const e of EQUIPMENT) {
      expect(e.id).toMatch(/^[a-z0-9-]+$/);
      expect(e.label.length).toBeGreaterThan(1);
      expect(e.query.trim().length).toBeGreaterThan(2);
    }
  });

  it('has a well-formed hand-picked Amazon product for every tool, and no Walmart ids yet', () => {
    const asins = EQUIPMENT.map((e) => e.amazonAsin);
    for (const a of asins) expect(a).toMatch(/^[A-Z0-9]{10}$/);
    // One product per tool: a copy-paste slip would send two tools to the same page.
    expect(new Set(asins).size).toBe(asins.length);
    for (const e of EQUIPMENT) expect(e.walmartItemId ?? null).toBeNull();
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

describe('appliance tools', () => {
  const ids = (title: string, ...steps: string[]) => gearNeeds(recipe(title, ...steps)).map((n) => n.ids);

  it('adds each new tool with its label and store search', () => {
    const want: Record<string, [string, string]> = {
      'high-speed-blender': ['High-speed blender (Vitamix)', 'Vitamix blender'],
      'ninja-creami': ['Ninja Creami', 'Ninja Creami'],
      'flat-top-griddle': ['Flat-top griddle', 'outdoor flat top griddle'],
      smoker: ['Smoker / pellet grill', 'pellet grill smoker'],
      'pizza-oven': ['Pizza oven', 'outdoor pizza oven'],
      dehydrator: ['Food dehydrator', 'food dehydrator'],
      'bread-machine': ['Bread machine', 'bread machine'],
      'toaster-oven': ['Toaster oven', 'toaster oven'],
    };
    for (const [id, [label, query]] of Object.entries(want)) {
      const e = equipmentById(id)!;
      expect(e).toBeDefined();
      expect(e.label).toBe(label);
      expect(e.query).toBe(query);
      expect(e.common).toBeFalsy();
    }
  });

  it('high-speed blender wins over the plain blender', () => {
    expect(ids('Green smoothie', 'Blend everything in a high-speed blender (such as a Vitamix) until silky.')).toEqual([['high-speed-blender']]);
    expect(ids('Cashew cream', 'Blend in a Vitamix until smooth.')).toEqual([['high-speed-blender']]);
    expect(ids('Nut butter', 'Use a high-powered blender and the tamper.')).toEqual([['high-speed-blender']]);
    expect(ids('Soup', 'Blend in a Vitamix blender on high.')).toEqual([['high-speed-blender']]);
    expect(ids('Soup', 'Blend in a blender (such as a Vitamix) on high.')).toEqual([['high-speed-blender']]);
    // A later plain "blender" in the same recipe is the same machine.
    expect(ids('High-Speed Blender Tomato Soup', 'Add the tomatoes to the blender.', 'Blend 5 minutes until steaming.')).toEqual([['high-speed-blender']]);
    // Plain blender stays the cheap blender.
    expect(ids('Mango smoothie', 'Blend in a blender until smooth.')).toEqual([['blender']]);
    expect(ids('Soup', 'Purée with an immersion blender.')).toEqual([['immersion-blender']]);
    // "a high-speed blender or food processor": either works.
    expect(ids('Pesto', 'Pulse in a high-speed blender or food processor.')).toEqual([['high-speed-blender', 'food-processor']]);
  });

  it('reads the Ninja Creami and keeps the ice cream maker', () => {
    expect(ids('Ninja Creami Protein Ice Cream', 'Freeze the pint 24 hours, then spin on Lite Ice Cream.')).toEqual([['ninja-creami']]);
    expect(ids('Ice cream', 'Process the pint in the Ninja Creami.')).toEqual([['ninja-creami']]);
    expect(ids('Ice cream', 'Churn in an ice cream maker.')).toEqual([['ice-cream-maker']]);
    // "creamier" isn't a Creami.
    expect(ids('Split pea soup', 'For a creamier soup, mash some peas.')).toEqual([]);
  });

  it('tells the flat-top griddle from the stovetop griddle', () => {
    expect(ids('Flat-Top Griddle Smash Burgers', 'Heat the flat-top griddle to high.', 'Smash the balls onto the griddle.')).toEqual([['flat-top-griddle']]);
    expect(ids('Fried rice', 'Heat a Blackstone to medium-high.')).toEqual([['flat-top-griddle']]);
    expect(ids('Pancakes', 'Heat a nonstick griddle over medium.')).toEqual([['griddle']]);
    expect(ids('Pancakes', 'Heat a large skillet or griddle over medium.')).toEqual([]);
  });

  it('reads the smoker and pellet grill, never smoked or smoky food', () => {
    expect(ids('Smoker Pulled Pork', 'Smoke at 225°F for 10 hours.')).toEqual([['smoker']]);
    expect(ids('Brisket', 'Set the smoker to 250°F.')).toEqual([['smoker']]);
    expect(ids('Wings', 'Preheat the pellet grill to 375°F.')).toEqual([['smoker']]);
    expect(ids('Pellet-grilled salmon', 'Season the fish.')).toEqual([['smoker']]);
    for (const step of [
      'Toss with smoked paprika and salt.',
      'Top with smoked salmon and capers.',
      'Add the smoked sausage.',
      'Stir in the smoky chipotle sauce.',
      'Heat the oil until just smoking.',
      'A little liquid smoke goes a long way.',
    ]) {
      expect(ids('Dinner', step)).toEqual([]);
    }
    expect(ids('Smoked salmon bagel', 'Spread the cream cheese.')).toEqual([]);
  });

  it('reads the pizza oven, dehydrator, bread machine and toaster oven', () => {
    expect(ids('Pizza Oven Margherita', 'Launch into the pizza oven at 850°F.')).toEqual([['pizza-oven']]);
    expect(ids('Pizza', 'Bake on a pizza stone at 500°F.')).toEqual([['pizza-stone']]);
    expect(ids('Beef jerky', 'Dry in a food dehydrator at 160°F for 5 hours.')).toEqual([['dehydrator']]);
    expect(ids('Apple chips', 'Arrange on the dehydrator trays.')).toEqual([['dehydrator']]);
    expect(ids('Bread Machine Sandwich Loaf', 'Add the water, then the flour and yeast.')).toEqual([['bread-machine']]);
    expect(ids('Loaf', 'Put everything in the bread machine on the basic setting.')).toEqual([['bread-machine']]);
    expect(ids('Toaster Oven Salmon', 'Heat the toaster oven to 400°F.', 'Bake 12 minutes.')).toEqual([['toaster-oven']]);
    expect(ids('Nachos', 'Bake in the toaster oven 5 minutes.')).toEqual([['toaster-oven']]);
  });

  it('a toaster oven next to the regular oven is a choice, and nothing else fires', () => {
    expect(ids('Chicken caprese sandwich', 'Heat the oven or toaster oven to 400°F.')).toEqual([]);
    expect(ids('Toast', 'Toast the bread in the toaster.', 'Bake in the oven at 350°F.')).toEqual([]);
  });

  it('still reads the existing appliances in W-style recipes', () => {
    expect(ids('Air Fryer Salmon Bites', 'Air fry at 400°F for 8 minutes.')).toEqual([['air-fryer']]);
    expect(ids('Instant Pot Chicken Curry', 'Lock the lid and cook at high pressure for 8 minutes.')).toEqual([['pressure-cooker']]);
    expect(ids('Rice Cooker Jambalaya', 'Add everything to the rice cooker and press Cook.')).toEqual([['rice-cooker']]);
    expect(ids('Sous Vide Steak', 'Seal the steak and cook in a 131°F water bath.')).toEqual([['sous-vide']]);
    expect(ids('Bread', 'Knead with the dough hook of a stand mixer, then bake in a Dutch oven.')).toEqual([['stand-mixer'], ['dutch-oven']]);
    expect(ids('Waffle Iron Hash Browns', 'Heat the waffle iron.')).toEqual([['waffle-iron']]);
    expect(ids('Steak', 'Sear in a cast iron skillet.')).toEqual([['cast-iron-skillet']]);
    expect(ids('Falafel', 'Pulse in a food processor.')).toEqual([['food-processor']]);
  });
});

describe('pressure and slow cooker phrases with no appliance named', () => {
  const ids = (...steps: string[]) => gearIds(recipe('Dinner', ...steps));

  it('reads pressure-cooker settings', () => {
    expect(ids('Close the lid and cook at high pressure for 25 minutes.')).toEqual(['pressure-cooker']);
    expect(ids('Set to Manual/High Pressure for 8 minutes, then release naturally.')).toEqual(['pressure-cooker']);
    expect(ids('Select Manual / High Pressure and set the time.')).toEqual(['pressure-cooker']);
    expect(ids('High Pressure for 12 minutes, then quick release.')).toEqual(['pressure-cooker']);
    expect(ids('Serve the pressure-cooked beans warm.')).toEqual(['pressure-cooker']);
    expect(gearIds(recipe('Pressure-Cooked Black Beans', 'Rinse the beans.'))).toEqual(['pressure-cooker']);
  });

  it('reads slow cooking on low or high', () => {
    expect(ids('Slow cook on low for 8 hours.')).toEqual(['slow-cooker']);
    expect(ids('Cover and slow-cook on high 4 hours.')).toEqual(['slow-cooker']);
    expect(ids('Slow cook the beef on low until tender.')).toEqual(['slow-cooker']);
  });

  it("doesn't over-match", () => {
    expect(ids('Rinse the greens under high pressure water.')).toEqual([]);
    expect(ids('Spray the grates clean with a high pressure hose before cooking.')).toEqual([]);
    expect(ids('Cook the steak over high heat; pressure from the spatula helps it brown.')).toEqual([]);
    expect(ids('Sear the steak over high heat.')).toEqual([]);
    expect(ids('Slow cook the onions on low heat for 40 minutes.')).toEqual([]);
    expect(ids('Cook slowly on low heat, stirring.')).toEqual([]);
    expect(ids('Press the tofu under a heavy pan.')).toEqual([]);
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
    expect(needLabel({ ids: ['ninja-creami'] })).toBe('Ninja Creami');
    expect(needLabel({ ids: ['smoker'] })).toBe('smoker / pellet grill');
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
    const u = new URL(amazonUrl({ ...skillet, amazonAsin: null }));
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
    // The skillet has a hand-picked Amazon product; Walmart still falls back to a search.
    expect(l.amazon).toMatch(/^https:\/\/www\.amazon\.com\/dp\/[A-Z0-9]{10}\?tag=fc-20$/);
    expect(l.amazonCurated).toBe(true);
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
