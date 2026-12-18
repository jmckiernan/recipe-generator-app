// Other names people give a food: brand names ("Boursin", "Spam", "Nutella") and
// spellings ("za'atar", "mayo", "scallions"). Recipes name a food one way (Simple
// meals name the type and give the brand as a tip), so a kitchen that lists it under
// another name still has it. Matching only: the name shown is always the one typed.

import { memoString } from './memo';

/** [pattern on the folded name, the name recipes use]. Whole names only, so "Oreo ice cream" stays ice cream. */
const ALIASES: [RegExp, string][] = [
  // Brands people use as the food's name.
  [/^boursin( cheese| spread)?$/, 'garlic and herb cheese spread'],
  [/^spam( lite| classic| less sodium)?$/, 'canned luncheon meat'],
  [/^nutella( spread)?$/, 'chocolate hazelnut spread'],
  [/^velveeta( cheese)?$/, 'processed cheese'],
  [/^ro ?tel( tomatoes)?$/, 'diced tomato with green chile'],
  [/^(canned )?(fire roasted )?diced tomatoes? (and|with) (green )?chil(e|es|ies|is)$/, 'diced tomato with green chile'],
  [/^old bay( seasoning)?$/, 'seafood seasoning'],
  [/^tajin( seasoning| clasico)?$/, 'chili-lime seasoning'],
  [/^(marmite|vegemite)$/, 'yeast extract spread'],
  [/^(lotus )?biscoff( spread| cookie butter)?$/, 'cookie butter'],
  [/^oreos?( cookies?)?$/, 'chocolate sandwich cookie'],
  [/^jell ?o( gelatin)?$/, 'flavored gelatin mix'],
  [/^bisquick( mix)?$/, 'baking mix'],
  [/^(marshmallow )?fluff$/, 'marshmallow creme'],
  [/^rolos?$/, 'chocolate-covered caramel candy'],
  [/^hondashi$/, 'dashi granules'],
  [/^branston( pickle)?$/, 'brown pickle'],
  [/^(kikkoman )?memmi$/, 'tsuyu'],
  [/^peppadews?( peppers?)?$/, 'peppadew pepper'],
  [/^lao gan ma$/, 'chili crisp'],
  [/^salsa autentica$/, 'salsa'], // Trader Joe's
  // Other names and spellings.
  [/^(za ?atar|zatar)$/, 'zaatar'],
  [/^(scallions?|spring onions?)$/, 'green onion'],
  [/^(heavy whipping|whipping) cream$/, 'heavy cream'],
  [/^half (and|n) half$/, 'half-and-half'],
  [/^(confectioners|icing) sugar$/, 'powdered sugar'],
  [/^dijon$/, 'dijon mustard'],
  [/^parmigiano( reggiano)?$/, 'parmesan'],
  [/^(unsweetened )?cocoa$/, 'cocoa powder'],
  [/^hot fudge( topping)?$/, 'hot fudge sauce'],
  [/^(popcorn|popping corn)$/, 'popcorn kernel'],
  [/^chipotles?( peppers?)? in adobo( sauce)?$/, 'chipotle in adobo'],
  [/^green (chiles?|chilies|chilis?)$/, 'green chile'],
  [/^(sticky|sweet) rice$/, 'glutinous rice'],
  [/^(anko|red bean paste)$/, 'sweet red bean paste'],
  [/^kaya( jam| spread)?$/, 'kaya coconut jam'],
  [/^(gai lan|kai lan)$/, 'chinese broccoli'],
  [/^rapini$/, 'broccoli rabe'],
  [/^celeriac$/, 'celery root'],
  [/^(hamburger meat|ground (chuck|round|sirloin))$/, 'ground beef'],
  [/^((king|tiger|jumbo) )?prawns?$/, 'shrimp'],
  [/^(tomato ketchup|catsup)$/, 'ketchup'],
  [/^balsamic$/, 'balsamic vinegar'],
  [/^romaine( hearts?)?$/, 'romaine lettuce'],
  [/^sourdough( loaf)?$/, 'sourdough bread'],
  [/^(pork rinds?|chicharrones)$/, 'chicharron'],
];

/** Lowercase, accents and apostrophes dropped, other marks to spaces: "Za'atar" → "zaatar", "Tajín" → "tajin". */
function fold(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * The name recipes use for a food typed under another name, or undefined when the
 * name is already theirs. Names with accents come back without them ("crème fraîche"
 * matches "creme fraiche"). "Mayo" at the end reads as mayonnaise ("sriracha mayo").
 */
export const aliasFood = memoString((raw: string): string | undefined => {
  const folded = fold(raw);
  if (!folded) return undefined;
  for (const [re, name] of ALIASES) if (re.test(folded)) return name;
  if (/(^| )mayo$/.test(folded)) return folded.replace(/mayo$/, 'mayonnaise');
  const plain = raw.toLowerCase();
  const accented = plain.normalize('NFD').replace(/[\u0300-\u036f]/g, '') !== plain;
  return accented ? folded : undefined;
});
