// Food sections and sub-groups, used to organize My food and to estimate shelf life.
//
// Each sub-group knows how long food typically keeps in the fridge, freezer and
// pantry when sealed, and (optionally) how long it keeps once opened.
// Days of 0 mean "not normally kept there" (we fall back to the fridge number).

import type { Category, Location } from './types';
import { coreName, nameAndFoods } from './normalize';
import { englishFood } from './spanishFood';
import { memoString } from './memo';
import { barGeneric } from './bar';
import { t } from '../i18n';

export type SectionId =
  | 'meat'
  | 'dairy'
  | 'vegetables'
  | 'fruit'
  | 'bakery'
  | 'pantry'
  | 'nuts'
  | 'spices'
  | 'condiments'
  | 'spreads'
  | 'snacks'
  | 'frozen'
  | 'desserts'
  | 'drinks'
  | 'bar'
  | 'kids'
  | 'leftovers'
  | 'other';

export interface Section {
  id: SectionId;
  label: string;
  icon: string;
}

/** A section with its label in the app's language (read when shown). */
const S = (id: SectionId, icon: string): Section => ({
  id,
  get label() {
    return t(`groups.sections.${id}`);
  },
  icon,
});

/** Display order on My food. */
export const SECTIONS: Section[] = [
  S('meat', '🥩'),
  S('dairy', '🧀'),
  S('vegetables', '🥦'),
  S('fruit', '🍎'),
  S('bakery', '🍞'),
  S('leftovers', '🍱'),
  S('frozen', '🥟'),
  S('spreads', '🥣'),
  S('condiments', '🫙'),
  S('pantry', '🥫'),
  S('nuts', '🥜'),
  S('spices', '🧂'),
  S('snacks', '🍟'),
  S('desserts', '🍨'),
  S('drinks', '🥤'),
  S('bar', '🍷'),
  S('kids', '👶'),
  S('other', '📦'),
];

export type GroupId =
  | 'poultry' | 'beef_pork' | 'sausages' | 'seafood' | 'deli'
  | 'milk_cream' | 'yogurt' | 'cheese' | 'butter' | 'eggs'
  | 'leafy' | 'veg' | 'alliums' | 'herbs'
  | 'berries' | 'citrus' | 'fruit'
  | 'bread' | 'tortillas' | 'pastries'
  | 'grains' | 'canned' | 'baking' | 'breakfast'
  | 'nuts'
  | 'spices' | 'blends' | 'extracts'
  | 'condiments' | 'hot_sauce' | 'sauces' | 'oils' | 'sweeteners'
  | 'nut_butters' | 'dips' | 'jams'
  | 'chips' | 'popcorn' | 'bars'
  | 'dumplings' | 'frozen_meals' | 'frozen_sides'
  | 'ice_cream' | 'chocolate'
  | 'juice' | 'drinks'
  | 'spirits' | 'liqueurs' | 'aperitifs' | 'wine' | 'beer' | 'bitters'
  | 'kids'
  | 'leftovers'
  | 'other';

export interface Group {
  id: GroupId;
  section: SectionId;
  label: string;
  /** Older shelf-life category, still used by a few rules (freezing tips, leftovers). */
  category: Category;
  /** Typical days when sealed: fridge, freezer, pantry. */
  days: [number, number, number];
  /** Typical days once opened (in its usual place). Undefined: opening doesn't matter much. */
  openedDays?: number;
  /** Where it usually lives. */
  home: Location;
  /** Usually counts as already open (fresh produce, deli counter, leftovers). */
  openByNature?: boolean;
}

const G = (
  id: GroupId,
  section: SectionId,
  label: string,
  category: Category,
  days: [number, number, number],
  home: Location,
  extra: { openedDays?: number; openByNature?: boolean } = {},
): Group => ({
  id,
  section,
  // In the app's language when shown; `label` is the English name, kept for reading the code.
  get label() {
    return label && t(`groups.groups.${id}`);
  },
  category,
  days,
  home,
  ...extra,
});

export const GROUPS: Record<GroupId, Group> = {
  poultry: G('poultry', 'meat', 'Poultry', 'poultry', [2, 270, 0], 'fridge', { openedDays: 2 }),
  beef_pork: G('beef_pork', 'meat', 'Beef, pork & burgers', 'meat', [3, 120, 0], 'fridge', { openedDays: 3 }),
  sausages: G('sausages', 'meat', 'Sausages', 'meat', [14, 60, 0], 'fridge', { openedDays: 7 }),
  seafood: G('seafood', 'meat', 'Seafood', 'seafood', [2, 180, 0], 'fridge', { openedDays: 2 }),
  deli: G('deli', 'meat', 'Deli meats', 'deli', [14, 60, 0], 'fridge', { openedDays: 5 }),

  milk_cream: G('milk_cream', 'dairy', 'Milk & cream', 'dairy', [10, 90, 0], 'fridge', { openedDays: 7 }),
  yogurt: G('yogurt', 'dairy', 'Yogurt', 'dairy', [21, 60, 0], 'fridge', { openedDays: 7 }),
  cheese: G('cheese', 'dairy', 'Cheese', 'cheese', [45, 180, 0], 'fridge', { openedDays: 21 }),
  butter: G('butter', 'dairy', 'Butter', 'dairy', [90, 270, 0], 'fridge'),
  eggs: G('eggs', 'dairy', 'Eggs', 'eggs', [28, 0, 0], 'fridge'),

  leafy: G('leafy', 'vegetables', 'Leafy greens', 'leafy', [5, 0, 0], 'fridge', { openByNature: true }),
  veg: G('veg', 'vegetables', 'Vegetables', 'produce', [7, 240, 4], 'fridge', { openByNature: true }),
  alliums: G('alliums', 'vegetables', 'Onions, garlic & roots', 'hardy_produce', [21, 240, 30], 'pantry', { openByNature: true }),
  herbs: G('herbs', 'vegetables', 'Fresh herbs', 'herbs', [7, 120, 0], 'fridge', { openByNature: true }),

  berries: G('berries', 'fruit', 'Berries', 'fruit', [4, 240, 0], 'fridge', { openByNature: true }),
  citrus: G('citrus', 'fruit', 'Citrus', 'fruit', [21, 120, 10], 'fridge', { openByNature: true }),
  fruit: G('fruit', 'fruit', 'Fruit', 'fruit', [10, 240, 5], 'fridge', { openByNature: true }),

  bread: G('bread', 'bakery', 'Bread, rolls & buns', 'bread', [10, 90, 5], 'pantry', { openedDays: 7 }),
  tortillas: G('tortillas', 'bakery', 'Tortillas, wraps & naan', 'bread', [21, 180, 7], 'fridge'),
  pastries: G('pastries', 'bakery', 'Pastries', 'bread', [5, 60, 2], 'pantry'),

  grains: G('grains', 'pantry', 'Rice, pasta & grains', 'grain', [180, 365, 540], 'pantry'),
  canned: G('canned', 'pantry', 'Beans & canned goods', 'grain', [4, 60, 730], 'pantry', { openedDays: 4 }),
  baking: G('baking', 'pantry', 'Baking', 'grain', [180, 365, 365], 'pantry'),
  breakfast: G('breakfast', 'pantry', 'Breakfast & cereal', 'grain', [180, 365, 365], 'pantry'),

  nuts: G('nuts', 'nuts', 'Nuts, seeds & dried fruit', 'grain', [180, 365, 180], 'pantry'),

  spices: G('spices', 'spices', 'Spices & herbs', 'condiment', [730, 730, 730], 'pantry'),
  blends: G('blends', 'spices', 'Seasoning blends', 'condiment', [730, 730, 730], 'pantry'),
  extracts: G('extracts', 'spices', 'Extracts', 'condiment', [1095, 1095, 1095], 'pantry'),

  condiments: G('condiments', 'condiments', 'Everyday condiments', 'condiment', [180, 365, 365], 'fridge', { openedDays: 90 }),
  hot_sauce: G('hot_sauce', 'condiments', 'Hot sauces', 'condiment', [365, 365, 365], 'fridge', { openedDays: 180 }),
  sauces: G('sauces', 'condiments', 'Cooking & pasta sauces', 'condiment', [30, 120, 365], 'pantry', { openedDays: 7 }),
  oils: G('oils', 'condiments', 'Oils & vinegars', 'condiment', [365, 365, 365], 'pantry', { openedDays: 365 }),
  sweeteners: G('sweeteners', 'condiments', 'Sweeteners & syrups', 'condiment', [365, 365, 730], 'pantry'),

  nut_butters: G('nut_butters', 'spreads', 'Nut butters', 'condiment', [180, 180, 180], 'pantry', { openedDays: 90 }),
  dips: G('dips', 'spreads', 'Dips & salsas', 'condiment', [10, 60, 0], 'fridge', { openedDays: 7 }),
  jams: G('jams', 'spreads', 'Jams & spreads', 'condiment', [180, 365, 365], 'pantry', { openedDays: 30 }),

  chips: G('chips', 'snacks', 'Chips & crackers', 'grain', [60, 120, 90], 'pantry', { openedDays: 21 }),
  popcorn: G('popcorn', 'snacks', 'Popcorn', 'grain', [365, 365, 365], 'pantry'),
  bars: G('bars', 'snacks', 'Bars & trail mix', 'grain', [180, 180, 180], 'pantry'),

  dumplings: G('dumplings', 'frozen', 'Dumplings & appetizers', 'other', [3, 180, 0], 'freezer'),
  frozen_meals: G('frozen_meals', 'frozen', 'Meals & pizza', 'other', [3, 180, 0], 'freezer'),
  frozen_sides: G('frozen_sides', 'frozen', 'Fries & sides', 'other', [3, 240, 0], 'freezer'),

  ice_cream: G('ice_cream', 'desserts', 'Ice cream & frozen treats', 'other', [0, 120, 0], 'freezer'),
  chocolate: G('chocolate', 'desserts', 'Chocolate & sweets', 'other', [365, 365, 365], 'pantry'),

  juice: G('juice', 'drinks', 'Juice', 'other', [14, 240, 0], 'fridge', { openedDays: 7 }),
  drinks: G('drinks', 'drinks', 'Drinks', 'other', [270, 0, 365], 'pantry', { openedDays: 5 }),

  // The bar. Spirits, liqueurs and bitters keep for years; vermouth and sherry go in
  // the fridge once open and keep a month or two; open wine, a few days.
  spirits: G('spirits', 'bar', 'Spirits', 'other', [1095, 1095, 1095], 'pantry'),
  liqueurs: G('liqueurs', 'bar', 'Liqueurs', 'other', [730, 730, 730], 'pantry', { openedDays: 365 }),
  aperitifs: G('aperitifs', 'bar', 'Vermouth, sherry & aperitifs', 'other', [365, 0, 730], 'pantry', { openedDays: 60 }),
  wine: G('wine', 'bar', 'Wine', 'other', [730, 0, 730], 'pantry', { openedDays: 5 }),
  beer: G('beer', 'bar', 'Beer & cider', 'other', [180, 0, 180], 'fridge', { openedDays: 1 }),
  bitters: G('bitters', 'bar', 'Bitters', 'other', [1095, 1095, 1095], 'pantry'),

  kids: G('kids', 'kids', 'Kids & baby', 'other', [30, 90, 180], 'pantry', { openedDays: 2 }),
  leftovers: G('leftovers', 'leftovers', 'Leftovers', 'leftovers', [4, 90, 0], 'fridge', { openByNature: true }),
  other: G('other', 'other', 'Other', 'other', [7, 90, 180], 'fridge'),
};

/**
 * Foods made with alcohol are food: "bourbon chicken", "beer bread", "rum cake", "vodka sauce".
 * A few only count as the last word: "champagne mango" is fruit, "chocolate liqueur" a bottle.
 */
const NOT_BAR =
  /\b(chicken|beef|pork|ham|bacon|shrimp|fish|salmon|steak|wings?|ribs|brats?|bratwurst|sausages?|cakes?|cupcakes?|pies?|tarts?|bread|biscuits?|batter(?:ed)?|sauce|glaze|marinade|dressing|vinegar|syrup|extract|jelly|jam|spread|mustard|pickles?|pickled|cheese|queso|dip|salsa|chips?|nuts?|beans?|ramen|noodles?|raisins?|candy|candies|truffles?|gums?|ice cream|gelato|sorbet|creamer|mix|mixer|flavou?ring|seasoning|spices?|rub|vanilla|cookies?|fudge|frosting|icing|chili|stew|soup|broth|salut|scotch (?:eggs?|bonnets?)|(?:chocolates?|cherry|cherries|grapes?|mangos?|mangoes)$)\b/;

/** Sodas called "beer" or "ale", and beer, wine and spirits without the alcohol. */
const NA_DRINK = /\b(?:ginger beer|root beer|birch beer|ginger ale|cream soda|non-?alcoholic|alcohol[- ]free|zero[- ]proof|dealcoholi[sz]ed)\b|\b0\.0\b/;

/** A bar rule: these words, and none of NOT_BAR. */
const bar = (words: string): RegExp => new RegExp(String.raw`^(?!.*${NOT_BAR.source}).*\b(?:${words})(?!\w)`);

/**
 * "Cream of" foods aren't cream: cream of tartar is for baking, cream of wheat is a
 * hot cereal, and cream of coconut and the condensed soups come in cans. Nor is
 * "cream of chicken soup" chicken, so these go ahead of the meat rules too.
 * Recipe lines can come through without "of" ("cream tartar"). Soups need "of" or
 * "soup", so "sour cream chicken" stays chicken. Food saved before these rules is
 * refiled (REFILED).
 */
const CREAM_OF: [RegExp, GroupId][] = [
  [/\bcream (?:of )?tartar\b/, 'baking'],
  [/\bcream (?:of )?wheat\b/, 'breakfast'],
  [/\bcream (?:of )?coconut\b/, 'canned'],
  [/\bcream of (?:mushroom|chicken|celery|potato)\b|\bcream (?:of )?[a-z]+ soups?\b/, 'canned'],
];

/**
 * Keyword rules, most specific first. The first rule whose pattern matches the
 * (lowercased) name wins. Order matters: "ice cream sandwich" is ice cream, not
 * a sandwich; "peanut butter" is a nut butter, not butter.
 */
const RULES: [RegExp, GroupId][] = [
  [/\b(leftover|meal prep)\b/, 'leftovers'],
  [/\b(pedialyte|baby food|baby .*pouch|pouches|toddler|formula|teether)\b/, 'kids'],
  [/\b(ice cream|gelato|sorbet|popsicle|ice pop|freezer pop|frozen yogurt)\b/, 'ice_cream'],
  // Raw cookie dough keeps days in the fridge, not a year with the chocolate ("peanut butter
  // cookie dough" isn't a nut butter either). Dough bites and bars are sweets, further down.
  [/\bcookie dough\b(?! (bites?|balls?|truffles?|dip|bars?|fudge|brownies?|cups?|cheesecake))/, 'other'],
  // Muffins are pastries ("cinnamon muffins" aren't a spice); English muffins are bread, egg muffins a meal.
  [/^(?!.*\b(english|eggs?|sausage|bacon|ham)\b).*\bmuffins?\b(?! (mix|pans?|tins?|liners?|cups?))/, 'pastries'],
  ...CREAM_OF,
  [/\b(oatmeal|oats|cereal|granola|muesli|grits)\b/, 'breakfast'],
  [/\bextract\b/, 'extracts'],
  [/\b(cocoa powder|cacao powder)\b/, 'baking'],
  // Wine for cooking is a condiment, not the bar.
  [/^(?!.*\bvinegar\b).*\b(shaoxing|shao hsing|rice wine|cooking wine|cooking sherry|mirin)\b/, 'condiments'],
  // Sodas and "non-alcoholic" beer and wine are drinks, not the bar. The bar comes before
  // nuts, spices and sweeteners so "hazelnut liqueur" and "cinnamon whiskey" are bottles.
  // Foods named after them ("root beer candy", "ginger ale cake") go on to the food rules.
  [new RegExp(String.raw`^(?!.*${NOT_BAR.source}).*(?:${NA_DRINK.source})`), 'drinks'],
  [bar('bitters|angostura|peychaud'), 'bitters'],
  [bar(`sloe gin|irish cream|cream liqueur|liqueurs?|schnapps|triple sec|cura[cç]ao|cointreau|grand marnier|amaretto|kahl[uú]a|frangelico|chambord|campari|aperol|chartreuse|b[eé]n[eé]dictine|drambuie|galliano|limoncello|sambuca|ouzo|pastis|absinthe|amaro|amari|fernet|cr[eè]me de \\w+|falernum|licor 43|pimm'?s|advocaat|rompope|rumchata`), 'liqueurs'],
  [bar('vermouth|lillet|cocchi|sherry|jerez|port|madeira|marsala|ap[eé]ritif|aperitivo'), 'aperitifs'],
  [bar('wines?|vino|champagne|prosecco|cava|cr[eé]mant|sake|sangr[ií]a|ros[eé] wine|rosé|moscato|riesling|chardonnay|sauvignon|pinot|merlot|cabernet|malbec|zinfandel|shiraz|syrah|tempranillo|rioja|chianti|lambrusco'), 'wine'],
  [bar('beers?|cerveza|lagers?|ales?|stouts?|porters?|ipas?|pilsners?|hefeweizen|hard ciders?|perry|hard seltzers?|hard lemonade|hard kombucha|hard (?:iced )?teas?|meads?|shandy|radler'), 'beer'],
  [bar('vodka|gin|rum|tequila|mezcal|whiske?y|bourbon|rye whiske?y|scotch|brandy|cognac|armagnac|calvados|applejack|pisco|cacha[cç]a|aguardiente|grappa|aquavit|akvavit|soju|shochu|baijiu|genever|moonshine|liquor|spirits?'), 'spirits'],
  [/\b(seasoning|spice blend|rub|salute|everything but the bagel|pumpkin pie spice|curry powder|taco seasoning|italian seasoning|onion salt|garlic salt|seasoned salt)\b/, 'blends'],
  [/\b(paprika|cumin|turmeric|oregano|cinnamon|nutmeg|ground cloves|whole cloves|ginger powder|ground ginger|chili powder|garlic powder|onion powder|parsley flakes|basil leaves|dried basil|dried thyme|bay leaf|bay leaves|cayenne|red pepper flake|peppercorn|black pepper|allspice|cardamom|coriander|dill weed|rosemary dried|sage|thyme|spice|spices)\b/, 'spices'],
  [/\b(peanut butter|almond butter|sunbutter|sun butter|cashew butter|nut butter|nutella|cookie butter|biscoff)\b/, 'nut_butters'],
  [/\b(dip|hummus|salsa|pico de gallo|guacamole|tzatziki|queso(?! fresco))\b/, 'dips'],
  // Chips named for their flavor are chips: "salt and vinegar chips" aren't vinegar, nor are
  // "sour cream and onion chips" sour cream. Sour cream and onion dip is a dip (above).
  [/\b(?:salt (?:and|&) (?:vinegar|pepper)|sour cream (?:and|&) onion|cheddar (?:and|&) sour cream)\b.*\b(?:chips?|crisps?)\b/, 'chips'],
  [/\b(jam|jelly|preserves|marmalade|fruit spread|fruits spread|guava paste|spread|marshmallow (creme|cream|fluff))\b/, 'jams'],
  [/\b(hot sauce|sriracha|buffalo sauce|chili sauce|chili oil|chili crisp|tabasco|gochujang|harissa|sambal)\b/, 'hot_sauce'],
  [/\b(marinara|pasta sauce|pesto|curry sauce|alfredo|tomato sauce|pizza sauce|enchilada sauce|taco sauce|bbq sauce|barbecue sauce|simmer sauce|stir fry sauce|teriyaki|vodka sauce)\b/, 'sauces'],
  [/\b(olive oil|sesame oil|avocado oil|vegetable oil|canola oil|coconut oil|cooking spray|vinegar)\b(?!.*\bmayo)/, 'oils'],
  [/\b(honey|maple syrup|syrup|agave|molasses|sweetener|stevia|monk fruit|sugar|grenadine|orgeat)\b/, 'sweeteners'],
  [/\b(ketchup|mustard|mayo|mayonnaise|relish|pickle|pickles|pickled|aminos?|soy sauce|tamari|fish sauce|worcestershire|lemon juice|lime juice|capers|calabrian|olives in|fried shallots|glaze|dressing|horseradish|chutney)\b/, 'condiments'],
  [/\b(dumplings?|potstickers?|gyoza|mandu|spring rolls?|egg rolls?|flautas|taquitos?|green onion pancakes?|scallion pancakes?|bao)\b/, 'dumplings'],
  // Mac and cheese is a frozen meal only when it says frozen. Boxed, it's pasta, filed with
  // the macaroni further down.
  [/\b(pizza|quiche|bowl|burrito|lasagna|pot pie|entree|tv dinner|frozen meal)\b|^(?=.*\bfrozen\b).*\bmac(?:aroni)? and cheese\b/, 'frozen_meals'],
  // Singular too: quick add saves "tater tots" as "tater tot" and "french fries" as "french
  // fry", which went to Other or, for "onion ring" and "sweet potato fry", to the onions.
  // Other fries aren't a side: stir fry, fish fry (a breading), fry sauce, fry bread.
  [/\b(fries|tater[\s-]?tots?|hash[\s-]?browns?|onion rings?)\b|(?<!\b(?:stir|fish|air|deep|pan|shallow)[\s-])\bfry\b(?![\s-](?:sauce|bread|mix|batter|breading|seasoning|oil|pan)\b)/, 'frozen_sides'],
  [/\b(can|cans|canned|coconut milk|garbanzo|chickpea|pinto|black bean|kidney bean|refried|san marzano|tomato paste|diced tomatoes|crushed tomatoes|pumpkin puree|organic pumpkin|olives|tuna|applesauce|broth|stock)\b/, 'canned'],
  // "Flour tortillas" are tortillas, not flour ("almond flour tortillas" too). Their chips are chips, further down.
  [/\bflour (tortilla|wrap)s?\b(?! chips)/, 'tortillas'],
  [/\b(flour(?! (tortilla|wrap)s?\b)|cornstarch|baking soda|baking powder|yeast|brownie mix|cake mix|beignet mix|pancake mix|chocolate chips|cocoa|breadcrumbs|bread crumbs|panko|vanilla bean|sprinkles)\b/, 'baking'],
  [/\b(rice|pasta|spaghetti|penne|noodles|ramen|quinoa|couscous|barley|lentils|farro|ravioli|tortellini|gnocchi|orzo|macaroni|mac and cheese)\b/, 'grains'],
  [/\b(pine nut|walnut|pecan|almond|cashew|pistachio|peanut|hazelnut|macadamia|chia|flax|hemp seed|sunflower seed|pumpkin seed|raisin|dried fruit|dates|prune|dried cranberr)/, 'nuts'],
  [/\b(trail mix|trek mix|granola bar|protein bar|bar|bars)\b/, 'bars'],
  [/\b(popcorn|kernels)\b/, 'popcorn'],
  [/\b(chips|crisps|crackers|goldfish|pretzels|puffs|rice cakes)\b/, 'chips'],
  [/\b(chocolate|candy|cookies|brownies|gummies)\b/, 'chocolate'],
  [/\b(juice|smoothie|kombucha)\b/, 'juice'],
  // Not water chestnuts.
  [/\b(cider|soda|sparkling|seltzer|coffee|tea|water(?! chestnuts?\b)|lemonade|electrolyte|sports drink)\b/, 'drinks'],
  [/\b(turkey breast|deli|salami|pepperoni|prosciutto|bologna|roast beef|ham|pastrami|lunch meat|cold cuts)\b/, 'deli'],
  [/\b(sausage|sausages|bratwurst|hot dog|hot dogs|kielbasa|chorizo|andouille)\b/, 'sausages'],
  [/\b(shrimp|prawn|salmon|tuna steak|cod|tilapia|halibut|scallop|crab|lobster|fish|mussel|clam|calamari)\b/, 'seafood'],
  [/\b(chicken|turkey|duck|drumstick|drumsticks|wings)\b/, 'poultry'],
  [/\b(beef|steak|pork|lamb|veal|ground beef|burger|burgers|bacon|meatball|ribs|brisket)\b/, 'beef_pork'],
  [/\b(cheese|cheddar|mozzarella|parmesan|feta|brie|gouda|swiss|provolone|ricotta|babybel|baby bell|queso fresco|cotija|halloumi)\b/, 'cheese'],
  [/\b(yogurt|skyr|kefir)\b/, 'yogurt'],
  [/\bbutter\b/, 'butter'],
  [/\b(egg|eggs)\b/, 'eggs'],
  [/\b(milk|cream|half and half|half & half|creamer|whipped cream|sour cream|buttermilk)\b/, 'milk_cream'],
  [/\b(naan|tortilla|tortillas|wrap|wraps|pita|flatbread|lavash)\b/, 'tortillas'],
  [/\b(croissant|croissants|danish|muffin top|pastry|pastries|donut|doughnut|scone)\b/, 'pastries'],
  [/\b(bread|rolls|roll|bun|buns|bagel|bagels|english muffin|english muffins|baguette|loaf|sourdough|brioche)\b/, 'bread'],
  [/\b(strawberr|blueberr|raspberr|blackberr|cranberr|mixed berries|berries|berry|cherries|cherry)/, 'berries'],
  [/\b(orange|lemon|lime|mandarin|clementine|grapefruit|tangerine|cutie|cuties)/, 'citrus'],
  [/\b(apple|banana|kiwi|grape|pear|peach|plum|mango|pineapple|melon|watermelon|cantaloupe|avocado|guava|papaya|pomegranate|nectarine|apricot|fig|passion fruit)/, 'fruit'],
  [/\b(basil|cilantro|parsley|mint|dill|chive|chives|scallion|green onion|thyme|rosemary)\b/, 'herbs'],
  [/\b(lettuce|spinach|arugula|kale|romaine|chard|greens|cabbage|spring mix|salad mix|bok choy)\b/, 'leafy'],
  [/\b(onion|onions|shallot|shallots|garlic|potato|potatoes|sweet potato|carrot|carrots|ginger|beet|beets|squash|celery root|turnip|radish|leek)\b/, 'alliums'],
  // "pea" as well as "peas": quick add saves names in the singular ("frozen peas" → "frozen pea"). Pea protein isn't a vegetable.
  [/\b(pepper|peppers|tomato|tomatoes|zucchini|cucumber|broccoli|cauliflower|mushroom|corn|green bean|green beans|asparagus|eggplant|peas?(?! protein)|edamame|brussels|celery|okra|artichoke|mixed vegetables|vegetables|veggies)\b/, 'veg'],
];

/** "frozen" anywhere in the name: after a brand ("birds eye frozen peas") or the food ("chicken thighs (frozen)"). */
const FROZEN = /(?<!\b(?:previously|never|not|non)[\s-])\bfrozen\b/;
/** Spanish puts it after the food: "espinacas congeladas". */
const CONGELADO = /(?<!\b(?:previamente|nunca|no)\s)\bcongelad[oa]s?\b/;
/**
 * Frozen once, thawed now ("ground beef, thawed"): it's kept in the fridge. "Thawed out" is
 * one word here, or the "out" was read as a food of its own.
 */
export const THAWED = /\b(?:thaw(?:ed|ing)|defrost(?:ed|ing))\b(?:\s+out\b)?|\b(?:descongelad[oa]s?|descongelando)\b/i;

/**
 * Food bought frozen, by its name: "frozen peas", "Birds Eye frozen peas", "chicken thighs
 * (frozen)", "espinacas congeladas". Not food sold thawed, which is kept in the fridge:
 * "previously frozen salmon" ("previamente congelado"), "never frozen chicken", "thawed
 * frozen shrimp".
 */
export function isFrozenFood(name: string): boolean {
  const n = name.toLowerCase();
  return (FROZEN.test(n) || CONGELADO.test(n)) && !THAWED.test(n);
}

/** Pick a sub-group for a food name. */
export const classify = memoString(classifyNow);

/**
 * The dish a Spanish name reads as, with what it's made of in front ("pastel de zanahoria"
 * is carrot cake). It's sorted and kept as the dish: a cake doesn't keep like carrots, a
 * potato omelette (Spain's tortilla) like potatoes, or a vanilla sponge cake like vanilla extract.
 */
export function spanishDish(name: string): string | undefined {
  return englishFood(name)?.match(/\b(?:cake|omelette|empanada|crepe|pancake|waffle|wafer|crouton|pastry|custard|souffle)s?$/)?.[0];
}

function classifyNow(name: string): GroupId {
  // Spanish names are sorted by the English food they mean ("queso crema" is cream cheese, not a dip).
  const g = classifyEnglish(spanishDish(name) ?? englishFood(name) ?? name);
  // Frozen greens are blanched and keep in the freezer like other frozen vegetables. Leafy
  // greens means fresh ones, which have no freezer time, so frozen spinach would get 5 days.
  return g === 'leafy' && isFrozenFood(name) ? 'veg' : g;
}

function classifyEnglish(name: string): GroupId {
  // Foods with "and" in their names read as spelled with "and": "Mac & Cheese" and
  // "mac 'n' cheese" are filed as "mac and cheese" is, not as cheese.
  const n = nameAndFoods(name.toLowerCase());
  // "Chicken sausage with carrots, celery and spices" is a sausage: what follows
  // "with" describes the food, so classify on the part before it first.
  const head = n.split(/\s+with\s+/)[0];
  if (head !== n) {
    const g = classifyEnglish(head);
    if (g !== 'other') return g;
  }
  // A brand name alone says which bottle it is: "Tito's" is vodka. "Heineken 0.0" is a soft drink.
  const brand = barGeneric(n);
  if (brand && !NOT_BAR.test(n) && !NA_DRINK.test(n)) return classifyEnglish(brand);
  for (const [re, g] of RULES) if (re.test(n)) return g;
  // Try again on the core name (singular, descriptors stripped).
  const c = coreName(name);
  if (c !== n) for (const [re, g] of RULES) if (re.test(c)) return g;
  return 'other';
}

const BAR_GROUPS = (Object.keys(GROUPS) as GroupId[]).filter((g) => GROUPS[g].section === 'bar');

/** A name one of the CREAM_OF rules reads. */
const CREAM_OF_NAME = new RegExp(CREAM_OF.map(([re]) => re.source).join('|'));

/**
 * Groups an older version filed some foods in wrongly. The group is saved with
 * the food (and shared with the household), so a fixed rule alone doesn't reach
 * food added before it: a saved group gives way when today's rules file the name
 * in one of the groups listed for it. Where the old rule misread only some names,
 * `only` picks them out and the rest stay put (coconut milk reads as Canned, but
 * one you keep under Milk & cream stays there).
 * Baking → Tortillas: "flour tortillas" read as flour.
 * Milk & cream, Poultry, Seafood → Baking, Breakfast, Canned: "cream of" foods
 * read as cream, or as chicken or fish ("cream of chicken soup").
 * Drinks and Other → the Bar: before the Bar section, wine and beer were Drinks and
 * other bottles Other. Moved, they show in the Bar and match recipes that call for them.
 */
const REFILED: Partial<Record<GroupId, { to: GroupId[]; only?: RegExp }>> = {
  baking: { to: ['tortillas'] },
  milk_cream: { to: ['baking', 'breakfast', 'canned'], only: CREAM_OF_NAME },
  poultry: { to: ['canned'], only: CREAM_OF_NAME },
  seafood: { to: ['canned'], only: CREAM_OF_NAME },
  drinks: { to: BAR_GROUPS },
  other: { to: BAR_GROUPS },
};

/** Saved groups that may need refiling (see savedGroup). */
export const REFILED_FROM = Object.keys(REFILED) as GroupId[];

/** The group of a saved food: its saved group, unless an older rule got it wrong. */
export function savedGroup(saved: string | null | undefined, name: string): GroupId {
  const now = classify(name);
  if (!saved || !(saved in GROUPS)) return now;
  const r = REFILED[saved as GroupId];
  return r && r.to.includes(now) && (!r.only || r.only.test(name.toLowerCase())) ? now : (saved as GroupId);
}

export function groupOf(id: string | undefined, name: string): Group {
  return (id && GROUPS[id as GroupId]) || GROUPS[classify(name)];
}

/**
 * Where a food usually lives: its group's home, but the freezer for food bought frozen
 * ("frozen peas", "frozen shrimp", "espinacas congeladas"), whatever its group. The group
 * still says what the food is, so frozen peas stay Vegetables and count for recipes that
 * call for peas (a group in the Frozen section wouldn't: inventory.itemMatches compares
 * sections). Group 'other' has no home of its own: `other` is the caller's guess for it.
 * A place the person gave (the add box, a list heading, "in the fridge") comes first.
 */
export function usualPlace(name: string, group: GroupId, other: Location = GROUPS.other.home): Location {
  if (isFrozenFood(name)) return 'freezer';
  return group === 'other' ? other : GROUPS[group].home;
}

/**
 * Sort foods into My Food sections ("🥦 Vegetables", "🧀 Dairy & eggs"), keeping their order.
 * A section comes in where its first food does, so a list ranked best first
 * still opens with the best one. "Other" is always last, as on My Food.
 */
export function bySection<T>(items: T[], nameOf: (item: T) => string): { section: Section; items: T[] }[] {
  const out = new Map<SectionId, T[]>();
  for (const item of items) {
    const id = GROUPS[classify(nameOf(item))].section;
    const list = out.get(id);
    if (list) list.push(item);
    else out.set(id, [item]);
  }
  const other = out.get('other');
  if (other) {
    out.delete('other');
    out.set('other', other);
  }
  return [...out].map(([id, list]) => ({ section: SECTIONS.find((s) => s.id === id)!, items: list }));
}

/** Typical days for a sub-group in a place (falls back to the fridge number). */
export function groupDays(g: Group, loc: Location): number {
  const d = g.days[loc === 'fridge' ? 0 : loc === 'freezer' ? 1 : 2];
  return d > 0 ? d : g.days[0] || 7;
}
