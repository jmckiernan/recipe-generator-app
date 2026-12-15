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
  /** Hand-picked Amazon product (10-character ASIN): a well-rated, mid-priced pick per tool (December 2026). Null falls back to a search. */
  amazonAsin?: string | null;
  /** Hand-picked Walmart product (the number in walmart.com/ip/.../<id>). Filled in by the owner; empty for now. */
  walmartItemId?: string | null;
  /**
   * An everyday basic (skillet, whisk, colander) from the Kitchen basics kit. Never matched
   * in recipes, never in My kitchen gear, the gear filter or search: only on the Kitchen
   * basics page and the gear wishlist. See BASIC_GEAR.
   */
  basic?: boolean;
}

export const EQUIPMENT: Equipment[] = [
  // Appliances
  {
    id: 'air-fryer',
    label: 'Air fryer',
    patterns: [/\bair[ -]?fr(y|ier|yer|ied|ying)\b/],
    titlePatterns: [/\bair[ -]?fr(y|ier|yer|ied|ying)\b/],
    query: 'air fryer 6 quart',
    // Cosori TurboBlaze Air Fryer 6 Qt
    amazonAsin: 'B0C33CHG99',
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
    // Crock-Pot Oval Manual Slow Cooker 7-Quart
    amazonAsin: 'B003OAJGJO',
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
    // Instant Pot Duo 6 Qt 7-in-1 Electric Pressure Cooker
    amazonAsin: 'B00FLYWNYQ',
    walmartItemId: null,
  },
  {
    id: 'rice-cooker',
    label: 'Rice cooker',
    patterns: [/\brice cooker\b/],
    query: 'rice cooker',
    // Aroma 20-cup digital rice cooker
    amazonAsin: 'B0055FSN0Y',
    walmartItemId: null,
  },
  {
    id: 'blender',
    label: 'Blender',
    // "immersion blender" and "stick blender" are their own tool.
    patterns: [/(?<!immersion |stick |hand )\bblender\b/],
    titlePatterns: [/(?<!immersion |stick |hand )\bblender\b/, /\bsmoothies?\b/],
    query: 'countertop blender',
    // Ninja Professional Blender
    amazonAsin: 'B00NGV4506',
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
    // Vitamix VX1 blender
    amazonAsin: 'B0G6FR8V9Y',
    walmartItemId: null,
  },
  {
    id: 'immersion-blender',
    label: 'Immersion blender',
    patterns: [/\b(immersion|stick|hand) blender\b/],
    query: 'immersion blender',
    // KitchenAid Variable Speed Corded Hand Blender
    amazonAsin: 'B0BWNXZWHJ',
    walmartItemId: null,
  },
  {
    id: 'food-processor',
    label: 'Food processor',
    patterns: [/\bfood processor\b/],
    query: 'food processor 8 cup',
    // Ninja Professional Plus Food Processor
    amazonAsin: 'B089TP3K77',
    walmartItemId: null,
  },
  {
    id: 'stand-mixer',
    label: 'Stand mixer',
    patterns: [/\bstand mixer\b/],
    query: 'stand mixer',
    // KitchenAid Classic Series 4.5 Quart Tilt-Head Stand Mixer K45SS
    amazonAsin: 'B003OXNBYC',
    walmartItemId: null,
  },
  {
    id: 'hand-mixer',
    label: 'Hand mixer',
    patterns: [/\b(hand|electric) mixer\b/],
    query: 'electric hand mixer',
    // KitchenAid 5 Ultra Power Speed Hand Mixer
    amazonAsin: 'B0CFYX3946',
    walmartItemId: null,
  },
  {
    id: 'waffle-iron',
    label: 'Waffle iron',
    patterns: [/\bwaffle (iron|maker)\b/],
    titlePatterns: [/\bwaffles?\b/],
    query: 'waffle maker',
    // Cuisinart Waffle Maker
    amazonAsin: 'B00006JKZN',
    walmartItemId: null,
  },
  {
    id: 'panini-press',
    label: 'Panini press',
    patterns: [/\b(panini|sandwich) (press|maker|grill)\b/],
    query: 'panini press',
    // Hamilton Beach Electric Panini Press Grill with Locking Lid
    amazonAsin: 'B00E134JJ0',
    walmartItemId: null,
  },
  {
    id: 'deep-fryer',
    label: 'Deep fryer',
    patterns: [/\b(deep|electric) fryer\b/],
    query: 'electric deep fryer',
    // Hamilton Beach 4.5 Liter Professional Style Electric Deep Fryer
    amazonAsin: 'B00PXAZTKI',
    walmartItemId: null,
  },
  {
    id: 'sous-vide',
    label: 'Sous vide',
    patterns: [/\bsous[ -]vide\b/],
    titlePatterns: [/\bsous[ -]vide\b/],
    query: 'sous vide immersion circulator',
    // Inkbird WIFI Sous Vide Cooker ISV-100W
    amazonAsin: 'B07RNWJZNR',
    walmartItemId: null,
  },
  {
    id: 'ice-cream-maker',
    label: 'Ice cream maker',
    patterns: [/\bice[ -]cream (maker|machine)\b/],
    query: 'ice cream maker',
    // Cuisinart 1.5-Quart Ice Cream Maker
    amazonAsin: 'B003KYSLMW',
    walmartItemId: null,
  },
  {
    id: 'ninja-creami',
    label: 'Ninja Creami',
    // \b keeps "creamier" and "creamy" out.
    patterns: [/\b(?:ninja )?creami\b/],
    titlePatterns: [/\b(?:ninja )?creami\b/],
    query: 'Ninja Creami',
    // Ninja CREAMi 7-in-1 Ice Cream Maker
    amazonAsin: 'B09QV24FFZ',
    walmartItemId: null,
  },
  {
    id: 'bread-machine',
    label: 'Bread machine',
    patterns: [/\bbread (?:machine|maker)s?\b/],
    titlePatterns: [/\bbread (?:machine|maker)\b/],
    query: 'bread machine',
    // Elite Gourmet 2 Lb Automatic Bread Maker
    amazonAsin: 'B08BSP4GL1',
    walmartItemId: null,
  },
  {
    id: 'dehydrator',
    label: 'Food dehydrator',
    patterns: [/\b(?:food )?dehydrators?\b/],
    titlePatterns: [/\bdehydrator\b/],
    query: 'food dehydrator',
    // Cosori Food Dehydrator
    amazonAsin: 'B09GFVL7QX',
    walmartItemId: null,
  },
  {
    id: 'toaster-oven',
    label: 'Toaster oven',
    // The regular oven is a basic, so "the oven or toaster oven" needs neither.
    patterns: [/\btoaster[ -]ovens?\b/],
    titlePatterns: [/\btoaster[ -]oven\b/],
    query: 'toaster oven',
    // Hamilton Beach Easy Reach 6 Slice Countertop Convection Toaster Oven
    amazonAsin: 'B07D1KQ9HF',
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
    // Weber Spirit E-310 Gas Grill
    amazonAsin: 'B0DPH6NNTB',
    walmartItemId: null,
  },
  {
    id: 'smoker',
    label: 'Smoker / pellet grill',
    // Only the appliance: never "smoked paprika", "smoked salmon", "smoky", "until smoking".
    patterns: [/\bsmokers?\b/, /\bpellet (?:grill|smoker)s?\b/, /\btraeger\b/],
    titlePatterns: [/\bsmoker\b/, /\bpellet[ -]grill(?:ed)?\b/, /\btraeger\b/],
    query: 'pellet grill smoker',
    // Pit Boss 500 FB2 pellet grill and smoker
    amazonAsin: 'B0D7D9PJZ7',
    walmartItemId: null,
  },
  {
    id: 'flat-top-griddle',
    label: 'Flat-top griddle',
    // The outdoor kind (Blackstone). The stovetop griddle pan is `griddle`.
    patterns: [/\b(?:flat[ -]?top|outdoor) griddles?\b/, /\bblackstone(?: griddles?)?\b/],
    titlePatterns: [/\bflat[ -]?top griddle\b/, /\bblackstone\b/],
    query: 'outdoor flat top griddle',
    // Blackstone 1517 Original 28" Omnivore Griddle
    amazonAsin: 'B009971BM6',
    walmartItemId: null,
  },
  {
    id: 'pizza-oven',
    label: 'Pizza oven',
    patterns: [/\b(?:outdoor |wood[ -]fired )?pizza ovens?\b/, /\booni\b/],
    titlePatterns: [/\bpizza oven\b/, /\booni\b/],
    query: 'outdoor pizza oven',
    // Ninja Artisan Pizza Oven
    amazonAsin: 'B0DWTFBFWT',
    walmartItemId: null,
  },
  // Pans and bakeware
  {
    id: 'cast-iron-skillet',
    label: 'Cast iron skillet',
    patterns: [/\bcast[ -]iron (skillet|pan|frying pan)\b/],
    query: 'cast iron skillet 12 inch',
    // Lodge Pre-Seasoned Cast Iron Skillet
    amazonAsin: 'B00006JSUB',
    walmartItemId: null,
  },
  {
    id: 'dutch-oven',
    label: 'Dutch oven',
    patterns: [/\bdutch oven\b/],
    query: 'enameled dutch oven 6 quart',
    // Amazon Basics Enameled Cast Iron Dutch Oven Pot With Lid
    amazonAsin: 'B073Q9WV8S',
    walmartItemId: null,
  },
  {
    id: 'wok',
    label: 'Wok',
    patterns: [/\bwok\b/],
    query: 'carbon steel wok 14 inch',
    // Souped Up Recipes 12.5" carbon steel wok
    amazonAsin: 'B07RJ39JVL',
    walmartItemId: null,
  },
  {
    id: 'grill-pan',
    label: 'Grill pan',
    patterns: [/\bgrill pan\b/],
    query: 'cast iron grill pan',
    // Lodge Square Cast Iron Grill Pan
    amazonAsin: 'B0000CF66W',
    walmartItemId: null,
  },
  {
    id: 'griddle',
    label: 'Griddle',
    patterns: [/\bgriddle\b(?! (2|two) sandwiches)/],
    query: 'nonstick griddle pan',
    // Lodge 10.5 inch round cast iron griddle
    amazonAsin: 'B00008GKDN',
    walmartItemId: null,
  },
  {
    id: 'sheet-pan',
    label: 'Sheet pan',
    patterns: [/\bsheet pans?\b/, /\b(rimmed )?baking sheets?\b/, /\bcookie sheets?\b/],
    titlePatterns: [/\bsheet[ -]pan\b/],
    query: 'half sheet pan aluminum',
    common: true,
    // Nordic Ware Naturals half sheet (2-pack)
    amazonAsin: 'B0049C2S32',
    walmartItemId: null,
  },
  {
    id: 'baking-dish-9x13',
    label: '9x13 baking dish',
    patterns: [/\b(9 ?x ?13|13 ?x ?9|9-by-13|9 by 13)(-inch)?\b/],
    query: '9x13 glass baking dish',
    common: true,
    // Pyrex Basics 3 Quart Glass Oblong Baking Dish
    amazonAsin: 'B00FN3M480',
    walmartItemId: null,
  },
  {
    id: 'baking-dish-8x8',
    label: '8x8 baking dish',
    patterns: [/\b(8 ?x ?8|9 ?x ?9)(-inch)?\b/, /\b(8|9)-inch square\b/],
    query: '8x8 baking dish',
    common: true,
    // Pyrex 8x8 Deep Glass Baking Dish with Plastic Lid
    amazonAsin: 'B0BSKH345T',
    walmartItemId: null,
  },
  {
    id: 'loaf-pan',
    label: 'Loaf pan',
    patterns: [/\bloaf pan\b/, /\b9 ?x ?5(-inch)? (loaf )?pan\b/],
    query: 'loaf pan 9x5',
    // USA Pan 1145LF Bakeware Aluminized Steel 1.25 Lb Loaf Pan
    amazonAsin: 'B002UNMZOO',
    walmartItemId: null,
  },
  {
    id: 'muffin-tin',
    label: 'Muffin tin',
    patterns: [/\b(muffin|cupcake) (tin|pan|cups?)\b/],
    query: 'muffin pan 12 cup',
    // Wilton Gold Non-Stick Muffin Pan
    amazonAsin: 'B001K26ZPG',
    walmartItemId: null,
  },
  {
    id: 'pie-dish',
    label: 'Pie dish',
    patterns: [/\bpie (dish|plate|pan)\b/],
    query: 'glass pie dish 9 inch',
    // Pyrex 209 9" glass pie plate
    amazonAsin: 'B007ZHHBG2',
    walmartItemId: null,
  },
  {
    id: 'cake-pan',
    label: 'Round cake pan',
    patterns: [/\b(round )?cake pans?\b/],
    query: 'round cake pan 9 inch',
    // Nordic Ware Naturals Round Cake Pan
    amazonAsin: 'B000F5K3M0',
    walmartItemId: null,
  },
  {
    id: 'springform-pan',
    label: 'Springform pan',
    patterns: [/\bspringform\b/],
    query: 'springform pan 9 inch',
    // Nordic Ware Springform
    amazonAsin: 'B000237FSA',
    walmartItemId: null,
  },
  {
    id: 'bundt-pan',
    label: 'Bundt pan',
    patterns: [/\bbundt\b/],
    query: 'bundt pan',
    // Nordic Ware Original Bundt Pan
    amazonAsin: 'B09HSQWB4D',
    walmartItemId: null,
  },
  {
    id: 'ramekins',
    label: 'Ramekins',
    patterns: [/\bramekins?\b/],
    query: 'ramekins 8 oz set',
    // DOWAN 8 oz Ceramic Ramekins Set of 6
    amazonAsin: 'B081N57T3D',
    walmartItemId: null,
  },
  {
    id: 'roasting-pan',
    label: 'Roasting pan',
    patterns: [/\broasting pan\b/],
    query: 'roasting pan with rack',
    // Circulon Total Bakeware Nonstick Roaster
    amazonAsin: 'B00GP3XLYI',
    walmartItemId: null,
  },
  {
    id: 'pizza-stone',
    label: 'Pizza stone',
    patterns: [/\bpizza (stone|steel)\b/, /\bbaking (stone|steel)\b/],
    query: 'pizza stone',
    // Old Stone Round Pizza Stone
    amazonAsin: 'B07ZV3NPR7',
    walmartItemId: null,
  },
  // Tools
  {
    id: 'kitchen-scale',
    label: 'Kitchen scale',
    patterns: [/\b(kitchen|digital|food) scale\b/],
    query: 'digital kitchen scale',
    // Etekcity Food Kitchen Scale
    amazonAsin: 'B0113UZJE2',
    walmartItemId: null,
  },
  {
    id: 'meat-thermometer',
    label: 'Meat thermometer',
    // "until an instant-read thermometer reads 165°F" is a check you can also do by eye
    // (cut one open), so only a thermometer the recipe is built around counts.
    patterns: [/\b(meat|probe|leave-in|oven-safe) thermometer\b/],
    query: 'instant read meat thermometer',
    // ThermoPro TP19H instant-read thermometer
    amazonAsin: 'B07XXSYLL8',
    walmartItemId: null,
  },
  {
    id: 'candy-thermometer',
    label: 'Candy / deep-fry thermometer',
    patterns: [/\b(candy|deep-fry|deep fry|frying|clip-on|sugar) thermometer\b/],
    query: 'candy deep fry thermometer',
    // Taylor Candy and Deep Fry Thermometer Pan Clip 12-Inch Stainless Steel
    amazonAsin: 'B00004XSC9',
    walmartItemId: null,
  },
  {
    id: 'mandoline',
    label: 'Mandoline',
    patterns: [/\bmandoline\b/],
    query: 'mandoline slicer',
    // OXO Good Grips Handheld Mandoline Slicer
    amazonAsin: 'B000YDO2LG',
    walmartItemId: null,
  },
  {
    id: 'spiralizer',
    label: 'Spiralizer',
    patterns: [/\bspiralizer\b/, /\bspiralize\b/],
    query: 'vegetable spiralizer',
    // Brieftons 7-blade countertop spiralizer
    amazonAsin: 'B077H84K13',
    walmartItemId: null,
  },
  {
    id: 'skewers',
    label: 'Skewers',
    patterns: [/\b(wooden |metal |bamboo )?skewers?\b(?! inserted| comes| into the (center|middle))/],
    query: 'metal skewers',
    // 17" flat stainless steel skewers, 12-pack
    amazonAsin: 'B07TCDPXSX',
    walmartItemId: null,
  },
  {
    id: 'steamer-basket',
    label: 'Steamer basket',
    patterns: [/\b(steamer basket|bamboo steamer|steamer insert)\b/],
    query: 'steamer basket stainless',
    // SAYFINE Vegetable Steamer Basket
    amazonAsin: 'B091XP3VZ7',
    walmartItemId: null,
  },
  {
    id: 'mortar-pestle',
    label: 'Mortar and pestle',
    patterns: [/\bmortar and pestle\b/, /\bmolcajete\b/],
    query: 'mortar and pestle',
    // ChefSofi Mortar and Pestle Set
    amazonAsin: 'B01HXWT40E',
    walmartItemId: null,
  },
  {
    id: 'spice-grinder',
    label: 'Spice grinder',
    patterns: [/\b(spice|coffee) grinder\b/],
    query: 'electric spice grinder',
    // BLACK+DECKER One-Touch coffee and spice grinder
    amazonAsin: 'B07Z8G97PY',
    walmartItemId: null,
  },
  {
    id: 'tortilla-press',
    label: 'Tortilla press',
    patterns: [/\btortilla press\b/],
    query: 'tortilla press',
    // Victoria Cast Iron Tortilla Press
    amazonAsin: 'B00HWEIKZO',
    walmartItemId: null,
  },
  {
    id: 'rolling-pin',
    label: 'Rolling pin',
    patterns: [/\brolling pin\b/],
    query: 'rolling pin',
    // muso wood Sapele French Rolling Pin for Baking
    amazonAsin: 'B0895LNS7N',
    walmartItemId: null,
  },
  {
    id: 'pasta-machine',
    label: 'Pasta machine',
    patterns: [/\bpasta (machine|roller|maker)\b/],
    query: 'pasta maker machine',
    // Marcato Atlas 150 Manual Pasta Maker Machine
    amazonAsin: 'B0009U5OSO',
    walmartItemId: null,
  },
  {
    id: 'kitchen-torch',
    label: 'Kitchen torch',
    patterns: [/\b(kitchen|culinary|blow|cooking) torch\b/],
    query: 'kitchen torch',
    // Kollea Culinary Torch
    amazonAsin: 'B08B86SJNW',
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
    // OXO Steel Cocktail Shaker with Strainer, 24 oz
    amazonAsin: 'B07JW89TC3',
    walmartItemId: null,
  },
  {
    id: 'jigger',
    label: 'Jigger',
    patterns: [/\bjigger\b/],
    query: 'jigger measuring cup',
    bar: true,
    // OXO Steel Angled Measuring Jigger
    amazonAsin: 'B00B6LUAPW',
    walmartItemId: null,
  },
  {
    id: 'muddler',
    label: 'Muddler',
    patterns: [/\bmuddler\b/],
    query: 'muddler',
    bar: true,
    // OXO Steel Muddler
    amazonAsin: 'B003AIKP0O',
    walmartItemId: null,
  },
  {
    id: 'mixing-glass',
    label: 'Mixing glass',
    patterns: [/\bmixing glass\b/],
    query: 'mixing glass',
    bar: true,
    // Hiware 24 oz Crystal Mixing Glass
    amazonAsin: 'B07MKMGLZR',
    walmartItemId: null,
  },
  {
    id: 'bar-spoon',
    label: 'Bar spoon',
    patterns: [/\bbar ?spoon\b/],
    query: 'bar spoon',
    bar: true,
    // Barfly Teardrop Bar Spoon, 30 cm
    amazonAsin: 'B074HNXRXH',
    walmartItemId: null,
  },
  {
    id: 'hawthorne-strainer',
    label: 'Hawthorne strainer',
    patterns: [/\b(hawthorne|cocktail|julep|bar) strainer\b/],
    query: 'hawthorne strainer',
    bar: true,
    // OXO Steel Cocktail Strainer
    amazonAsin: 'B0000DAQ93',
    walmartItemId: null,
  },
];

// Kitchen basics: the everyday items every kitchen needs, for the Kitchen basics page
// (a starter kit for a first kitchen, or a gift). Kept out of EQUIPMENT on purpose, so
// nothing reads recipes for them: a skillet or a whisk shows up in a thousand recipes and
// a "Need a whisk?" there would only nag. No patterns, `basic: true`. They can go on the
// gear wishlist; they're never part of "My kitchen gear". The kit also lists a few
// special tools from EQUIPMENT (sheet pan, Dutch oven): see domain/kitchenBasics.
export const BASIC_GEAR: Equipment[] = [
  // Cookware
  {
    id: 'nonstick-skillet',
    label: 'Nonstick skillet (12")',
    patterns: [],
    query: 'nonstick frying pan 12 inch',
    basic: true,
    // Tramontina Professional 12-Inch Non Stick Large Frying Pan
    amazonAsin: 'B009HBKQR0',
    walmartItemId: null,
  },
  {
    id: 'stainless-skillet',
    label: 'Stainless steel skillet (12")',
    patterns: [],
    query: 'stainless steel tri-ply skillet 12 inch',
    basic: true,
    // Tramontina Signature Tri-Ply Clad Stainless Steel 12-Inch Large Frying Pan
    amazonAsin: 'B00JAP44MQ',
    walmartItemId: null,
  },
  {
    id: 'saucepan',
    label: 'Saucepan with lid (3 qt)',
    patterns: [],
    query: 'stainless steel saucepan 3 quart with lid',
    basic: true,
    // Cuisinart Chef's Classic Stainless Steel 3-Quart Saucepan with Cover
    amazonAsin: 'B00008CM6D',
    walmartItemId: null,
  },
  {
    id: 'stockpot',
    label: 'Stockpot (8 qt)',
    patterns: [],
    query: 'stainless steel stock pot 8 quart with lid',
    basic: true,
    // Cuisinart Chef's Classic 8-Quart Stockpot with Cover (766-24)
    amazonAsin: 'B00008CM6J',
    walmartItemId: null,
  },
  {
    id: 'cookware-set',
    label: 'Cookware set',
    patterns: [],
    query: 'nonstick cookware set',
    basic: true,
    // T-fal Ultimate Hard Anodized Nonstick Pots and Pans Set, 14-Piece
    amazonAsin: 'B00TQJWERI',
    walmartItemId: null,
  },
  // Knives
  {
    id: 'knife-block-set',
    label: 'Knife block set',
    patterns: [],
    query: 'knife block set',
    basic: true,
    // Henckels Statement 15-pc Knife Block Set (paring knife, shears and honing steel included)
    amazonAsin: 'B00GHX5HGG',
    walmartItemId: null,
  },
  {
    id: 'chefs-knife',
    label: 'Chef’s knife (8")',
    patterns: [],
    query: "chef's knife 8 inch",
    basic: true,
    // Victorinox Fibrox Pro 8-Inch Chef's Knife
    amazonAsin: 'B008M5U1C2',
    walmartItemId: null,
  },
  {
    id: 'knife-sharpener',
    label: 'Knife sharpener',
    patterns: [],
    query: 'kitchen knife sharpener',
    basic: true,
    // Wüsthof 2-Stage Hand-Held Sharpener
    amazonAsin: 'B003TWNZ08',
    walmartItemId: null,
  },
  {
    id: 'kitchen-shears',
    label: 'Kitchen shears',
    patterns: [],
    query: 'kitchen shears',
    basic: true,
    // OXO Good Grips Multi-Purpose Kitchen Shears
    amazonAsin: 'B000KILLXM',
    walmartItemId: null,
  },
  // Prep
  {
    id: 'cutting-boards',
    label: 'Cutting boards',
    patterns: [],
    query: 'cutting board set',
    basic: true,
    // OXO Good Grips 2-Piece Plastic Cutting Board Set
    amazonAsin: 'B07WBTRRMT',
    walmartItemId: null,
  },
  {
    id: 'mixing-bowls',
    label: 'Mixing bowls',
    patterns: [],
    query: 'stainless steel mixing bowls set',
    basic: true,
    // Cuisinart 3-Piece Stainless Steel Mixing Bowl Set with Lids (CTG-00-SMB)
    amazonAsin: 'B004YZEO9K',
    walmartItemId: null,
  },
  {
    id: 'measuring-cups-spoons',
    label: 'Measuring cups and spoons',
    patterns: [],
    query: 'measuring cups and spoons set',
    basic: true,
    // Spring Chef Stainless Steel Measuring Cups and Spoons, Set of 14
    amazonAsin: 'B0CBW78J4Q',
    walmartItemId: null,
  },
  {
    id: 'vegetable-peeler',
    label: 'Vegetable peeler',
    patterns: [],
    query: 'vegetable peeler',
    basic: true,
    // OXO Good Grips Swivel Peeler
    amazonAsin: 'B00004OCIP',
    walmartItemId: null,
  },
  {
    id: 'box-grater',
    label: 'Box grater',
    patterns: [],
    query: 'box grater',
    basic: true,
    // KitchenAid Gourmet Box Grater with Container, Onyx Black
    amazonAsin: 'B005CN5JEM',
    walmartItemId: null,
  },
  {
    id: 'zester',
    label: 'Zester (Microplane)',
    patterns: [],
    query: 'microplane zester',
    basic: true,
    // Microplane Premium Classic Series Zester, Black
    amazonAsin: 'B00151WA06',
    walmartItemId: null,
  },
  {
    id: 'can-opener',
    label: 'Can opener',
    patterns: [],
    query: 'manual can opener',
    basic: true,
    // OXO Good Grips Manual Can Opener
    amazonAsin: 'B00004OCJW',
    walmartItemId: null,
  },
  {
    id: 'garlic-press',
    label: 'Garlic press',
    patterns: [],
    query: 'garlic press',
    basic: true,
    // OXO Good Grips Garlic Press
    amazonAsin: 'B00HEZ888K',
    walmartItemId: null,
  },
  {
    id: 'salad-spinner',
    label: 'Salad spinner',
    patterns: [],
    query: 'salad spinner',
    basic: true,
    // OXO Good Grips 6.22 Qt Salad Spinner
    amazonAsin: 'B00004OCKR',
    walmartItemId: null,
  },
  // Utensils
  {
    id: 'whisk',
    label: 'Whisk',
    patterns: [],
    query: 'balloon whisk',
    basic: true,
    // OXO Good Grips 11-Inch Balloon Whisk
    amazonAsin: 'B00004OCNS',
    walmartItemId: null,
  },
  {
    id: 'silicone-spatulas',
    label: 'Silicone spatulas',
    patterns: [],
    query: 'silicone spatula set',
    basic: true,
    // OXO Good Grips Silicone Spatula Set, 3-Piece
    amazonAsin: 'B088P4DXBH',
    walmartItemId: null,
  },
  {
    id: 'fish-spatula',
    label: 'Turner (fish spatula)',
    patterns: [],
    query: 'fish spatula',
    basic: true,
    // OXO Good Grips Slotted Fish Spatula, Stainless Steel
    amazonAsin: 'B000YDO2MK',
    walmartItemId: null,
  },
  {
    id: 'wooden-spoons',
    label: 'Wooden spoons',
    patterns: [],
    query: 'wooden spoons for cooking',
    basic: true,
    // OXO Good Grips 3-Piece Wooden Spoon Set
    amazonAsin: 'B008H2JLP8',
    walmartItemId: null,
  },
  {
    id: 'tongs',
    label: 'Tongs',
    patterns: [],
    query: 'locking kitchen tongs 12 inch',
    basic: true,
    // OXO Good Grips 12-Inch Stainless Steel Locking Tongs
    amazonAsin: 'B00004OCK1',
    walmartItemId: null,
  },
  {
    id: 'ladle',
    label: 'Ladle',
    patterns: [],
    query: 'soup ladle',
    basic: true,
    // KitchenAid Classic Nylon Ladle, Black
    amazonAsin: 'B07ZLDJDJT',
    walmartItemId: null,
  },
  {
    id: 'potato-masher',
    label: 'Potato masher',
    patterns: [],
    query: 'potato masher',
    basic: true,
    // KitchenAid Gourmet Stainless Steel Wire Masher, Black
    amazonAsin: 'B07TKMY2NW',
    walmartItemId: null,
  },
  // Straining and baking
  {
    id: 'colander',
    label: 'Colander',
    patterns: [],
    query: 'stainless steel colander 5 quart',
    basic: true,
    // Bellemain Stainless Steel 5-Quart Colander
    amazonAsin: 'B00O97D0DO',
    walmartItemId: null,
  },
  {
    id: 'fine-mesh-strainer',
    label: 'Fine-mesh strainers',
    patterns: [],
    query: 'fine mesh strainer set',
    basic: true,
    // Cuisinart 3-Piece Mesh Strainer Set (CTG-00-3MS)
    amazonAsin: 'B007TUQF9O',
    walmartItemId: null,
  },
  {
    id: 'cooling-rack',
    label: 'Cooling rack',
    patterns: [],
    query: 'cooling rack half sheet',
    basic: true,
    // Checkered Chef Cooling Rack, fits a half sheet pan
    amazonAsin: 'B06X9KLW1P',
    walmartItemId: null,
  },
  {
    id: 'oven-mitts',
    label: 'Oven mitts',
    patterns: [],
    query: 'oven mitts and pot holders',
    basic: true,
    // KitchenAid Ribbed Soft Silicone Oven Mitt 2-Pack Set
    amazonAsin: 'B08J8GZXKZ',
    walmartItemId: null,
  },
  // Storage
  {
    id: 'glass-storage',
    label: 'Glass food storage containers',
    patterns: [],
    query: 'glass food storage containers with lids',
    basic: true,
    // Pyrex Simply Store 12-Pack Glass Food Storage Containers
    amazonAsin: 'B07L51SFVS',
    walmartItemId: null,
  },
];

// Special tools only: what recipes are matched against and what "My kitchen gear" stores.
const BY_ID = new Map(EQUIPMENT.map((e) => [e.id, e]));
// Every tool, basics too: for store links, labels and the gear wishlist.
const ANY_BY_ID = new Map([...EQUIPMENT, ...BASIC_GEAR].map((e) => [e.id, e]));

/** A special tool or a kitchen basic, by id. */
export function equipmentById(id: string): Equipment | undefined {
  return ANY_BY_ID.get(id);
}

/** A kitchen basic (BASIC_GEAR): never matched in recipes, never in My kitchen gear. */
export function isBasicGear(id: string): boolean {
  return !BY_ID.has(id) && !!ANY_BY_ID.get(id)?.basic;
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
