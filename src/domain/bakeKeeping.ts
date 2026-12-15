// How long a bake keeps, and where: the bake's own clock for its saved leftovers.
//
// A leftover dinner keeps about 4 days in the fridge, but bakes don't follow that
// clock: cookies keep 5 days on the counter in a sealed tin, banana bread 4, a fruit
// pie 4 in the fridge, cheesecake 5 in the fridge, and a cream pie 3. Most bakes
// freeze for about 3 months; custards, cream pies and whipped cream don't freeze.
//
// Days are for best quality, on the short side of what these sources give:
// FoodSafety.gov's storage chart (pies, cheesecake), the PastryWiz storage chart
// (cookies, brownies, muffins, cakes) and Sally's Baking Addiction's make-ahead
// guide (cookie dough and muffins in the freezer).

import { isBaking, isDessert, isNoBake } from './recipeTypes';
import { daysUntil } from './shelfLife';
import type { Category, Location, Recipe } from './types';

export type KeepKind =
  | 'cookies'
  | 'crispCookies'
  | 'macarons'
  | 'meringues'
  | 'brownies'
  | 'chilledBars'
  | 'muffins'
  | 'scones'
  | 'quickBread'
  | 'bread'
  | 'sweetRolls'
  | 'pastry'
  | 'cake'
  | 'creamCake'
  | 'cheesecake'
  | 'fruitPie'
  | 'custardPie'
  | 'creamPie'
  | 'pudding'
  | 'breadPudding'
  | 'candy'
  | 'truffles'
  | 'frozen'
  | 'sauce'
  | 'cookieDough'
  | 'other';

export interface Keeping {
  kind: KeepKind;
  /** Where they keep: the counter (pantry), the fridge or the freezer. */
  where: Location;
  /** Days they keep there at their best. */
  days: number;
  /** Days they keep frozen; 0 = they don't freeze well. */
  freezerDays: number;
}

type Rule = Keeping & { re: RegExp };
const R = (kind: KeepKind, where: Location, days: number, freezerDays: number, re: RegExp): Rule => ({ kind, where, days, freezerDays, re });

/**
 * The rules, matched against the title. The match that ends last wins, and the longer one
 * on a tie, so "Brownie cheesecake" is cheesecake, "Bread pudding" isn't plain pudding and
 * "Whoopie pies" aren't a fruit pie.
 */
const RULES: Rule[] = [
  R('cookieDough', 'fridge', 3, 90, /\bcookie dough\b/),
  // Longer phrases first: the first alternative that matches at a spot wins.
  R('frozen', 'freezer', 60, 60, /\b((frozen yogurt|yogurt|froyo) bark|ice cream (cakes?|pies?|sandwich(es)?|bars?)|ice cream|gelato|sorbet|nice cream|frozen yogurt|froyo|popsicles?|ice pops?|semifreddo|granita|sundaes?)\b/),
  R('pudding', 'fridge', 3, 0, /\b(puddings?|custards?|flan|panna cotta|mousse|cr[eè]me br[uû]l[eé]e|pots? de cr[eè]me|parfaits?|posset|[eé]clairs?|cream puffs?|profiteroles|cannoli|zabaglione|fool)\b/),
  // Chia pudding keeps longer than a cooked one: 5 days, covered.
  R('pudding', 'fridge', 5, 0, /\bchia (seed )?puddings?\b/),
  R('breadPudding', 'fridge', 4, 60, /\bbread puddings?\b/),
  R('creamCake', 'fridge', 3, 0, /\b(tres leches( cake)?|icebox cakes?|ice box cakes?|shortcakes?|pavlovas?|eton mess|tiramis[uù]|trifles?|poke cakes?|boston cream( pie)?|mousse cakes?|cr[eê]pe cakes?)\b/),
  R('cheesecake', 'fridge', 5, 60, /\bcheesecakes?\b/),
  R('creamPie', 'fridge', 3, 0, /\b((\w+ )?cream pies?|silk pies?|meringue pies?|icebox pies?|chiffon pies?|mud pies?|banoffee( pie)?|(cream|custard|fruit|lemon|lime) tarts?|key lime pies?)\b/),
  R('custardPie', 'fridge', 4, 60, /\b(pumpkin|sweet potato|pecan|chess|custard|buttermilk|sugar|derby|shoofly|bean) pies?\b/),
  // "Crisp" alone is as often a chip ("tortilla crisps"), so a fruit crisp names its fruit.
  R('fruitPie', 'fridge', 4, 90, /\b((apple|pear|peach|berry|berries|blueberry|blackberry|raspberry|cherry|rhubarb|plum|strawberry|mango|fruit|nectarine|cranberry)( \w+)? crisps?|pies?|tarts?|tartlets?|galettes?|crumbles?|cobblers?|buckles?|bettys?|pandowdy|turnovers?|hand pies?|strudel)\b/),
  R('pastry', 'pantry', 2, 60, /\b(donuts?|doughnuts?|churros?|croissants?|danish(es)?|pastr(y|ies)|beignets?|palmiers?|kouign[- ]amann|sopapillas?|fritters?|zeppole|funnel cakes?|bear claws?)\b/),
  R('pastry', 'pantry', 7, 90, /\bbaklava\b/),
  R('sweetRolls', 'pantry', 2, 60, /\b((cinnamon|sweet|sticky|orange|honey|pecan|caramel) (rolls?|buns?)|hot cross buns?|monkey bread|babka|kolaches?|conchas?|pan dulce)\b/),
  R('bread', 'pantry', 3, 90, /\b(bread|rolls?|buns?|focaccia|brioche|challah|bagels?|soft pretzels?|pretzel (rolls?|bites?)|loaves|naan|pita|flatbreads?|garlic knots?|breadsticks?|english muffins?|sourdough)\b/),
  R('scones', 'pantry', 2, 90, /\b(scones?|biscuits?|popovers?)\b/),
  R('quickBread', 'pantry', 4, 90, /\b((banana|zucchini|pumpkin|lemon|date|cranberry|apple|applesauce|chocolate|gingerbread|cinnamon|raisin|orange|carrot|blueberry|strawberry|cherry|pear|mango|pineapple|poppy seed|coconut|walnut|nut|tea|soda|quick|beer|corn|sweet potato|honey) (bread|loaf)|\w+ loaf|cornbread|loaf cakes?|pound cakes?|coffee cakes?|loaf)\b/),
  R('muffins', 'pantry', 3, 90, /\b(muffins?|muffin tops?)\b/),
  R('cake', 'pantry', 3, 90, /\b(cakes?|cupcakes?|bundt|tortes?|roulades?|g[aâ]teaux?|sponge|lamingtons?|madeleines?|financiers?|petit fours?|whoopie pies?)\b/),
  R('brownies', 'pantry', 4, 90, /\b(brownies?|blondies?|bars|squares|traybake|flapjacks?|(rice )?krispie treats?|krispies?)\b/),
  R('chilledBars', 'fridge', 4, 60, /\b(lemon|lime|key lime|custard|curd|pumpkin|cheesecake|cream cheese|nanaimo)( pie)? bars?\b/),
  R('cookies', 'pantry', 5, 90, /\b(cookies?|snickerdoodles?|crinkles?|thumbprints?|rugelach|macaroons?|gingersnaps?|gingerbread (men|people)|alfajores|polvorones|kisses|haystacks)\b/),
  R('crispCookies', 'pantry', 14, 90, /\b(biscotti|shortbread|tuiles?|pizzelles?|amaretti|sabl[eé]s|springerle|pfeffern[uü]sse|speculoos|graham crackers?)\b/),
  R('macarons', 'fridge', 5, 30, /\bmacarons?\b/),
  R('meringues', 'pantry', 7, 0, /\bmeringues?\b/),
  R('candy', 'pantry', 7, 90, /\b(fudge|toffee|brittle|caramels?|bark|pralines?|marshmallows?|candy|candies|divinity|turtles|clusters|peanut butter cups?|buckeyes|muddy buddies|puppy chow|snack mix|popcorn|kettle corn|(tortilla|pita|cinnamon sugar|cinnamon) (crisps|chips))\b/),
  R('sauce', 'fridge', 7, 60, /\b(sauces?|curds?|compotes?|ganache|dulce de leche|butter(scotch)? sauce|syrups?)\b/),
  R('truffles', 'fridge', 7, 60, /\b(truffles?|energy (bites?|balls?)|protein (bites?|balls?)|cake pops?|cookie dough (bites?|balls?|truffles?)|bliss balls?|rum balls?|bourbon balls?|date balls?)\b/),
];

/** Anywhere in the title, these need the fridge: "Cheesecake brownies", "Cream cheese pound cake". */
const CHILL_TITLE = /\b(cheesecake|cream cheese|custard|curd|whipped|mascarpone|cool whip|tres leches|mousse|cream[- ]filled|ricotta)\b/;
/** And so do bakes frosted or filled with these. */
const CHILL_INGREDIENT = /\b(cream cheese|neufch[aâ]tel|mascarpone|ricotta|whipped topping|cool whip|whipped cream|pastry cream|lemon curd|custard)\b/;
const WHIPPED = /\b(whipped topping|cool whip|whipped cream)\b/;

/** Kept frozen, whatever the shape. */
const FROZEN = /\b(frozen|ice cream|popsicles?|ice pops?|nice cream|semifreddo|sorbet|gelato)\b/;
/** Savory bakes that keep like bread: rolls, biscuits, cornbread, cheese scones. */
const SAVORY_BAKES: KeepKind[] = ['bread', 'scones', 'quickBread', 'muffins', 'pastry'];
const MEATY = /\b(sausages?|bacon|ham|turkey|chicken|beef|pork|chorizo|prosciutto|pepperoni|salami|shrimp|crab|tuna|salmon|meat)\b/;
const EGGY_TITLE = /\b(eggs?|frittatas?|quiches?|relleno|cups|pizzas?|stromboli|calzones?)\b/;

/** The part of the title that says what it is: "Lemon loaf with lemon glaze" → "lemon loaf". */
const head = (title: string) =>
  title
    .toLowerCase()
    .replace(/[‐‑–]/g, '-')
    .replace(/\(.*?\)/g, ' ')
    .split(/\s+(?:with|from|for)\s+|:/)[0]
    .trim();

function ruleFor(title: string): Rule | undefined {
  const t = head(title);
  let best: { rule: Rule; end: number; len: number } | undefined;
  for (const rule of RULES) {
    for (const m of t.matchAll(new RegExp(rule.re.source, 'g'))) {
      const end = (m.index ?? 0) + m[0].length;
      if (!best || end > best.end || (end === best.end && m[0].length > best.len)) best = { rule, end, len: m[0].length };
    }
  }
  return best?.rule;
}

function keep(rule: Rule): Keeping {
  const { kind, where, days, freezerDays } = rule;
  return { kind, where, days, freezerDays };
}

/** On the counter, but frosted or filled with something that needs the fridge. */
function chilled(k: Keeping, whipped: boolean): Keeping {
  if (k.where !== 'pantry') return k;
  // Whipped cream weeps after 3 days and doesn't freeze; cream-filled pastry goes soft by then too.
  const days = whipped || k.kind === 'pastry' ? 3 : 5;
  return { ...k, where: 'fridge', days, freezerDays: whipped ? 0 : k.freezerDays };
}

/**
 * How a bake or dessert keeps. Undefined for anything else: a leftover dinner keeps on
 * the usual leftovers clock (4 days in the fridge).
 */
export function bakeKeeping(r: Recipe): Keeping | undefined {
  const sweet = isDessert(r);
  if (!sweet && !isBaking(r)) return undefined;
  const title = head(r.title);
  let rule = ruleFor(r.title);
  // "Frozen yogurt berry bark", "Frozen banana pops": kept frozen, whatever the shape.
  if (FROZEN.test(title) && (!rule || ['candy', 'truffles', 'pudding'].includes(rule.kind))) rule = RULES.find((x) => x.kind === 'frozen');
  // Optional toppings ("whipped cream, to serve") go on at the table, not on the leftovers.
  const ings = r.ingredients.filter((i) => !i.optional).map((i) => i.name.toLowerCase()).join(' | ');
  if (!sweet) {
    // A savory bake keeps like one only when it's a bread: sausage muffins, egg cups and
    // pot pies keep on the usual leftovers clock, in the fridge.
    if (!rule || !SAVORY_BAKES.includes(rule.kind)) return undefined;
    if (MEATY.test(ings) || EGGY_TITLE.test(title)) return undefined;
  }
  // A dessert with no bake word ("Chocolate-dipped strawberries", "Baked apples"): the fridge, and don't freeze it.
  const k: Keeping = rule ? keep(rule) : { kind: 'other', where: 'fridge', days: 3, freezerDays: 0 };
  if (CHILL_TITLE.test(title) || CHILL_INGREDIENT.test(ings)) return chilled(k, WHIPPED.test(ings) || /\bwhipped\b/.test(title));
  return k;
}

/**
 * How a food in My Food keeps, if it's a bake the app saved: leftovers of a bake
 * ("leftover banana bread") or cookie dough. Store-bought foods keep their own clock.
 */
export function itemKeeping(item: { name: string; category?: Category }): Keeping | undefined {
  const name = item.name.toLowerCase();
  if (item.category !== 'leftovers' && !/\bcookie dough\b/.test(name)) return undefined;
  // Read the name as a recipe title, so "leftover chicken pot pie" and "leftover
  // Yorkshire pudding" stay dinner leftovers, as they do in the recipe tests.
  const title = name.replace(/^leftovers?\s+/, '');
  return bakeKeeping({ id: '', title, kind: 'recipe', minutes: 0, tags: [], ingredients: [], steps: [] });
}

/** Days a food keeps in the freezer, when it's a bake the app knows: 0 = don't freeze it. */
export function freezerDaysFor(item: { name: string; category?: Category }): number | undefined {
  return itemKeeping(item)?.freezerDays;
}

/**
 * Offer "Freeze it" for a bake about to go: cookies and muffins on the counter too, not
 * just foods in the fridge. Not for bakes that don't freeze (cream pies, custards).
 * Undefined: not a bake, so the usual rule decides.
 */
export function suggestFreezingBake(
  item: { name: string; category?: Category; location: Location; expiresAt: string },
  warnDays: number,
  today: Date = new Date(),
): boolean | undefined {
  const k = itemKeeping(item);
  if (!k) return undefined;
  if (item.location === 'freezer' || k.freezerDays <= 0) return false;
  const d = daysUntil(item.expiresAt, today);
  return d >= 0 && d <= warnDays;
}

/** Drop cookies whose dough freezes well in scoops. Not bars, macarons, meringues or no-bakes. */
export function freezesAsDough(r: Recipe): boolean {
  const k = bakeKeeping(r);
  if (!k || k.kind !== 'cookies' || isNoBake(r)) return false;
  return !/\b(no[- ]bake|macarons?|macaroons?|meringues?|lace|pizzelles?|madeleines?|sandwich|whoopie|kisses|haystacks|alfajores|thumbprints?)\b/.test(head(r.title));
}

/** The name for frozen dough in My Food: "Chocolate chip cookies" → "chocolate chip cookie dough". */
export function doughName(r: Recipe): string {
  const t = head(r.title)
    .replace(/\b(the best|best|easy|classic|homemade|copycat|chewy|soft|soft and chewy|bakery[- ]style)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = t.replace(/\s*\bcookies?$/, '').replace(/(snickerdoodle|crinkle|gingersnap)s$/, '$1');
  return `${base} cookie dough`.replace(/\s+/g, ' ').trim();
}

/**
 * Where leftovers go and for how long: where the bake keeps, or the freezer when asked
 * and it freezes. Something already kept frozen (ice cream) stays on its freezer clock.
 */
export function stored(k: Keeping, freeze = false): { where: Location; days: number } {
  if (k.where === 'freezer') return { where: 'freezer', days: k.days };
  if (freeze && k.freezerDays > 0) return { where: 'freezer', days: k.freezerDays };
  return { where: k.where, days: k.days };
}

/** Days as the copy says them: "5 days", or "3 months" from 30 days up. */
export function keepTime(days: number): { unit: 'days' | 'months'; count: number } {
  return days >= 30 ? { unit: 'months', count: Math.round(days / 30) } : { unit: 'days', count: days };
}

/** Frozen cookie dough keeps 3 months. */
export const DOUGH_FREEZER_DAYS = RULES.find((x) => x.kind === 'cookieDough')!.freezerDays;
