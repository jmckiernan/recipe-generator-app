// Allergens a packaged or prepared food usually has that its name doesn't show:
// "pesto" has pine nuts or cashews and cheese, "puff pastry" wheat and butter,
// "kimchi" fish sauce or salted shrimp, "chili crisp" soy and often sesame or peanuts.
//
// In words the allergy filter understands (ALLERGEN_GROUPS in taste.ts): "wheat flour",
// "milk", "egg", "soy", "sesame", "peanut", the tree nut by name, "fish", "shrimp",
// "oyster". Brands differ, so these err on the side of filtering too much, like the
// store meals' `contains` (data/storeMeals.ts). The allergy check reads them for every
// recipe, and the recipe bank generator also stores them on its ingredients.

import { englishFood } from './spanishFood';
import { memoString } from './memo';

const WHEAT = 'wheat flour';

const RULES: [RegExp, string[]][] = [
  // Pastry, doughs and baked goods.
  [/\bpuff pastry\b/, [WHEAT, 'milk']],
  [/\b(phyllo|filo)\b/, [WHEAT]],
  [/\b(pie crust|pie dough|pie shell|tart shell|pastry shell|graham cracker crust)\b/, [WHEAT, 'milk']],
  [/\b(crescent|biscuit dough|refrigerated biscuit|cinnamon roll|pizza dough|pizza crust|bread dough)\b/, [WHEAT, 'milk']],
  [/\bcookie dough\b/, [WHEAT, 'egg', 'milk', 'soy']],
  [/\b(cake|brownie|muffin|pancake|waffle|cornbread|biscuit|baking|cookie) mix\b|\bbisquick\b/, [WHEAT, 'egg', 'milk', 'soy']],
  [/\b(graham cracker|crackers?|pretzels?|saltines?|wafers?|shortbread|sandwich cookies?|oreos?|gingersnaps?|animal crackers?|digestives?|cookies?)\b/, [WHEAT, 'milk', 'soy']],
  [/\b(amaretti|biscotti)\b/, [WHEAT, 'egg', 'almond']],
  [/\b(brioche|challah|croissants?|hawaiian rolls?|sweet rolls?|pound cake|angel food cake|sponge cake|madeleines?|ladyfingers?|donuts?|doughnuts?|waffles?|pancakes?|crepes?|danish|scones?|naan)\b/, [WHEAT, 'egg', 'milk']],
  [/\b(panko|breadcrumbs?|bread crumbs?|croutons?|stuffing)\b/, [WHEAT]],
  [/\b(dumplings?|potstickers?|gyoza|wontons?|mandu|bao|shumai|siu mai|egg rolls?|spring roll wrappers?|empanadas?|pierogi|pierogies)\b/, [WHEAT, 'egg', 'soy', 'sesame']],
  [/\b(udon|ramen|soba|lo mein|chow mein|egg noodles?|instant noodles?|yakisoba)\b/, [WHEAT, 'egg', 'soy']],
  [/\b(gnocchi|spaetzle)\b/, [WHEAT, 'egg']],
  [/\b(tortellini|ravioli|agnolotti|cappelletti|fresh pasta)\b/, [WHEAT, 'egg', 'milk']],
  // Not plain "chicken tenders": recipes use the name for the raw cut and list their own breading.
  [/\b(meatballs?|nuggets?|chicken fingers?|popcorn chicken|fish sticks?|breaded|katsu|tempura|battered|corn dogs?)\b/, [WHEAT, 'egg', 'milk']],
  [/\b(fried onions?|crispy onions?|french fried onions?|crispy shallots?|fried shallots?)\b/, [WHEAT]],
  [/\bcream of (mushroom|chicken|celery|potato)\b/, ['milk', WHEAT]],
  [/\b(onion soup mix|soup mix|gravy mix|gravy)\b/, [WHEAT, 'soy', 'milk']],
  [/\b(taco|fajita) seasoning\b/, [WHEAT]],

  // Sauces, pastes and condiments.
  [/\bpesto\b/, ['pine nut', 'cashew', 'milk']],
  [/\b(chili crisp|chile crisp|chili crunch|chili onion crunch|crispy chili|chili oil with)\b/, ['soy', 'sesame', 'peanut']],
  [/\b(gochujang|ssamjang|doubanjiang|chili bean paste|black bean sauce|black bean garlic sauce)\b/, [WHEAT, 'soy']],
  [/\b(miso|doenjang|natto|tempeh|fermented black beans?)\b/, ['soy']],
  [/\bkimchi\b/, ['fish', 'shrimp']],
  [/\boyster sauce\b/, ['oyster', WHEAT, 'soy']],
  [/\bhoisin\b/, ['soy', WHEAT, 'sesame']],
  [/\b(teriyaki|tamari|eel sauce|unagi sauce|tonkatsu sauce|okonomiyaki sauce|yakitori sauce|stir[- ]fry sauce|general tso|orange sauce|katsu sauce|kecap manis|sweet soy)\b/, ['soy', WHEAT]],
  [/\bponzu\b/, ['soy', WHEAT, 'fish']],
  [/\b(tsuyu|mentsuyu|men tsuyu|memmi)\b/, ['soy', WHEAT, 'fish']],
  [/\b(curry roux|curry blocks?|curry sauce mix)\b/, [WHEAT, 'soy', 'milk']],
  [/\bmole\b/, ['peanut', 'sesame', WHEAT]],
  [/\bworcestershire\b/, ['fish']],
  [/\bcaesar\b/, ['fish', 'egg', 'milk']],
  [/\branch\b/, ['milk', 'egg']],
  [/\b(aioli|tartar sauce|remoulade|kewpie|japanese mayo|spicy mayo|sriracha mayo|chipotle mayo)\b/, ['egg']],
  [/\b(alfredo|vodka sauce|queso|tzatziki|raita|cheese sauce|bechamel|tikka masala sauce|butter chicken sauce|simmer sauce)\b/, ['milk']],
  [/\bkorma\b/, ['milk', 'cashew', 'almond']],
  [/\b(curry paste|massaman|panang|red curry|green curry|yellow curry)\b/, ['shrimp', 'fish']],
  [/\b(shrimp paste|belacan|xo sauce|bagoong)\b/, ['shrimp', 'fish']],
  [/\b(fish sauce|anchovy paste|bonito|dashi)\b/, ['fish']],
  [/\bfurikake\b/, ['sesame', 'fish', 'soy', WHEAT]],
  [/\b(tahini|hummus|halva|halvah|zaatar|za atar|everything bagel|everything seasoning|gomasio)\b/, ['sesame']],
  // Suya spice (yaji) is mostly ground peanuts.
  [/\b(suya|yaji)\b/, ['peanut']],
  [/\bdukkah\b/, ['hazelnut', 'sesame']],

  // Sweets and spreads.
  [/\b(nutella|chocolate hazelnut|hazelnut spread|gianduja)\b/, ['hazelnut', 'milk', 'soy']],
  [/\b(cookie butter|speculoos|biscoff)\b/, [WHEAT, 'soy']],
  [/\bpralines?\b/, ['pecan', 'milk']],
  [/\b(marzipan|almond paste|frangipane|amaretto|orgeat)\b/, ['almond']],
  [/\b(nougat|torrone)\b/, ['almond', 'egg']],
  [/\b(granola|muesli|trail mix|mixed nuts?|nut mix)\b/, ['almond', 'cashew', 'peanut', WHEAT]],
  // Often butter, milk powder, yogurt clusters or milk chocolate pieces.
  [/\b(granola|muesli|trail mix)\b/, ['milk']],
  [/\bchocolate\b/, ['milk', 'soy']],
  [/\b(caramels?|dulce de leche|butterscotch|toffee|fudge|cajeta)\b/, ['milk']],
  [/\b(whipped topping|cool whip|creamer|frosting|icing)\b/, ['milk', 'soy']],
  [/\b(ice cream|gelato|frozen custard|frozen yogurt|custard|pudding|flan|cheesecake)\b/, ['milk', 'egg']],
  [/\b(meringues?|marshmallow fluff|marshmallow creme|marshmallow cream)\b/, ['egg']],
  // Not "bean curd" (tofu).
  [/\b(lemon|lime|orange|citrus|passion fruit|passionfruit|grapefruit) curd\b/, ['egg', 'milk']],
  // Kaya is coconut jam thickened with eggs.
  [/\bkaya\b/, ['egg']],

  // Seafood products whose names hide the fish.
  [/\b(imitation crab|surimi|crab sticks?|kamaboko|fish cakes?|fishcakes?|fish balls?)\b/, ['fish', 'shrimp', WHEAT, 'egg']],
  [/\b(caviar|ikura|tobiko|masago|mentaiko|tarama)\b/, ['fish']],

  // Protein powder is usually whey or casein. Plant protein says so (NO_MILK below).
  [/\bprotein powders?\b/, ['milk']],

  // Cheeses and dairy foods the dairy word list doesn't name.
  [
    /\b(ricotta|mascarpone|paneer|halloumi|burrata|stracciatella|labneh|labne|ghee|kefir|skyr|cotija|crema|pecorino|manchego|camembert|havarti|chevre|boursin|asiago|fontina|taleggio|gorgonzola|roquefort|stilton|emmental|jarlsberg|comte|raclette|muenster|monterey jack|pepper jack|colby|quark|whey|casein|bocconcini|oaxaca|panela|cottage)\b/,
    ['milk'],
  ],
  [
    /\b(edam|neufchatel|grana padano|parmigiano|scamorza|caciocavallo|fior di latte|reblochon|limburger|munster|appenzeller|kasseri|kefalotyri|wensleydale|cheshire|leicester|gloucester|port salut|cambozola|babybel|laughing cow|cheez|velveeta|tvorog|requeson|cuajada)\b/,
    ['milk'],
  ],
  // Curd is yogurt in Indian recipes (not "bean curd", tofu); and Indian milk sweets.
  [/(?<!\bbean )\bcurds?\b|\b(dahi|lassi|malai|khoya|khoa|chhena|chenna|kulfi|rasmalai|ras malai|rasgulla|gulab jamun|barfi|burfi|kheer|shrikhand)\b/, ['milk']],
  // Butter sauces and desserts made with cream.
  [/\b(hollandaise|bearnaise|beurre|panna cotta|tres leches|tiramisu|creme brulee|creme anglaise|pastry cream|natillas)\b/, ['milk']],
  [/\b(creme brulee|creme anglaise|pastry cream|natillas)\b/, ['egg']],
  [/\b(tres leches|tiramisu)\b/, [WHEAT, 'egg']],
  // Most margarine has buttermilk, whey or milk solids; a dairy-free one says so (NO_MILK).
  [/\bmargarines?\b/, ['milk']],
];

function cleanEnglish(name: string): string {
  return (englishFood(name) ?? name)
    .toLowerCase()
    // Accents fold rather than split the word: "chèvre" is chevre, "crêpes" crepes.
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Names that say the food is made without milk or egg.
const NO_MILK = /\b(?:vegan|dairy-free|dairy free|plant-based|plant based|(?:pea|soy|rice|hemp|pumpkin seed|plant) protein)\b/;
const NO_EGG = /\b(?:vegan|egg-free|egg free|eggless)\b/;

/**
 * Allergens this food usually has that its name doesn't show, in the allergy
 * filter's words. Empty for whole foods. Cached: the bank repeats the same names.
 */
export const hiddenAllergens = memoString((name: string): string[] => {
  const n = cleanEnglish(name);
  if (!n) return [];
  const out = new Set<string>();
  for (const [re, words] of RULES) if (re.test(n)) for (const w of words) out.add(w);
  // A name that says the food is made without it hides none: "vegan pesto", "chocolate
  // plant-based protein powder". What the name itself says still counts (taste.ts).
  if (NO_MILK.test(n)) out.delete('milk');
  if (NO_EGG.test(n)) out.delete('egg');
  return [...out];
});
