// Baby-friendly: dishes a family can share with a baby who is 6 months or older and
// already eats solids. One set of rules for babies and toddlers alike: it's the
// strictest set, so it covers toddlers too.
//
// A dish is baby-friendly when nothing in it is unsafe or unsuitable for a baby:
// - no honey (botulism, under 12 months);
// - nothing hot: chili, jalapeño, hot sauce, curry paste... Mild spices and herbs are fine;
// - nothing a baby can choke on that can't be cut or mashed: whole nuts and seeds,
//   popcorn, hot dogs, candy, chips;
// - nothing raw that has to stay raw: sushi, ceviche, carpaccio, raw-egg sauces
//   like hollandaise or carbonara;
// - no fish high in mercury (swordfish, shark, king mackerel...);
// - no alcohol or caffeine;
// - no sweets or desserts, and no more than a little added sugar or syrup;
// - no salty processed food (bacon, ham, sausage, deli meat, pickles...), and no
//   more than a little soy sauce, fish sauce, miso, olives or capers;
// - no salad of raw leaves, which babies can't chew.
//
// Small tweaks are fine. They become tips in the "For the baby" note on the recipe:
// set the baby's portion aside before salting, leave off the optional chili flakes,
// quarter the grapes, shred the chicken. "A little" sugar or salty sauce is at most
// a teaspoon per serving. Something only served on top ("for serving", "to garnish")
// can stay off the baby's plate, so it's a tip, not a no.
//
// Common allergens (egg, dairy, peanut, wheat, fish...) don't count against a dish:
// pediatricians suggest offering them from about 6 months, one new food at a time.
// The note lists them instead.
//
// Sources: CDC, "Foods and Drinks to Avoid or Limit" for babies (honey, added sugars,
// salt, choking hazards); the American Academy of Pediatrics on HealthyChildren.org
// (choking hazards, starting allergens early); FDA/EPA advice about eating fish (mercury).
//
// The rules can't taste the food, so when they can't tell they say no. Bank recipes
// also carry a one-time AI review (recipe.baby, from `npm run bank -- baby`): a "no"
// there wins, and a "yes" still has to pass the rules. AI proposes, rules check.
//
// Everything here is pure and offline. babyCheck() is worked out once per recipe object.

import type { BabyReview, Recipe, RecipeIngredient } from './types';
import { memoString } from './memo';
import { parseNum } from './scale';
import { joinList, t, type Lang, type TKey } from '../i18n';

// ---------- What the check says ----------

/** Why a dish isn't baby-friendly. */
export type BabyReasonId =
  | 'honey'
  | 'spicy'
  | 'choking'
  | 'raw'
  | 'mercury'
  | 'alcohol'
  | 'caffeine'
  | 'sweets'
  | 'sugar'
  | 'salty'
  | 'saltySauce'
  | 'rawLeaves'
  /** The one-time review of the bank said no. */
  | 'review'
  /** A drink, not a dish: babies under 1 shouldn't have juice, and no one under 2 sweet drinks. */
  | 'drink'
  /** No ingredients to go by. */
  | 'unknown';

export interface BabyReason {
  id: BabyReasonId;
  /** The food or word that decided it ("honey", "red pepper flakes", "dessert"). */
  food: string;
}

/** Tips for the baby's portion, shown in the "For the baby" note. */
export type BabyTipId =
  | 'noHoney'
  | 'skip'
  | 'cookEggs'
  | 'cookThrough'
  | 'setAsideSalt'
  | 'setAsideSauce'
  | 'skipSugar'
  | 'lowSodium'
  | 'rinseBeans'
  | 'rotisserie'
  | 'cutRound'
  | 'softVeg'
  | 'driedFruit'
  | 'nutButter'
  | 'shredMeat'
  | 'flakeFish'
  | 'chopShellfish'
  | 'plainYogurt'
  | 'pasteurized';

/** The order tips are shown in: safety first. */
export const BABY_TIPS: BabyTipId[] = [
  'noHoney',
  'skip',
  'cookEggs',
  'cookThrough',
  'setAsideSalt',
  'setAsideSauce',
  'skipSugar',
  'lowSodium',
  'rinseBeans',
  'rotisserie',
  'cutRound',
  'softVeg',
  'driedFruit',
  'nutButter',
  'shredMeat',
  'flakeFish',
  'chopShellfish',
  'plainYogurt',
  'pasteurized',
];

export interface BabyTip {
  id: BabyTipId;
  /** The foods it's about, as the recipe names them. */
  foods?: string[];
}

/** The common allergens (the US "top 9"), as the note lists them. */
export type BabyAllergen = 'egg' | 'dairy' | 'peanut' | 'treeNut' | 'sesame' | 'wheat' | 'soy' | 'fish' | 'shellfish';

export const BABY_ALLERGENS: BabyAllergen[] = ['egg', 'dairy', 'peanut', 'treeNut', 'sesame', 'wheat', 'soy', 'fish', 'shellfish'];

export interface BabyCheck {
  /** Baby-friendly: the rules pass and the review (if any) didn't say no. */
  ok: boolean;
  /** What the rules alone say. */
  rulesOk: boolean;
  /** Why not. Empty when ok. */
  reasons: BabyReason[];
  /** Tweaks for the baby's portion, safety first. */
  tips: BabyTip[];
  /** Common allergens in the dish, in BABY_ALLERGENS order. */
  allergens: BabyAllergen[];
}

export type { BabyReview };

/** At most this much added sugar or salty sauce per serving still counts as "a little". */
export const SMALL_TSP_PER_SERVING = 1;

// ---------- Reading text ----------

/**
 * Lowercase, no accents, words separated by single spaces: "Jalapeño-lime" → "jalapeno lime".
 * Keeps digits, fractions, "/" and "." so amounts still read; "1-2" becomes "1 to 2".
 */
function norm(s: string): string {
  // Accents only where there are any: most text is plain ASCII.
  const plain = /[^\x00-\x7f]/.test(s) ? s.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : s;
  return plain
    .toLowerCase()
    .replace(/(\d)\s*[-–]\s*(\d)/g, '$1 to $2')
    .replace(/[^a-z0-9½⅓⅔¼¾⅛⅜⅝⅞/.]+/g, ' ')
    .trim();
}

/** Whole words: "chili" finds "chili powder", not "chilled". */
const words = (src: string) => new RegExp(`\\b(?:${src})\\b`);
const wordsAll = (src: string) => new RegExp(`\\b(?:${src})\\b`, 'g');

// ---------- Foods, by what they mean for a baby ----------
// Patterns read normalized text (see norm). Each kind of food can name look-alikes
// to ignore first ("safe": olive oil isn't olives, peanut butter isn't peanuts).

type Cat =
  // Never for a baby (unless only optional or served on top).
  | 'honey'
  | 'spicy'
  | 'choking'
  | 'raw'
  | 'mercury'
  | 'alcohol'
  | 'caffeine'
  | 'sweets'
  | 'salty'
  // Fine in small amounts.
  | 'sugar'
  | 'saltySauce'
  // Depends on how the dish is made.
  | 'leafy'
  | 'sprouts'
  | 'hardVeg'
  | 'jarSauce'
  // Tips.
  | 'salt'
  | 'lowSodium'
  | 'beans'
  | 'rotisserie'
  | 'round'
  | 'dried'
  | 'nutButter'
  | 'meat'
  | 'fish'
  | 'shellfish'
  | 'yogurt'
  | 'softCheese';

interface Kind {
  cat: Cat;
  re: RegExp;
  all: RegExp;
  safe?: RegExp;
  /** Names with these words don't count ("mild green chiles"). */
  unless?: RegExp;
}

const CHILI = String.raw`chil(?:e|i|li)(?:e?s)?`;
const NUTS = String.raw`nuts?|peanuts?|almonds?|walnuts?|pecans?|cashews?|pistachios?|hazelnuts?|filberts?|macadamias?(?: nuts?)?|brazil nuts?|pine nuts?|pignoli|chestnuts?`;
const VINEGAR = String.raw`(?:(?:red|white|rice|rice wine|sherry|champagne|cider|apple cider|malt|balsamic|wine|coconut|cane|distilled|black|chinkiang|ume|plum|raspberry|fig|white wine|red wine)\s+)*vinegar`;

const SPECS: { cat: Cat; src: string; safe?: string; unless?: string }[] = [
  { cat: 'honey', src: 'honey', safe: String.raw`honey colou?red|honey brown|honey golden|honeydew|honeycrisp` },
  {
    cat: 'spicy',
    src: [
      CHILI,
      String.raw`jalape ?n?os?|habaneros?|serranos?|cayenne|chipotles?|sriracha|hot sauces?|red pepper flakes?|crushed red peppers?|pepper flakes`,
      String.raw`gochujang|gochugaru|harissa|sambal(?: oelek)?|scotch bonnets?|birds? eye|ghost peppers?|buffalo|wasabi|cajun|creole seasoning`,
      String.raw`(?:jamaican )?jerk (?:seasoning|marinade|paste|sauce|spice|rub|chicken|pork|shrimp|tofu)|peri peri|piri piri|horseradish|curry paste|sichuan|szechuan|tabasco|cholula|valentina|tajin|pepper jack|hot paprika`,
      String.raw`aleppo|arbol|calabrian|fresno|shishitos?|padrons?|cherry peppers?|salsa verde|spicy|doubanjiang|doubanjang|laksa paste|tom yum|rendang|vindaloo|madras`,
      String.raw`hot (?:italian|sausages?|salsa|giardiniera|honey|peppers?|mustard|sauce|curry)`,
    ].join('|'),
    safe: String.raw`buffalo mozzarella|buffalo milk|sweet peppers?`,
    unless: String.raw`mild`,
  },
  {
    cat: 'choking',
    src: [
      NUTS,
      String.raw`sunflower seeds?|pumpkin seeds?|pepitas?|popcorn|hot dogs?|frankfurters?|wieners?|vienna sausages?|cocktail sausages?`,
      String.raw`marshmallows?|hard candy|candy canes?|lollipops?|gummy|gummies|jelly beans?|chips|crisps|pretzels?|croutons?`,
      String.raw`taco shells?|hard shells?|tostadas?|corn nuts|whole grapes|salad kits?`,
    ].join('|'),
    safe: [
      String.raw`(?:peanut|almond|cashew|hazelnut|pecan|walnut|pistachio|macadamia|sunflower|sunflower seed|nut|seed|pumpkin seed|pine nut|brazil nut)s? (?:butter|flour|meal|milk|oil|extract|paste|cream|sauce|spread|powder|cheese|yogurt|liqueur|dressing|crema|drink)s?`,
      String.raw`ground (?:\w+ )?(?:${NUTS})|almond breeze|(?:nut|peanut|tree nut) free|water chestnuts?|peanut satay(?: sauce)?`,
      String.raw`(?:chocolate|white chocolate|butterscotch|peanut butter|semi sweet chocolate|semisweet chocolate|dark chocolate|milk chocolate) chips?|pesto|satay|nutella|praline paste`,
    ].join('|'),
  },
  {
    cat: 'raw',
    src: String.raw`raw (?:eggs?|egg yolks?|yolks?|milk)|unpasteuri[sz]ed|sushi grade|sashimi grade|cookie dough|caesar dressing|aioli|hollandaise|bearnaise|homemade mayo(?:nnaise)?|eggnog|egg nog|tartare|carpaccio|gravlax|sashimi`,
  },
  { cat: 'mercury', src: String.raw`swordfish|shark|king mackerel|tilefish|marlin|orange roughy|bigeye(?: tuna)?` },
  {
    cat: 'alcohol',
    src: [
      String.raw`wines?|beers?|ale|lager|stout|porter|bourbon|whiskey|whisky|rum|vodka|gin|tequila|mezcal|brandy|cognac|sherry|marsala|madeira`,
      String.raw`vermouth|sake|mirin|shaoxing|soju|prosecco|champagne|cava|liqueurs?|kahlua|amaretto|grand marnier|triple sec|cointreau|limoncello`,
      String.raw`schnapps|guinness|hard cider|baileys|irish cream|calvados|armagnac|pisco|grappa|ouzo|sambuca|frangelico|chambord|aperol|campari`,
    ].join('|'),
    safe: String.raw`${VINEGAR}|ginger (?:ale|beer)|root beer|(?:rum|brandy|bourbon|whiskey|whisky|almond|vanilla) extract|non ?alcoholic \w+|alcohol free \w+|dealcoholi[sz]ed \w+`,
  },
  {
    cat: 'caffeine',
    src: String.raw`coffee|espresso|mocha|matcha|black tea|green tea|chai|cold brew|energy drinks?|cola|yerba mate|guarana|earl grey|oolong|tea bags?|brewed tea|iced tea`,
    safe: String.raw`chai spiced?|chai spices?`,
  },
  {
    cat: 'sweets',
    src: [
      String.raw`chocolate|cocoa|cacao|candy|candies|candied|caramels?|butterscotch|toffee|fudge|marshmallows?|frosting|icing|sprinkles|nonpareils`,
      String.raw`sweetened|condensed milk|whipped topping|cool whip|ice cream|sorbet|gelato|sherbet|cookies?|oreos?|graham crackers?|cake mix|brownie mix`,
      String.raw`pudding mix|instant pudding|jell o|jello|nutella|chocolate hazelnut spread|granola|craisins|dulce de leche|pie filling|whipped cream`,
      String.raw`meringues?|sodas?|root beer|ginger beer|ginger ale|lemonade|fruit punch|juice concentrate|candy melts|wafers?|ladyfingers?|savoiardi`,
      String.raw`pop tarts?|protein powder|stevia|monk fruit|erythritol|sucralose|splenda|aspartame|sugar free|xylitol|allulose|sweeteners?|biscoff|speculoos`,
    ].join('|'),
    safe: String.raw`baking soda|club soda|soda water|bicarbonate of soda|soda bread|(?:milk |dark )?chocolate (?:brown|colou?red|colou?r)|colou?r of (?:milk |dark )?chocolate`,
  },
  {
    cat: 'salty',
    src: [
      String.raw`bacon|ham|hams|ham hocks?|jamon|prosciutto|pancetta|guanciale|speck|salami|pepperoni|soppressata|sopressata|chorizo|sausages?`,
      String.raw`kielbasa|andouille|bratwursts?|brats|bologna|mortadella|pastrami|corned beef|deli|lunch ?meat|luncheon meat|cold cuts?|jerky|spam`,
      String.raw`smoked salmon|lox|smoked (?:trout|fish|mackerel|haddock|herring|whitefish|turkey|oysters|mussels)|kippers?|finnan haddie|salt cod|bacalao`,
      String.raw`kimchi|(?:taco|fajita|chili) seasoning|condensed (?:\w+ )?soup|cream of (?:mushroom|chicken|celery|potato) soup|american cheese`,
      String.raw`velveeta|processed cheese|cheez whiz|nacho cheese|instant ramen|ramen seasoning|cup noodles|frozen meatballs|precooked meatballs`,
      String.raw`salt pork|fatback|lardons?|chicharron(?:es)?|pork rinds|fried onions`,
    ].join('|'),
    safe: String.raw`olive oil`,
  },
  {
    cat: 'sugar',
    src: [
      String.raw`(?:(?:granulated|brown|white|cane|powdered|confectioners|confectioner s|coconut|turbinado|raw|demerara|caster|superfine|light brown|dark brown|palm|icing|muscovado|pearl|packed|light|dark|golden)\s+)*sugar`,
      String.raw`maple syrup|pancake syrup|simple syrup|syrup|agave(?: nectar| syrup)?|molasses|treacle|jam|jams|jelly|jellies|preserves|marmalade`,
      String.raw`fruit spread|apple butter|chutney|lemon curd|bbq sauce|barbecue sauce|barbeque sauce|teriyaki|hoisin|ketchup|catsup|sweet and sour`,
      String.raw`sweet ${CHILI}(?: sauce)?|plum sauce|duck sauce|balsamic glaze|glaze|cranberry sauce|sweet relish|relish|kecap manis|sweet soy sauce`,
      String.raw`char siu|orange sauce|caramel sauce|condensed milk|(?:mandarin )?orange chicken|general tso s?|sesame chicken|sweet and sour chicken|honey walnut`,
    ].join('|'),
    safe: String.raw`sugar snaps?(?: peas?)?|snap peas|sugar pumpkins?|no sugar added|no added sugar|sugar free|unsweetened`,
  },
  {
    cat: 'saltySauce',
    src: [
      String.raw`soy sauce|soya sauce|tamari|shoyu|liquid aminos|coconut aminos|aminos|fish sauce|nam pla|nuoc mam|oyster sauce|worcestershire(?: sauce)?`,
      String.raw`ponzu|stir fry sauce|steak sauce|maggi|black bean (?:garlic )?sauce|xo sauce|tonkatsu sauce|katsu sauce|okonomiyaki sauce|yakisoba sauce`,
      String.raw`miso|anchov(?:y|ies)|capers?|caperberr(?:y|ies)|olives?|kalamata|castelvetrano|tapenade|dashi granules|hondashi`,
      String.raw`pickles?|pickled|gherkins?|cornichons?|giardiniera|pepperoncini|banana peppers?|sauerkraut|old bay|sazon|adobo seasoning`,
      String.raw`soup mix|ranch (?:seasoning|mix|packet|dressing mix)`,
    ].join('|'),
    safe: String.raw`olive oils?|olive oil spray|pickling spice`,
  },
  {
    cat: 'leafy',
    src: String.raw`lettuces?|romaine|iceberg|arugula|rocket|spinach|kale|spring mix|mixed greens|salad greens|greens|mesclun|watercress|endive|radicchio|frisee|chard|collards?|cabbage|coleslaw mix|slaw mix|coleslaw|microgreens|mache|little gem|bibb`,
  },
  { cat: 'sprouts', src: String.raw`sprouts|pea shoots`, safe: String.raw`brussels sprouts?` },
  {
    cat: 'hardVeg',
    src: String.raw`carrots?|celery|apples?|cucumbers?|radish(?:es)?|bell peppers?|sweet peppers?|snap peas|snow peas|jicama|broccoli|cauliflower|corn|kohlrabi|fennel|onions?|shallots?|beets?|pears?|zucchini|green beans|asparagus|crudites`,
    safe: String.raw`green onions?|spring onions?|onion powder|garlic powder|apple cider|apple juice|applesauce|apple sauce|corn tortillas?|cornstarch|corn starch|cornmeal|corn meal|corn syrup|popcorn`,
  },
  {
    cat: 'jarSauce',
    src: String.raw`sauce|marinara|pesto|salsa|dressing|marinade|seasoning|simmer|curry|masala|seasoned|marinated|teriyaki|soyaki|chimichurri|gravy|glaze|tikka|korma|shawarma|carne asada|al pastor|bulgogi|potstickers?|gyoza|mandu|dumplings?|meatballs?|fried rice`,
  },
  {
    cat: 'salt',
    src: String.raw`salt|(?:garlic|onion|celery|seasoned|seasoning) salt|lawry s`,
    safe: String.raw`unsalted|epsom salt|salt pork|salt cod`,
  },
  {
    cat: 'lowSodium',
    src: [
      String.raw`broth|stock|bouillon|stock cubes?|tomato sauce|marinara|pasta sauce|pizza sauce|spaghetti sauce|salsa|pesto|enchilada sauce|alfredo sauce`,
      String.raw`refried beans|consomme|demi glace|gravy|crushed tomatoes|diced tomatoes|tomato puree|passata|fire roasted tomatoes|whole peeled tomatoes`,
      String.raw`san marzano tomatoes|creamed corn|baked beans|(?:chicken|vegetable|beef) base|canned \w+`,
    ].join('|'),
    safe: String.raw`stock pot|(?:low|reduced) sodium \w+(?: \w+)?|no salt added \w+(?: \w+)?|unsalted \w+(?: \w+)?|homemade \w+(?: \w+)?|salsa verde`,
  },
  {
    cat: 'beans',
    src: String.raw`beans?|chickpeas?|garbanzos?(?: beans)?|lentils|cannellini|black beans|kidney beans|pinto beans|navy beans|white beans`,
    safe: String.raw`green beans?|string beans?|coffee beans?|vanilla beans?|jelly beans?|edamame|bean sprouts?|refried beans|baked beans|bean thread`,
  },
  { cat: 'rotisserie', src: 'rotisserie' },
  {
    cat: 'round',
    src: String.raw`grapes?|cherry tomato(?:es)?|grape tomato(?:es)?|blueberr(?:y|ies)|cherries|mozzarella pearls|bocconcini|ciliegine|chickpeas?|garbanzos?(?: beans)?|edamame|meatballs?|berries|berry|olives?`,
    safe: String.raw`grape (?:juice|jelly)|(?:cherry|berry|blueberry) (?:pie filling|juice|jam|preserves|liqueur|sauce)|olive oils?`,
  },
  {
    cat: 'dried',
    src: String.raw`raisins?|sultanas?|currants?|dates?|prunes?|dried (?:apricots?|figs?|mango|cherries|blueberries|apples?|fruit|pineapple|papaya|cranberries)|craisins`,
  },
  {
    cat: 'nutButter',
    src: String.raw`(?:peanut|almond|cashew|sunflower(?: seed)?|nut|seed|hazelnut|pecan|walnut|pistachio|macadamia|soy nut) butters?|sunbutter|tahini`,
  },
  {
    cat: 'meat',
    src: String.raw`chicken|beef|steaks?|pork|lamb|turkey|veal|duck|venison|goat|bison|brisket|ribs?|chuck|sirloin|tenderloin|thighs?|drumsticks?|wings?|breasts?|chops?|roast|loin|flank|ribeye|mutton|rabbit`,
    safe: String.raw`(?:chicken|beef|turkey|pork|bone|vegetable|veggie|lamb) (?:broth|stock|bouillon|base|fat|skin|gravy)|chicken of the sea`,
    unless: String.raw`ground|minced|mince|bouillon|broth|stock`,
  },
  {
    cat: 'fish',
    src: String.raw`fish|salmon|tuna|cod|tilapia|halibut|trout|sardines?|mackerel|haddock|sea bass|bass|branzino|mahi(?: mahi)?|snapper|catfish|pollock|sole|flounder|herring|perch|walleye|grouper|monkfish|arctic char|swordfish`,
    safe: String.raw`fish sauce|fish spatula|goldfish|fish stock|fish broth`,
  },
  {
    cat: 'shellfish',
    src: String.raw`shrimp|prawns?|scallops?|lobster|crab|crabmeat|crawfish|crayfish|squid|calamari|octopus|clams?|mussels?|langoustines?`,
    safe: String.raw`shrimp paste|crab apples?`,
  },
  { cat: 'yogurt', src: String.raw`yogh?urt|skyr`, unless: String.raw`plain|unsweetened|natural` },
  {
    cat: 'softCheese',
    src: String.raw`queso fresco|queso blanco|panela|cotija|brie|camembert|blue cheese|bleu cheese|gorgonzola|roquefort|stilton|feta|goat cheese|chevre|burrata|queso oaxaca|oaxaca cheese`,
    unless: String.raw`pasteuri[sz]ed`,
  },
];

const KINDS: Kind[] = SPECS.map((s) => ({
  cat: s.cat,
  re: words(s.src),
  all: wordsAll(s.src),
  safe: s.safe ? wordsAll(s.safe) : undefined,
  unless: s.unless ? words(s.unless) : undefined,
}));

const KIND = new Map(KINDS.map((k) => [k.cat, k]));

/** The text with this kind's look-alikes blanked out. */
const clean = (k: Kind, text: string) => (k.safe ? text.replace(k.safe, ' ') : text);

/** Any word of any kind: most names ("garlic", "rice") have none, and one look settles them. */
const ANY_KIND = words(SPECS.map((x) => x.src).join('|'));

/** What a food name is, for a baby: each kind it falls in and the words that said so. Cached per name. */
const kindsOf = memoString((name: string): Map<Cat, string> => {
  const out = new Map<Cat, string>();
  if (!ANY_KIND.test(name)) return out;
  for (const k of KINDS) {
    if (k.unless?.test(name)) continue;
    const m = k.re.exec(clean(k, name));
    if (m) out.set(k.cat, m[0]);
  }
  return out;
});

// ---------- Whole-dish words: titles, tags, how it's made ----------

/** Titles that mean hot. Also every hot food word above. */
const SPICY_TITLE = words(
  String.raw`fiery|hot wings?|diablo|vindaloo|nashville hot|arrabbiata|arrabiata|kung pao|hot and sour|hot n sour|dan dan|mapo|firecracker|inferno|aguachile|buldak|tom yum|larb|laab|madras|phaal|jerk`,
);
/** Not raw at all: "oyster mushrooms". */
const RAW_TITLE_SAFE = wordsAll(String.raw`oyster mushrooms?`);
/** Dishes that are raw, or made with raw egg, and have to stay that way. */
const RAW_TITLE = words(
  String.raw`sushi|sashimi|poke|ceviche|aguachile|crudo|tartare|tataki|carpaccio|gravlax|gravad ?lax|lox|hollandaise|bearnaise|benedict|carbonara|tiramisu|eggnog|egg nog|mousse|aioli|cookie dough|raw|oysters?|kitfo|yukhoe|zabaglione|sabayon|rare`,
);
const DESSERT_TITLE = words(
  [
    String.raw`cupcakes?|cheesecakes?|cookies?|brownies?|blondies?|fudge|candy|truffles|cobblers?|crumbles?|ice cream|sorbet|gelato|popsicles?|ice pops?`,
    String.raw`milkshakes?|mousse|tiramisu|panna cotta|flan|creme brulee|cannoli|churros?|donuts?|doughnuts?|cinnamon rolls?|sticky buns?|sweet rolls?`,
    String.raw`danish|macarons?|macaroons?|baklava|energy (?:balls?|bites)|bliss balls|protein (?:balls?|bites)|s ?mores|trifle|eclairs?|biscotti|shortbread`,
    String.raw`meringues?|pavlova|sundaes?|frosting`,
    String.raw`(?:apple|berry|blueberry|peach|pear|cherry|plum|rhubarb|strawberry|fruit|mixed berry) crisps?`,
    String.raw`(?:apple|cherry|blueberry|berry|peach|pecan|pumpkin|key lime|lemon|lemon meringue|chocolate|cream|banana cream|coconut cream|strawberry|rhubarb|sweet potato|pear|mixed berry|custard|mud|hand|chess|buttermilk|whoopie|moon) pies?`,
    String.raw`(?:fruit|lemon|apple|pear|berry|custard|chocolate|egg|butter|treacle|frangipane|strawberry|raspberry|plum|cherry|blueberry|peach|fig|almond|pecan) tarts?`,
    String.raw`(?:lemon|granola|protein|cereal|magic|seven layer|7 layer|cookie|brownie|chocolate|rice krispie|krispie|blondie|cheesecake|candy) bars?`,
    String.raw`(?:rice|bread|chocolate|vanilla|banana|tapioca|butterscotch|sticky toffee|christmas|figgy|summer|bread and butter|caramel|coconut|mango|pistachio|lemon) puddings?`,
  ].join('|'),
);
/** "cake" is a dessert unless it's crab cakes, potato cakes... */
const CAKE = /\bcakes?\b/g;
const SAVORY_CAKE = new Set(
  'crab fish potato potatoes rice salmon tuna zucchini corn veggie vegetable bean quinoa shrimp cod lentil chickpea savory savoury polenta risotto tofu cauliflower broccoli pea spinach egg oat hash griddle hot latke'.split(' '),
);
const DESSERT_TAGS = new Set(['dessert', 'desserts', 'sweet', 'sweets', 'treat', 'treats', 'candy', 'cookies', 'cake']);
const SPICY_TAGS = new Set(['spicy', 'hot', 'extra spicy', 'fiery']);
/** Made for little ones: a dessert-like title is fine ("Baby banana pancakes"). The other rules still apply. */
const FOR_BABIES = words(String.raw`baby|babies|toddlers?|blw|baby led|for little ones`);
/**
 * Foods sold as "baby": baby spinach, baby back ribs, baby bella mushrooms. Not food
 * for babies, in a title or in a search (domain/search keeps them as plain words).
 */
export const BABY_FOODS = String.raw`back|back ribs|carrots?|spinach|potato(?:es)?|bok choy|kale|arugula|corn|bellas?|greens|gem|squash|zucchini|beets?|octopus|clams?|shrimp|lima(?: beans?)?|peas|eggplants?|lettuces?|romaine|tomato(?:es)?|cucumbers?|onions?|artichokes?|turnips?|peppers?|broccoli(?:ni)?|leeks?|mushrooms?|portobellos?|chard|swiss chard|squid|calamari|scallops?|mozzarella|ribs`;
/** The same in Spanish, where "baby" comes after the food: "espinacas baby". */
export const BABY_FOODS_ES = String.raw`espinacas?|zanahorias?|papas?|patatas?|elotes?|maiz|calabacitas?|calabacin(?:es)?|pulpos?|almejas?|camarones?|tomates?|jitomates?|pepinos?|berenjenas?|cebollas?|pimientos?|lechugas?|brocoli|rucula|arugula|kale|acelgas?|champinones?|hongos?|setas?|costillas?|alcachofas?|calamares?|mozzarella|bok choy`;
const BABY_FOOD_WORDS = words(String.raw`baby (?:${BABY_FOODS})`);

/** Eggs that may still be runny: cook the baby's until firm. */
const RUNNY_EGGS = words(
  String.raw`poached eggs?|poach(?:ed)? (?:an |the |\d )?eggs?|soft boiled|soft boil|jammy|sunny side|eggs? over (?:easy|medium)|over (?:easy|medium) eggs?|runny|just set|barely set|soft scrambl\w*|fried eggs?|fry the eggs?|crack (?:in )?(?:the |\d )?eggs?|crack in|eggs? in purgatory|shakshuka|soft cooked eggs?|\d minute eggs?|ramen eggs?|ajitama|onsen|coddled|baked eggs?|eggs? en cocotte|soft omelet(?:te)?|french omelet(?:te)?`,
);
/** Meat or fish served pink: cook the baby's all the way through. */
const UNDERCOOKED = words(String.raw`medium rare|rare|pink (?:in the )?(?:middle|center|centre|inside)|still pink|seared rare`);
/** Raw egg in the method. */
const RAW_EGG_STEP = words(String.raw`raw eggs?|raw yolks?|uncooked eggs?|raw egg yolks?`);
/** Words in a step that make what it adds optional. */
const OPTIONAL_STEP = words(
  [
    String.raw`if (?:you )?(?:like|want|wish|prefer|using|desired|available|you have (?:it|them|some))|optional|optionally|for serving|to serve|on the side`,
    String.raw`at the table|for garnish|to garnish|for topping|for dipping|top(?:ped)? (?:it |them |each \w+ |with )|garnish(?:ed)? with|sprinkle(?:d)? (?:it |them )?with`,
    String.raw`serve(?:d)? (?:it |them )?(?:with|alongside)|finish(?:ed)? with|to finish`,
  ].join('|'),
);
/** An ingredient that's only served on top or alongside. */
const SERVED_ON_TOP = words(String.raw`for (?:serving|drizzling|topping|garnish|garnishing|dipping|the table)|to (?:serve|garnish|top)|on the side|optional`);
/** Salt or seasoning in the method: set the baby's portion aside first. */
const SEASON_STEP = words(String.raw`salt|season (?:with|to taste|well|generously|it|them|the|both)|season to taste|seasoned`);

/**
 * A step that cooks what it names: "sauté the onions", "simmer until tender". Not
 * "roasted red peppers" or "cooked rice": those name a food, they don't cook one.
 */
const COOK_VERB = words(
  [
    String.raw`cook|cooks|cooking|saute|sautes|sauteing|fry|fries|frying|stir fry|air fry|roast|roasts|roasting|bake|bakes|baking|grill|grills|grilling`,
    String.raw`simmer\w*|boil|boils|boiling|steam|steams|steaming|carameli[sz]e|carameli[sz]ing|soften|softens|softening|sear|sears|searing|microwave`,
    String.raw`blanch\w*|brais(?:e|es|ing)|sweat|sweats|sweating|wilt|wilts|wilting|broil|broils|broiling|poach|poaches|poaching|char|chars|charring`,
    String.raw`until (?:soft|softened|tender|translucent|golden|browned|charred|caramelized|caramelised|wilted)`,
  ].join('|'),
);
/**
 * A step that grates, mashes or minces what it names: "grate the cucumber",
 * "carrots, finely grated". Raw, but small and soft enough. The verb has to be within
 * a few words of the food, so "grate the cheese" in a long step about carrots doesn't count.
 */
const SOFT_PREP = String.raw`grate|grates|grated|grating|mash|mashes|mashed|mashing|puree|purees|pureed|pureeing|blend|blends|blended|blending|mince|minces|minced|mincing|shred|shreds|shredded|shredding|finely (?:chop|chops|chopped|chopping|dice|dices|diced|dicing)`;
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
function softPrep(sentence: string, stem: string): boolean {
  const food = `${escapeRe(stem)}\\w*`;
  return new RegExp(String.raw`\b(?:${SOFT_PREP})\b(?: \S+){0,4} ${food}\b|\b${food}(?: \S+){0,3} (?:${SOFT_PREP})\b`).test(sentence);
}
/** An ingredient that's already soft or small enough: "grated", "minced", "roasted". */
const ALREADY_SOFT = words(
  String.raw`grated|minced|finely (?:chopped|diced|minced|grated)|pureed|mashed|cooked|roasted|sauteed|steamed|carameli[sz]ed|grilled|charred|baked|boiled|blanched|canned|jarred`,
);
/** Dishes whose leaves are eaten raw: a salad of them isn't for a baby. */
const SALAD = words(String.raw`salads?|slaw|coleslaw`);
/** Raw food stays raw in these: hard vegetables get grated, leaves stay off the baby's plate. */
const HANDHELD = words(String.raw`sandwich\w*|wraps?|tacos?|burritos?|subs?|hoagies?|burgers?|pitas?|lettuce wraps?|poke|tostadas?|nachos|sliders?|panini|club|po boy|banh mi|platter|board|snack plate`);

/** Deli meat in disguise: "turkey" or "roast beef" in a sandwich. */
const DELI_MEAT = /^(?:sliced )?(?:turkey|turkey breast|roast beef|chicken breast slices|sliced chicken)$/;

// ---------- Amounts ----------

const NUM = String.raw`(?:\d+\s+\d+\/\d+|\d+\/\d+|(?:\d+\s?)?[½⅓⅔¼¾⅛⅜⅝⅞]|\d+(?:\.\d+)?)`;
const UNIT = String.raw`fl\.? ?oz|fluid ounces?|teaspoons?|tsps?|tablespoons?|tbsps?|tbs|tbl|cups?|milliliters?|millilitres?|ml|liters?|litres?|grams?|kg|g|ounces?|oz|pounds?|lbs?|pinch(?:es)?|dash(?:es)?|splash(?:es)?|drizzle|t|c|l`;
const AMOUNT = new RegExp(
  String.raw`^\s*(?:about|around|roughly|approximately|approx\.?|scant|heaping|heaped|generous|level|an?|1)?\s*(${NUM})?(?:\s*(?:-|–|to|or)\s*(${NUM}))?\s*(${UNIT})\b`,
);
const TSP: [RegExp, number][] = [
  [/^(?:fl\.? ?oz|fluid ounces?|ounces?|oz)$/, 6],
  [/^(?:teaspoons?|tsps?)$/, 1],
  [/^(?:tablespoons?|tbsps?|tbs|tbl|t)$/, 3],
  [/^(?:cups?|c)$/, 48],
  [/^(?:milliliters?|millilitres?|ml)$/, 1 / 4.93],
  [/^(?:liters?|litres?|l)$/, 203],
  // Grams of sugar or sauce: about 4 g a teaspoon (erring toward more).
  [/^(?:grams?|g)$/, 1 / 4],
  [/^kg$/, 250],
  [/^(?:pounds?|lbs?)$/, 96],
  [/^pinch(?:es)?$/, 1 / 16],
  [/^dash(?:es)?$/, 1 / 8],
  [/^splash(?:es)?$/, 1],
  [/^drizzle$/, 3],
];

/** Teaspoons in an amount: "2 tbsp" → 6, "¼ cup" → 12, "1-2 tsp" → 2 (the most). Undefined when it doesn't say. */
export function teaspoons(amount: string | undefined): number | undefined {
  if (!amount) return undefined;
  const m = AMOUNT.exec(amount.toLowerCase().replace(/(\d)\s*[-–]\s*(\d)/g, '$1 to $2'));
  if (!m) return undefined;
  const per = TSP.find(([re]) => re.test(m[3]))?.[1];
  if (per === undefined) return undefined;
  // "1 ½" → "1½", the way parseNum reads it.
  const num = (x: string) => parseNum(x.replace(/\s+(?=[½⅓⅔¼¾⅛⅜⅝⅞])/, ''));
  const qty = m[2] ? num(m[2]) : m[1] ? num(m[1]) : 1;
  return Number.isFinite(qty) ? qty * per : undefined;
}

/** The amount written just before a food in a step: "whisk in 2 tbsp soy sauce" → 6 teaspoons. */
const AMOUNT_BEFORE = new RegExp(String.raw`(${NUM}(?:\s*to\s*${NUM})?\s*(?:${UNIT}))\.?\s+(?:of\s+)?(?:[a-z]+\s+){0,2}$`);
function amountBefore(sentence: string, at: number): number | undefined {
  const m = AMOUNT_BEFORE.exec(sentence.slice(Math.max(0, at - 40), at));
  return m ? teaspoons(m[1]) : undefined;
}

// ---------- The check ----------

interface Found {
  reasons: BabyReason[];
  tips: Map<BabyTipId, Set<string>>;
  allergens: Set<BabyAllergen>;
}

function addTip(f: Found, id: BabyTipId, food?: string) {
  let foods = f.tips.get(id);
  if (!foods) f.tips.set(id, (foods = new Set()));
  if (food) foods.add(food);
}

function addReason(f: Found, id: BabyReasonId, food: string) {
  if (!f.reasons.some((r) => r.id === id && r.food === food)) f.reasons.push({ id, food });
}

/** Never for a baby: a "no" when the dish needs it, a "leave it out" when it doesn't. */
const HARD: Cat[] = ['honey', 'spicy', 'choking', 'raw', 'mercury', 'alcohol', 'caffeine', 'sweets', 'salty'];

/** One of the "never" foods: a reason when it's in the dish, a tip when it can stay out. */
function hard(f: Found, cat: Cat, food: string, canSkip: boolean) {
  if (canSkip) addTip(f, cat === 'honey' ? 'noHoney' : 'skip', cat === 'honey' ? undefined : food);
  else addReason(f, cat as BabyReasonId, food);
}

/**
 * Sugar or a salty sauce: fine up to a teaspoon a serving, as a tip; more, or an
 * amount the recipe doesn't give, means no. `tsp` undefined = not said.
 */
function measured(f: Found, cat: 'sugar' | 'saltySauce', food: string, tsp: number | undefined, servings: number, canSkip: boolean) {
  if (canSkip) return addTip(f, 'skip', food);
  if (tsp !== undefined && tsp / servings <= SMALL_TSP_PER_SERVING) {
    return addTip(f, cat === 'sugar' ? 'skipSugar' : 'setAsideSauce', food);
  }
  addReason(f, cat, food);
}

const ingName = (i: RecipeIngredient) => norm(i.name);

/** "Tomatoes" → "tomato", "sauces" → "sauc": enough to compare names. */
const singular = (s: string) => s.replace(/(?:es|s)\b/g, '');

/** Is this word one of the recipe's ingredients already? Then a step mentioning it isn't news. */
function covered(word: string, names: string[]): boolean {
  const w = singular(word);
  return names.some((name) => {
    const n = singular(name);
    return n.length >= 3 && (n.includes(w) || w.includes(n));
  });
}

/** Foods a step can add that matter for a baby. */
const STEP_CATS: Cat[] = [...HARD, 'sugar', 'saltySauce', 'lowSodium'];
/** Any of them, to skip steps that mention none (most of them). */
const STEP_FOODS = words(SPECS.filter((s) => STEP_CATS.includes(s.cat)).map((s) => s.src).join('|'));
/** Never one of them, whatever else is around: blanked before that quick look. */
const STEP_SAFE = wordsAll(String.raw`olive oils?|baking soda|club soda|soda water|stock ?pot|${VINEGAR}`);
const SENTENCE = /[;!?]|\.(?!\d)/;

/**
 * The rules. `full`: also every tip and allergen, for the recipe screen. Without it,
 * only the verdict, stopping at the first "no": lists and search check every recipe.
 */
function runChecks(r: Recipe, full: boolean): Found {
  const f: Found = { reasons: [], tips: new Map(), allergens: new Set() };
  const done = () => !full && f.reasons.length > 0;
  if (r.baby?.ok === false) addReason(f, 'review', 'review');
  // Drinks have their own page and stay out of food lists; this is about family meals.
  if (r.drink) addReason(f, 'drink', 'drink');
  if (!r.ingredients.length) addReason(f, 'unknown', '');
  if (done()) return f;

  const servings = Math.max(1, r.servings ?? 2);
  const title = norm(r.title);
  const tags = r.tags.map((x) => norm(x));
  const names = r.ingredients.map(ingName);
  const handheld = HANDHELD.test(title) || tags.some((x) => HANDHELD.test(x));
  // "Egg salad sandwich": the salad is the filling, not a bowl of leaves.
  const salad = (SALAD.test(title) || tags.includes('salad') || tags.includes('slaw')) && !handheld;
  // Raw food stays raw here. In sandwiches and wraps only the leaves are sure to be raw.
  const rawDish = salad || r.kind === 'assembly' || tags.includes('no cook') || /\bno ?cook\b/.test(title);
  // Does a step cook this vegetable, or grate or mash it? "Sauté the onions", "grate
  // the cucumber" → it isn't a hard raw piece.
  let sentences: string[] | undefined;
  const softened = (food: string) => {
    const stem = (food.split(' ').pop() ?? food).replace(/(?:es|s)$/, '');
    sentences ??= (r.steps ?? []).flatMap((x) => norm(x).split(SENTENCE));
    return sentences.some((x) => x.includes(stem) && (COOK_VERB.test(x) || softPrep(x, stem)));
  };
  const sandwich = r.kind === 'assembly' || /\b(?:sandwich\w*|subs?|hoagies?|panini|club|melts?|sliders?|wraps?)\b/.test(title);

  // The dish as a whole: title and tags.
  // "Burrito bowl (Chipotle-style)": the restaurant isn't an ingredient.
  let titleText = r.copycat ? title.replace(norm(r.copycat.restaurant), ' ') : title;
  if (BABY_FOOD_WORDS.test(titleText)) titleText = titleText.replace(BABY_FOOD_WORDS, ' ');
  // Made for little ones: "Baby banana oat cookies" isn't a dessert by its name. The
  // ingredients still have to pass.
  const forBabies = FOR_BABIES.test(titleText);
  for (const cat of ['honey', 'spicy', 'raw', 'mercury', 'alcohol', 'caffeine', 'sweets', 'salty'] as Cat[]) {
    if (cat === 'sweets' && forBabies) continue;
    const k = KIND.get(cat)!;
    const m = k.re.exec(clean(k, titleText));
    if (m && !k.unless?.test(titleText)) addReason(f, cat as BabyReasonId, m[0]);
  }
  const spicyTitle = SPICY_TITLE.exec(titleText);
  if (spicyTitle) addReason(f, 'spicy', spicyTitle[0]);
  if (tags.some((x) => SPICY_TAGS.has(x))) addReason(f, 'spicy', 'spicy');
  const rawTitle = RAW_TITLE.exec(titleText.replace(RAW_TITLE_SAFE, ' '));
  if (rawTitle) addReason(f, 'raw', rawTitle[0]);
  if (!forBabies) {
    const dessert = DESSERT_TITLE.exec(titleText)?.[0] ?? sweetCake(titleText);
    if (dessert) addReason(f, 'sweets', dessert);
    else if (tags.some((x) => DESSERT_TAGS.has(x))) addReason(f, 'sweets', 'dessert');
  }
  if (done()) return f;
  if (full && RUNNY_EGGS.test(title)) addTip(f, 'cookEggs');
  if (full && UNDERCOOKED.test(title)) addTip(f, 'cookThrough');

  // Each ingredient.
  for (const [idx, ing] of r.ingredients.entries()) {
    const name = names[idx];
    if (full && !ing.optional) allergensIn(f, [name, ...(ing.contains ?? []).map(norm)]);
    const kinds = kindsOf(name);
    if (!kinds.size) continue;
    const label = ing.name.trim().toLowerCase();
    const said = norm(`${ing.amount ?? ''} ${ing.name}`);
    const canSkip = !!ing.optional || SERVED_ON_TOP.test(said);

    for (const cat of HARD) if (kinds.has(cat)) hard(f, cat, label, canSkip);
    if (kinds.has('sugar')) measured(f, 'sugar', label, teaspoons(ing.amount), servings, canSkip);
    if (kinds.has('saltySauce')) measured(f, 'saltySauce', label, teaspoons(ing.amount), servings, canSkip);
    if (ing.product && kinds.has('jarSauce') && !kinds.has('lowSodium')) {
      // A store's own sauce or seasoned product: there's no picking a low-salt one.
      hard(f, 'salty', ing.product.toLowerCase(), canSkip);
    }
    if (sandwich && DELI_MEAT.test(name)) hard(f, 'salty', label, canSkip);
    if (canSkip) continue;

    if (kinds.has('leafy')) {
      if (salad) addReason(f, 'rawLeaves', label);
      else if (rawDish || handheld) addTip(f, 'skip', label);
    }
    if (!full) continue;
    // Tips for what stays in.
    if (kinds.has('sprouts') && (rawDish || handheld)) addTip(f, 'skip', label);
    if (kinds.has('hardVeg') && (rawDish || handheld) && !kinds.has('leafy') && !ALREADY_SOFT.test(said) && !softened(kinds.get('hardVeg')!)) {
      addTip(f, 'softVeg', label);
    }
    if (kinds.has('salt')) addTip(f, 'setAsideSalt');
    if (kinds.has('lowSodium') || (kinds.has('beans') && /\bcans?\b|\bcanned\b/.test(said))) {
      addTip(f, 'lowSodium', label);
      if (kinds.has('beans')) addTip(f, 'rinseBeans');
    }
    if (kinds.has('rotisserie')) addTip(f, 'rotisserie');
    if (kinds.has('round')) addTip(f, 'cutRound', label);
    if (kinds.has('dried')) addTip(f, 'driedFruit', label);
    if (kinds.has('nutButter')) addTip(f, 'nutButter');
    if (kinds.has('meat')) addTip(f, 'shredMeat');
    if (kinds.has('fish')) addTip(f, 'flakeFish');
    if (kinds.has('shellfish')) addTip(f, 'chopShellfish', label);
    if (kinds.has('yogurt')) addTip(f, 'plainYogurt');
    if (kinds.has('softCheese')) addTip(f, 'pasteurized', label);
  }
  if (done()) return f;

  // The method: foods the steps add that the ingredient list doesn't name (built-in
  // recipes leave staples like salt, sugar and soy sauce to the steps), and how it's cooked.
  for (const step of r.steps ?? []) {
    const text = norm(step);
    if (RAW_EGG_STEP.test(text)) addReason(f, 'raw', 'raw egg');
    if (full) {
      if (RUNNY_EGGS.test(text)) addTip(f, 'cookEggs');
      if (UNDERCOOKED.test(text)) addTip(f, 'cookThrough');
      if (SEASON_STEP.test(text)) addTip(f, 'setAsideSalt');
    }
    const foods = STEP_FOODS.test(text.replace(STEP_SAFE, ' '));
    if (foods || full) {
      for (const sentence of text.split(SENTENCE)) {
        if (!sentence.trim()) continue;
        if (foods) stepFoods(f, sentence, names, OPTIONAL_STEP.test(sentence), servings);
        if (full) allergensIn(f, [sentence], names);
      }
    }
    if (done()) return f;
  }
  return f;
}

/** Foods a step adds that aren't in the ingredient list. */
function stepFoods(f: Found, sentence: string, names: string[], optional: boolean, servings: number) {
  for (const cat of STEP_CATS) {
    const k = KIND.get(cat)!;
    const text = clean(k, sentence);
    k.all.lastIndex = 0;
    for (let m = k.all.exec(text); m; m = k.all.exec(text)) {
      const word = m[0];
      if (covered(word, names)) continue;
      if (k.unless?.test(sentence.slice(Math.max(0, m.index - 12), m.index + word.length))) continue;
      if (cat === 'lowSodium') addTip(f, 'lowSodium', word);
      else if (cat === 'sugar' || cat === 'saltySauce') {
        const tsp = amountBefore(sentence, m.index);
        // A salty sauce the steps add without saying how much (the built-ins: "toss with
        // soy sauce") goes in near the end, so the baby's portion can be set aside first.
        if (cat === 'saltySauce' && tsp === undefined && !optional) addTip(f, 'setAsideSauce', word);
        else measured(f, cat, word, tsp, servings, optional);
      }
      // Nuts or chips a step adds ("top with almonds") are a garnish: a tip, not a no.
      else hard(f, cat, word, optional || cat === 'choking');
    }
  }
}

/** "Chocolate lava cake" → "cake"; "crab cakes" → undefined. */
function sweetCake(title: string): string | undefined {
  CAKE.lastIndex = 0;
  for (let m = CAKE.exec(title); m; m = CAKE.exec(title)) {
    const before = title.slice(0, m.index).trim().split(' ').pop() ?? '';
    if (!SAVORY_CAKE.has(before)) return m[0];
  }
  return undefined;
}

// ---------- Allergens ----------

const ALLERGEN_SPECS: { id: BabyAllergen; src: string; safe?: string }[] = [
  { id: 'egg', src: String.raw`eggs?|egg yolks?|egg whites?|yolks?|mayo|mayonnaise|aioli|meringues?|custard|brioche|challah` },
  {
    id: 'dairy',
    src: [
      String.raw`milk|cheeses?|butter|cream|yogh?urt|ghee|buttermilk|sour cream|cream cheese|half and half|whey|casein|kefir|ricotta|mozzarella|cheddar`,
      String.raw`parmesan|parmigiano|pecorino|feta|paneer|queso|gruyere|gouda|brie|camembert|provolone|mascarpone|burrata|cottage cheese|halloumi|cotija`,
      String.raw`monterey jack|colby|swiss|emmental|manchego|asiago|fontina|havarti|muenster|gorgonzola|roquefort|stilton|labneh|creme fraiche|ice cream`,
      String.raw`evaporated milk|condensed milk|milk powder|alfredo|bechamel|tzatziki|raita|pesto|velveeta|american cheese|skyr`,
    ].join('|'),
    safe: [
      String.raw`(?:coconut|almond|oat|soy|rice|cashew|hemp|pea|macadamia|flax|plant|plant based|non dairy|dairy free|vegan) (?:milk|cream|butter|yogh?urt|cheese|creamer|sour cream|cream cheese)s?`,
      String.raw`(?:peanut|almond|cashew|sunflower|sunflower seed|nut|seed|apple|pumpkin|cocoa|shea|cookie|soy|pecan|walnut|hazelnut|pistachio|macadamia) butters?`,
      String.raw`butternut|butter beans?|butter lettuce|butterhead|buttercup|cream of tartar|cream of coconut|coconut cream|cream soda|dairy free \w+`,
      String.raw`swiss chard|ice cream scoops?|butter knife|cheese grater|cream colou?red`,
    ].join('|'),
  },
  { id: 'peanut', src: String.raw`peanuts?|peanut butter|pb2|satay|groundnuts?`, safe: String.raw`peanut oil|peanut free` },
  {
    id: 'treeNut',
    src: String.raw`almonds?|walnuts?|pecans?|cashews?|pistachios?|hazelnuts?|filberts?|macadamias?|brazil nuts?|pine nuts?|pignoli|nutella|praline|marzipan|frangipane|pesto|nuts|mixed nuts|amaretto|frangelico|nut butter|chestnuts?`,
    safe: String.raw`water chestnuts?|(?:tree )?nut free|coconut`,
  },
  { id: 'sesame', src: String.raw`sesame|tahini|benne|hummus|houmous|za ?atar|furikake|everything bagel|halvah?|gomasio|gomashio` },
  {
    id: 'wheat',
    src: [
      String.raw`flour|bread|breads|breadcrumbs?|bread crumbs?|panko|pasta|spaghetti|penne|macaroni|elbows?|rigatoni|fusilli|farfalle|linguine|fettuccine`,
      String.raw`lasagna|lasagne|orzo|ziti|tortellini|ravioli|gnocchi|noodles?|ramen|udon|soba|couscous|tortillas?|pita|naan|buns?|bagels?|english muffins?`,
      String.raw`crackers?|croutons?|farro|bulgur|semolina|seitan|wheat|puff pastry|pie crust|(?:pizza|bread|pie|pastry|cookie|biscuit|dumpling|pasta) dough|wontons?|dumpling wrappers?|biscuits?`,
      String.raw`(?:dinner|bread|hoagie|sub|kaiser|brioche|hawaiian|crescent|egg) rolls?|baguette|ciabatta|brioche|challah|sourdough|graham|pancakes?|waffles?`,
      String.raw`muffins?|crepes?|phyllo|filo|flatbread|lavash|matzo`,
      String.raw`orecchiette|pappardelle|tagliatelle|cavatappi|soy sauce|teriyaki|beer`,
    ].join('|'),
    safe: [
      String.raw`(?:almond|coconut|rice|oat|chickpea|garbanzo|corn|tapioca|cassava|potato|buckwheat|sorghum|millet|teff|quinoa|lentil|bean|gluten free|arrowroot|sweet rice|banana|plantain|cauliflower) (?:flour|pasta|noodles?|tortillas?|crackers?|bread|crust|wraps?|cakes?)`,
      String.raw`corn tortillas?|rice noodles?|glass noodles?|cellophane noodles?|rice paper|rice vermicelli|gluten free \w+|zucchini noodles|spaghetti squash|sweet potato noodles?|shirataki|kelp noodles|bean thread|cornbread mix`,
      String.raw`muffin (?:tins?|pans?|cups?|liners?)|cake pans?|cookie (?:sheets?|scoops?|cutters?)|bread (?:knife|pan)|loaf pans?|pie (?:dish|plate|pan)s?|tortilla press|biscuit cutters?|pasta (?:pot|water)|waffle (?:irons?|makers?|sections?|plates?)`,
    ].join('|'),
  },
  {
    id: 'soy',
    src: String.raw`soy|soya|soybeans?|tofu|tempeh|edamame|miso|tamari|shoyu|natto|tvp|textured vegetable protein|teriyaki|hoisin|ponzu|black bean (?:garlic )?sauce|doubanjiang`,
    safe: String.raw`soy free|soy nut free`,
  },
  {
    id: 'fish',
    src: [
      String.raw`fish|salmon|tuna|cod|tilapia|halibut|trout|sardines?|anchov(?:y|ies)|mackerel|haddock|sea bass|bass|branzino|mahi(?: mahi)?|snapper|catfish`,
      String.raw`pollock|swordfish|sole|flounder|herring|perch|walleye|grouper|monkfish|arctic char|bonito|katsuobushi|fish sauce|nam pla|nuoc mam`,
      String.raw`worcestershire|caesar dressing|dashi|bottarga|roe|caviar|lox|surimi|imitation crab`,
    ].join('|'),
    safe: String.raw`fish spatula|goldfish|swedish fish`,
  },
  {
    id: 'shellfish',
    src: String.raw`shrimp|prawns?|crab|crabmeat|lobster|langoustines?|crawfish|crayfish|scallops?|clams?|mussels?|oysters?|squid|calamari|octopus|cuttlefish|shellfish|oyster sauce|shrimp paste|xo sauce`,
    safe: String.raw`oyster mushrooms?|crab apples?|imitation crab`,
  },
];

const ALLERGENS = ALLERGEN_SPECS.map((a) => ({
  id: a.id,
  all: wordsAll(a.src),
  safe: a.safe ? wordsAll(a.safe) : undefined,
}));

/** Allergens in one food name, cached. */
const allergensOfName = memoString((text: string): BabyAllergen[] =>
  ALLERGENS.filter((a) => {
    const s = a.safe ? text.replace(a.safe, ' ') : text;
    a.all.lastIndex = 0;
    return a.all.test(s);
  }).map((a) => a.id),
);

/**
 * Add the allergens in these texts. With `names` (a step), only foods the
 * ingredient list doesn't already name count, so "top with the parmesan" when
 * parmesan is optional doesn't list dairy.
 */
function allergensIn(f: Found, texts: string[], names?: string[]) {
  for (const text of texts) {
    if (!names) {
      for (const a of allergensOfName(text)) f.allergens.add(a);
      continue;
    }
    for (const a of ALLERGENS) {
      if (f.allergens.has(a.id)) continue;
      const s = a.safe ? text.replace(a.safe, ' ') : text;
      a.all.lastIndex = 0;
      for (let m = a.all.exec(s); m; m = a.all.exec(s)) {
        if (!covered(m[0], names)) {
          f.allergens.add(a.id);
          break;
        }
      }
    }
  }
}

// ---------- Results ----------

const checks = new WeakMap<Recipe, BabyCheck>();
const verdicts = new WeakMap<Recipe, boolean>();

/** Is this dish baby-friendly, and what does the baby's portion need? Worked out once per recipe object. */
export function babyCheck(r: Recipe): BabyCheck {
  const hit = checks.get(r);
  if (hit) return hit;
  const f = runChecks(r, true);
  const tips: BabyTip[] = BABY_TIPS.filter((id) => f.tips.has(id)).map((id) => {
    const foods = [...f.tips.get(id)!];
    return foods.length ? { id, foods } : { id };
  });
  const out: BabyCheck = {
    ok: f.reasons.length === 0,
    rulesOk: !f.reasons.some((x) => x.id !== 'review'),
    reasons: f.reasons,
    tips,
    allergens: BABY_ALLERGENS.filter((a) => f.allergens.has(a)),
  };
  checks.set(r, out);
  return out;
}

/** Baby-friendly: fine for babies 6 months and up who eat solids, with the tips in the note. Cached per recipe. */
export function isBabyFriendly(r: Recipe): boolean {
  const full = checks.get(r);
  if (full) return full.ok;
  let ok = verdicts.get(r);
  if (ok === undefined) verdicts.set(r, (ok = runChecks(r, false).reasons.length === 0));
  return ok;
}

/** The review's own tips for this dish, in the app's language (English when there's no Spanish). */
export function babyReviewTips(r: Recipe, lang: Lang): string[] {
  const review = r.baby;
  if (!review?.ok) return [];
  const tips = lang === 'es' && review.tipsEs?.length ? review.tipsEs : review.tips;
  return (tips ?? []).filter((x) => x.trim().length > 0);
}

/** One tip as a sentence, in the app's language. */
export function babyTipText(tip: BabyTip): string {
  // "Leave out the sugar (sugar)" would say it twice.
  const foods = (tip.foods ?? []).filter((x) => !(tip.id === 'skipSugar' && x === 'sugar'));
  const key = tip.id === 'skipSugar' && !foods.length ? 'skipSugarPlain' : tip.id;
  return t(`plan.recipe.baby.tips.${key}` as TKey, { foods: joinList(foods) });
}

/** "egg", "tree nuts"... in the app's language, lowercase for the middle of a sentence. */
export function babyAllergenLabel(a: BabyAllergen): string {
  return t(`plan.recipe.baby.allergens.${a}` as TKey);
}

/** "This dish has egg, dairy and wheat…", or undefined when it has none of them. */
export function babyAllergenText(allergens: BabyAllergen[]): string | undefined {
  if (!allergens.length) return undefined;
  return t('plan.recipe.baby.allergensBody', { list: joinList(allergens.map(babyAllergenLabel)) });
}
