// Kitchen gear (equipment filter + "get the gear" links).
//
// A fixed list of special tools, and rules that read a recipe's title, steps and
// notes to work out which of them it needs. The basics every kitchen has are never
// flagged: pots, pans and skillets, knives, a cutting board, bowls, the oven and
// broiler, the stovetop, a microwave, a toaster, a whisk, spatulas, tongs, a ladle,
// a grater, a colander or strainer, a plain baking dish, foil and parchment.
//
// Rules, in order:
// - A tool counts when its name appears in the title (title rules) or in a step.
// - "No skewers needed", "without a blender": not needed.
// - "(cast iron is best)", "a wire rack if you have one", "(optional)": nice to have, not needed.
// - "a large skillet or wok", "a Dutch oven or heavy pot", "a knife or food processor":
//   the other choice is a basic, so the tool isn't needed.
// - "a hand mixer or stand mixer", "an immersion blender (or a blender)": either tool
//   works. That's one need, met by owning any of them.
//
// Curated product ids: each tool can carry an Amazon ASIN and a Walmart item id. They
// are empty on purpose. The owner fills in hand-picked products later (see README,
// "Kitchen gear and affiliate links"); until then the links go to a store search for
// `query`. Never invent ids here.

import type { Recipe } from './types';
import { t, type TKey } from '../i18n';

export interface Equipment {
  /** Stable id, stored in the profile. Never rename one. */
  id: string;
  /** How it reads in the app: "Air fryer". */
  label: string;
  /** Matches in steps and notes (lowercase text). Keep the patterns specific. */
  patterns: RegExp[];
  /** Matches in the title only, e.g. "Waffles" needs a waffle iron. */
  titlePatterns?: RegExp[];
  /** A good store search for this tool when there's no curated product. */
  query: string;
  /** Most kitchens have one: ticked to start with in "My kitchen gear". */
  common?: boolean;
  /** For making drinks: listed in "My kitchen gear" only when drinks are on. */
  bar?: boolean;
  /** Hand-picked Amazon product (10-character ASIN). Filled in by the owner; empty for now. */
  amazonAsin?: string | null;
  /** Hand-picked Walmart product (the number in walmart.com/ip/.../<id>). Filled in by the owner; empty for now. */
  walmartItemId?: string | null;
}

export const EQUIPMENT: Equipment[] = [
  // Appliances
  {
    id: 'air-fryer',
    label: 'Air fryer',
    patterns: [/\bair[ -]?fr(y|ier|yer|ied|ying)\b/],
    titlePatterns: [/\bair[ -]?fr(y|ier|yer|ied|ying)\b/],
    query: 'air fryer 6 quart',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'slow-cooker',
    label: 'Slow cooker',
    patterns: [
      /\bslow[ -]cooker\b/,
      /\bcrock[ -]?pot\b/,
      // "slow cook on low for 8 hours" with no appliance named. Not "on low heat" (that's the stove).
      /\bslow[ -]cook(?:s|ed|ing)?\s+(?:[a-z]+\s+){0,3}?on (?:low|high)\b(?!\s+heat)/,
    ],
    titlePatterns: [/\bslow[ -]cook(er|ed)?\b/, /\bcrock[ -]?pot\b/],
    query: 'slow cooker 6 quart',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'pressure-cooker',
    label: 'Instant Pot / pressure cooker',
    patterns: [
      /\binstant pot\b/,
      /\bpressure[ -]cook(er|ers|ing|ed|s)?\b/,
      /\bmulti-?cooker\b/,
      // Pressure-cooker settings with no appliance named: "Manual/High Pressure",
      // "cook at high pressure for 25 minutes", "High Pressure for 8 minutes".
      // Not "rinse under high pressure" or "the high pressure of a hot wok".
      /\bmanual\s*(?:\/|or)\s*(?:high |low )?pressure\b/,
      /\b(?:cook|cooks|cooking|select|set it|program it)\b[^,]{0,30}?\b(?:on|at|to) (?:high|low) pressure\b/,
      /\b(?:high|low) pressure (?:for )?(?:about )?\d/,
    ],
    titlePatterns: [/\binstant pot\b/, /\bpressure[ -]cook(er|ed)?\b/],
    query: 'electric pressure cooker 6 quart',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'rice-cooker',
    label: 'Rice cooker',
    patterns: [/\brice cooker\b/],
    query: 'rice cooker',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'blender',
    label: 'Blender',
    // "immersion blender" and "stick blender" are their own tool.
    patterns: [/(?<!immersion |stick |hand )\bblender\b/],
    titlePatterns: [/(?<!immersion |stick |hand )\bblender\b/, /\bsmoothies?\b/],
    query: 'countertop blender',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'high-speed-blender',
    label: 'High-speed blender (Vitamix)',
    // Wins over the plain blender: "high-speed blender" starts before "blender", and a
    // recipe that needs one doesn't also list a plain blender (see SUBSUMES).
    patterns: [/\bhigh[ -]?(?:speed|powered|power) blenders?\b/, /\bvitamix(?: blenders?)?\b/],
    titlePatterns: [/\bhigh[ -]?(?:speed|powered|power) blender\b/, /\bvitamix\b/],
    query: 'Vitamix blender',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'immersion-blender',
    label: 'Immersion blender',
    patterns: [/\b(immersion|stick|hand) blender\b/],
    query: 'immersion blender',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'food-processor',
    label: 'Food processor',
    patterns: [/\bfood processor\b/],
    query: 'food processor 8 cup',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'stand-mixer',
    label: 'Stand mixer',
    patterns: [/\bstand mixer\b/],
    query: 'stand mixer',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'hand-mixer',
    label: 'Hand mixer',
    patterns: [/\b(hand|electric) mixer\b/],
    query: 'electric hand mixer',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'waffle-iron',
    label: 'Waffle iron',
    patterns: [/\bwaffle (iron|maker)\b/],
    titlePatterns: [/\bwaffles?\b/],
    query: 'waffle maker',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'panini-press',
    label: 'Panini press',
    patterns: [/\b(panini|sandwich) (press|maker|grill)\b/],
    query: 'panini press',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'deep-fryer',
    label: 'Deep fryer',
    patterns: [/\b(deep|electric) fryer\b/],
    query: 'electric deep fryer',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'sous-vide',
    label: 'Sous vide',
    patterns: [/\bsous[ -]vide\b/],
    titlePatterns: [/\bsous[ -]vide\b/],
    query: 'sous vide immersion circulator',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'ice-cream-maker',
    label: 'Ice cream maker',
    patterns: [/\bice[ -]cream (maker|machine)\b/],
    query: 'ice cream maker',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'ninja-creami',
    label: 'Ninja Creami',
    // \b keeps "creamier" and "creamy" out.
    patterns: [/\b(?:ninja )?creami\b/],
    titlePatterns: [/\b(?:ninja )?creami\b/],
    query: 'Ninja Creami',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'bread-machine',
    label: 'Bread machine',
    patterns: [/\bbread (?:machine|maker)s?\b/],
    titlePatterns: [/\bbread (?:machine|maker)\b/],
    query: 'bread machine',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'dehydrator',
    label: 'Food dehydrator',
    patterns: [/\b(?:food )?dehydrators?\b/],
    titlePatterns: [/\bdehydrator\b/],
    query: 'food dehydrator',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'toaster-oven',
    label: 'Toaster oven',
    // The regular oven is a basic, so "the oven or toaster oven" needs neither.
    patterns: [/\btoaster[ -]ovens?\b/],
    titlePatterns: [/\btoaster[ -]oven\b/],
    query: 'toaster oven',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'outdoor-grill',
    label: 'Grill',
    patterns: [
      /\b(gas|charcoal|outdoor) grill\b/,
      /\b(heat|preheat|light|oil|clean) (a|the|your) grill\b(?! pan| basket)/,
      /\bon (a|the) grill\b(?! pan| basket)/,
      /\bgrill grates?\b/,
    ],
    query: 'gas grill',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'smoker',
    label: 'Smoker / pellet grill',
    // Only the appliance: never "smoked paprika", "smoked salmon", "smoky", "until smoking".
    patterns: [/\bsmokers?\b/, /\bpellet (?:grill|smoker)s?\b/, /\btraeger\b/],
    titlePatterns: [/\bsmoker\b/, /\bpellet[ -]grill(?:ed)?\b/, /\btraeger\b/],
    query: 'pellet grill smoker',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'flat-top-griddle',
    label: 'Flat-top griddle',
    // The outdoor kind (Blackstone). The stovetop griddle pan is `griddle`.
    patterns: [/\b(?:flat[ -]?top|outdoor) griddles?\b/, /\bblackstone(?: griddles?)?\b/],
    titlePatterns: [/\bflat[ -]?top griddle\b/, /\bblackstone\b/],
    query: 'outdoor flat top griddle',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'pizza-oven',
    label: 'Pizza oven',
    patterns: [/\b(?:outdoor |wood[ -]fired )?pizza ovens?\b/, /\booni\b/],
    titlePatterns: [/\bpizza oven\b/, /\booni\b/],
    query: 'outdoor pizza oven',
    amazonAsin: null,
    walmartItemId: null,
  },
  // Pans and bakeware
  {
    id: 'cast-iron-skillet',
    label: 'Cast iron skillet',
    patterns: [/\bcast[ -]iron (skillet|pan|frying pan)\b/],
    query: 'cast iron skillet 12 inch',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'dutch-oven',
    label: 'Dutch oven',
    patterns: [/\bdutch oven\b/],
    query: 'enameled dutch oven 6 quart',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'wok',
    label: 'Wok',
    patterns: [/\bwok\b/],
    query: 'carbon steel wok 14 inch',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'grill-pan',
    label: 'Grill pan',
    patterns: [/\bgrill pan\b/],
    query: 'cast iron grill pan',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'griddle',
    label: 'Griddle',
    patterns: [/\bgriddle\b(?! (2|two) sandwiches)/],
    query: 'nonstick griddle pan',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'sheet-pan',
    label: 'Sheet pan',
    patterns: [/\bsheet pans?\b/, /\b(rimmed )?baking sheets?\b/, /\bcookie sheets?\b/],
    titlePatterns: [/\bsheet[ -]pan\b/],
    query: 'half sheet pan aluminum',
    common: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'baking-dish-9x13',
    label: '9x13 baking dish',
    patterns: [/\b(9 ?x ?13|13 ?x ?9|9-by-13|9 by 13)(-inch)?\b/],
    query: '9x13 glass baking dish',
    common: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'baking-dish-8x8',
    label: '8x8 baking dish',
    patterns: [/\b(8 ?x ?8|9 ?x ?9)(-inch)?\b/, /\b(8|9)-inch square\b/],
    query: '8x8 baking dish',
    common: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'loaf-pan',
    label: 'Loaf pan',
    patterns: [/\bloaf pan\b/, /\b9 ?x ?5(-inch)? (loaf )?pan\b/],
    query: 'loaf pan 9x5',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'muffin-tin',
    label: 'Muffin tin',
    patterns: [/\b(muffin|cupcake) (tin|pan|cups?)\b/],
    query: 'muffin pan 12 cup',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'pie-dish',
    label: 'Pie dish',
    patterns: [/\bpie (dish|plate|pan)\b/],
    query: 'glass pie dish 9 inch',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'cake-pan',
    label: 'Round cake pan',
    patterns: [/\b(round )?cake pans?\b/],
    query: 'round cake pan 9 inch',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'springform-pan',
    label: 'Springform pan',
    patterns: [/\bspringform\b/],
    query: 'springform pan 9 inch',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'bundt-pan',
    label: 'Bundt pan',
    patterns: [/\bbundt\b/],
    query: 'bundt pan',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'ramekins',
    label: 'Ramekins',
    patterns: [/\bramekins?\b/],
    query: 'ramekins 8 oz set',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'roasting-pan',
    label: 'Roasting pan',
    patterns: [/\broasting pan\b/],
    query: 'roasting pan with rack',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'pizza-stone',
    label: 'Pizza stone',
    patterns: [/\bpizza (stone|steel)\b/, /\bbaking (stone|steel)\b/],
    query: 'pizza stone',
    amazonAsin: null,
    walmartItemId: null,
  },
  // Tools
  {
    id: 'kitchen-scale',
    label: 'Kitchen scale',
    patterns: [/\b(kitchen|digital|food) scale\b/],
    query: 'digital kitchen scale',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'meat-thermometer',
    label: 'Meat thermometer',
    // "until an instant-read thermometer reads 165°F" is a check you can also do by eye
    // (cut one open), so only a thermometer the recipe is built around counts.
    patterns: [/\b(meat|probe|leave-in|oven-safe) thermometer\b/],
    query: 'instant read meat thermometer',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'candy-thermometer',
    label: 'Candy / deep-fry thermometer',
    patterns: [/\b(candy|deep-fry|deep fry|frying|clip-on|sugar) thermometer\b/],
    query: 'candy deep fry thermometer',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'mandoline',
    label: 'Mandoline',
    patterns: [/\bmandoline\b/],
    query: 'mandoline slicer',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'spiralizer',
    label: 'Spiralizer',
    patterns: [/\bspiralizer\b/, /\bspiralize\b/],
    query: 'vegetable spiralizer',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'skewers',
    label: 'Skewers',
    patterns: [/\b(wooden |metal |bamboo )?skewers?\b(?! inserted| comes| into the (center|middle))/],
    query: 'metal skewers',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'steamer-basket',
    label: 'Steamer basket',
    patterns: [/\b(steamer basket|bamboo steamer|steamer insert)\b/],
    query: 'steamer basket stainless',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'mortar-pestle',
    label: 'Mortar and pestle',
    patterns: [/\bmortar and pestle\b/, /\bmolcajete\b/],
    query: 'mortar and pestle',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'spice-grinder',
    label: 'Spice grinder',
    patterns: [/\b(spice|coffee) grinder\b/],
    query: 'electric spice grinder',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'tortilla-press',
    label: 'Tortilla press',
    patterns: [/\btortilla press\b/],
    query: 'tortilla press',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'rolling-pin',
    label: 'Rolling pin',
    patterns: [/\brolling pin\b/],
    query: 'rolling pin',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'pasta-machine',
    label: 'Pasta machine',
    patterns: [/\bpasta (machine|roller|maker)\b/],
    query: 'pasta maker machine',
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'kitchen-torch',
    label: 'Kitchen torch',
    patterns: [/\b(kitchen|culinary|blow|cooking) torch\b/],
    query: 'kitchen torch',
    amazonAsin: null,
    walmartItemId: null,
  },

  // Drinks. A jar with a tight lid stands in for a shaker, a measuring spoon for a jigger,
  // a wooden spoon for a muddler: the drink steps say so.
  {
    id: 'bar-shaker',
    label: 'Shaker',
    patterns: [/\b(cocktail|drink|drinks|boston|cobbler|bar) shaker\b/, /\bshaker tins?\b/, /\bin a shaker\b/],
    query: 'drink shaker',
    bar: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'jigger',
    label: 'Jigger',
    patterns: [/\bjigger\b/],
    query: 'jigger measuring cup',
    bar: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'muddler',
    label: 'Muddler',
    patterns: [/\bmuddler\b/],
    query: 'muddler',
    bar: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'mixing-glass',
    label: 'Mixing glass',
    patterns: [/\bmixing glass\b/],
    query: 'mixing glass',
    bar: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'bar-spoon',
    label: 'Bar spoon',
    patterns: [/\bbar ?spoon\b/],
    query: 'bar spoon',
    bar: true,
    amazonAsin: null,
    walmartItemId: null,
  },
  {
    id: 'hawthorne-strainer',
    label: 'Hawthorne strainer',
    patterns: [/\b(hawthorne|cocktail|julep|bar) strainer\b/],
    query: 'hawthorne strainer',
    bar: true,
    amazonAsin: null,
    walmartItemId: null,
  },
];

const BY_ID = new Map(EQUIPMENT.map((e) => [e.id, e]));

export function equipmentById(id: string): Equipment | undefined {
  return BY_ID.get(id);
}

/** What "My kitchen gear" starts with before you've set it: the tools most kitchens have. */
export const COMMON_GEAR: string[] = EQUIPMENT.filter((e) => e.common).map((e) => e.id);

/** One thing a recipe needs. Several ids = any one of them works ("hand mixer or stand mixer"). */
export interface GearNeed {
  ids: string[];
}

interface Mention {
  id: string;
  start: number;
  end: number;
}

// "a large skillet or wok", "or a heavy pot": a choice right next to the tool. Up to three
// plain words between, so "salt or pepper and move to the slow cooker" isn't a choice.
const OR_BEFORE = /\bor\s+(?:[a-z][\w'’-]*\s+){0,3}$/;
const OR_AFTER = /^[\s,)]*\(?\s*or\b/;
// Two tools with an "or" between them: either one works. Not "3 or 4 minutes".
// "Spiralize the zucchini, or use a vegetable peeler": another way, later in the clause.
const ALT_AFTER = /^[^.;|]{0,50}?\bor (use|cut|slice|shred|grate|chop|mash|whisk|stir|mix|knead|pound|by hand|with a fork)\b/;
const OR_BETWEEN = /(?<!\d\s?)\bor\b(?!\s*\d)/;
// "No skewers needed", "without a blender", "no need for a food processor".
// "If you use a countertop blender, work in batches": an aside about another way.
const NEG_BEFORE =
  /\b(no|without( an?| the)?|no need for( an?| the)?|instead of( an?| the)?|don'?t need( an?| the)?|if you (use|have|don'?t have|prefer)( an?| the)?)\s+(?:[a-z-]+\s+){0,2}$/;
const NEG_AFTER = /^\s*(is not |isn'?t )?(not )?(needed|required)\b/;
// "(cast iron is best)", "a wire rack if you have one", "(optional)".
const SOFT_AFTER = /^(?:(?! and )[^.;|(,]){0,24}?\b(if you have (one|it|them)|is best|works best)\b|^\s*\(optional\)/;

function sentences(text: string): string[] {
  return text.split(/[.;!?|\n]+(?:\s|$)/).filter(Boolean);
}

function mentionsIn(sentence: string): Mention[] {
  const all: Mention[] = [];
  for (const e of EQUIPMENT) {
    for (const p of e.patterns) {
      const re = new RegExp(p.source, 'g');
      let m: RegExpExecArray | null;
      while ((m = re.exec(sentence))) {
        all.push({ id: e.id, start: m.index, end: m.index + m[0].length });
      }
    }
  }
  // Overlapping matches: keep the earliest, then the longest.
  all.sort((a, b) => a.start - b.start || b.end - a.end);
  const out: Mention[] = [];
  for (const m of all) if (!out.some((o) => m.start < o.end && o.start < m.end)) out.push(m);
  return out;
}

function insideParens(before: string): boolean {
  return before.lastIndexOf('(') > before.lastIndexOf(')');
}

/** The needs in one sentence of steps or notes. */
function needsInSentence(sentence: string): GearNeed[] {
  const ms = mentionsIn(sentence).filter((m) => {
    const before = sentence.slice(0, m.start);
    const after = sentence.slice(m.end);
    if (NEG_BEFORE.test(before) || NEG_AFTER.test(after) || SOFT_AFTER.test(after)) return false;
    // "(cast iron is best)": an aside. "(or in a blender)" is still a choice, and
    // "a blender (such as a Vitamix)" names the kind you need.
    if (insideParens(before) && !/\(\s*(or|such as|like)\b[^)]*$/.test(before)) return false;
    return true;
  });
  // Group tools joined by "or" (each with the next one).
  const group = ms.map((_, i) => i);
  const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
  for (let i = 0; i + 1 < ms.length; i++) {
    const between = sentence.slice(ms[i].end, ms[i + 1].start);
    if (between.length <= 60 && OR_BETWEEN.test(between)) group[find(i + 1)] = find(i);
  }
  const needs: GearNeed[] = [];
  ms.forEach((m, i) => {
    if (find(i) !== i) return;
    const ids = [...new Set(ms.filter((_, j) => find(j) === i).map((o) => o.id))];
    const members = ms.filter((_, j) => find(j) === i);
    if (members.length === 1) {
      // A choice with something that isn't on the list (a skillet, a heavy pot, a fork):
      // the tool isn't needed.
      const after = sentence.slice(m.end);
      if (OR_BEFORE.test(sentence.slice(0, m.start)) || OR_AFTER.test(after) || ALT_AFTER.test(after)) return;
    }
    needs.push({ ids });
  });
  return needs;
}

function key(n: GearNeed): string {
  return [...n.ids].sort().join('+');
}

/** Drop duplicates, and a choice that's already covered by a plain need ("wok" and "wok or skillet"). */
function tidy(needs: GearNeed[]): GearNeed[] {
  const out: GearNeed[] = [];
  const seen = new Set<string>();
  for (const n of needs) {
    const ids = [...new Set(n.ids)];
    const k = key({ ids });
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ ids });
  }
  const singles = new Set(out.filter((n) => n.ids.length === 1).map((n) => n.ids[0]));
  return out.filter((n) => n.ids.length === 1 || !n.ids.some((id) => singles.has(id)));
}

/**
 * A tool that does another's job: a recipe that needs a high-speed blender doesn't also
 * list a plain blender ("Smoothie" in the title, "blend until smooth" in a later step).
 */
const SUBSUMES: Record<string, string> = {
  'high-speed-blender': 'blender',
  'flat-top-griddle': 'griddle',
};

function applySubsumes(needs: GearNeed[]): GearNeed[] {
  const singles = new Set(needs.filter((n) => n.ids.length === 1).map((n) => n.ids[0]));
  let out = needs;
  for (const [big, small] of Object.entries(SUBSUMES)) {
    if (!singles.has(big)) continue;
    out = out
      .filter((n) => !(n.ids.length === 1 && n.ids[0] === small))
      .map((n) => (n.ids.includes(small) ? { ids: [...new Set(n.ids.map((id) => (id === small ? big : id)))] } : n));
  }
  return out === needs ? needs : tidy(out);
}

const cache = new WeakMap<object, GearNeed[]>();

/** The special gear a recipe needs, from its title, steps and notes. Basics are never listed. */
export function gearNeeds(recipe: Pick<Recipe, 'title' | 'steps'> & { notes?: string }): GearNeed[] {
  const hit = cache.get(recipe);
  if (hit) return hit;
  const needs: GearNeed[] = [];
  const title = (recipe.title ?? '').toLowerCase();
  for (const e of EQUIPMENT) {
    if (e.titlePatterns?.some((p) => p.test(title))) needs.push({ ids: [e.id] });
  }
  const text = [...(recipe.steps ?? []), recipe.notes ?? ''].join('\n').toLowerCase().replace(/[‐‑–]/g, '-');
  for (const s of sentences(text)) needs.push(...needsInSentence(s));
  const out = applySubsumes(tidy(needs));
  cache.set(recipe, out);
  return out;
}

/** The ids a recipe needs, one per need (the first choice of a "this or that"). */
export function gearIds(recipe: Pick<Recipe, 'title' | 'steps'> & { notes?: string }): string[] {
  return gearNeeds(recipe).map((n) => n.ids[0]);
}

/** Needs you can't meet with the gear you have. `owned` undefined = gear not set, nothing is missing. */
export function missingGear(recipe: Pick<Recipe, 'title' | 'steps'> & { notes?: string }, owned: string[] | undefined): GearNeed[] {
  if (!owned) return [];
  const have = new Set(owned);
  return gearNeeds(recipe).filter((n) => !n.ids.some((id) => have.has(id)));
}

/** A tool's name inside a sentence: "air fryer", but "Instant Pot / pressure cooker" and "Ninja Creami". */
export function lowerLabel(label: string): string {
  return /^(Instant Pot|Ninja)/.test(label) ? label : label.replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase());
}

/**
 * A tool's name as shown, in the app's language ("Air fryer" / "Freidora de aire").
 * `label` and the id stay English: they're what recipes are matched and stored by.
 */
export function gearLabel(id: string): string {
  const key = `tonight.equipment.${id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}` as TKey;
  const label = t(key);
  return label === key ? (equipmentById(id)?.label ?? id) : label;
}

/** "air fryer", "hand mixer or stand mixer". */
export function needLabel(n: GearNeed): string {
  return n.ids.map((id) => lowerLabel(gearLabel(id))).join(t('tonight.gear.or'));
}

/** The small tag on a recipe card: "needs: air fryer", "needs: wok, mandoline". */
export function needsTag(missing: GearNeed[]): string | undefined {
  if (!missing.length) return undefined;
  const names = missing.slice(0, 2).map(needLabel);
  return `${t('tonight.gear.needsTag', { names: names.join(', ') })}${missing.length > 2 ? ` +${missing.length - 2}` : ''}`;
}

/** The gear you've marked, cleaned: known ids only, each once. */
export function cleanGear(ids: unknown): string[] | undefined {
  if (!Array.isArray(ids)) return undefined;
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && BY_ID.has(id)))];
}
