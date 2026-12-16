// Can this food go in the freezer, and how? For Trip mode (domain/trip), where
// food that won't last until you're back is frozen, cooked and then frozen, or given away.
//
// The category numbers in domain/shelfLife are too coarse for this: "produce" is
// both peppers (freeze fine) and cucumbers (go to mush). So common foods have their
// own rule here, checked by hand; anything else falls back to its category.
// No AI: freezing advice is food-safety advice, and it should be the same every time.

import type { Category, InventoryItem } from './types';
import { coreName } from './normalize';
import { shelfDays } from './shelfLife';
import { itemKeeping } from './bakeKeeping';
import { spanishDish } from './taxonomy';

/** A short how-to, shown next to the food (trip.tips.<id> in the strings). */
export type FreezeTip =
  | 'wrapFlat'
  | 'portion'
  | 'sliceBread'
  | 'trayFreeze'
  | 'peelBanana'
  | 'sliceFruit'
  | 'juiceZest'
  | 'blanch'
  | 'chopFirst'
  | 'forCooking'
  | 'herbsInOil'
  | 'sauteFirst'
  | 'cookFirst'
  | 'mashAvocado'
  | 'tomatoes'
  | 'milk'
  | 'shredCheese'
  | 'butter'
  | 'eggs'
  | 'leaveRoom'
  | 'tofu'
  | 'noFreeze';

export interface FreezeInfo {
  /** Freezes as it is (maybe after a little prep: slicing, blanching). */
  raw: boolean;
  /** Not raw, but fine cooked into a dish that's then frozen (mushrooms, potatoes, sour cream in a casserole). */
  cooked: boolean;
  tip?: FreezeTip;
}

const R = (raw: boolean, cooked: boolean, tip?: FreezeTip): FreezeInfo => ({ raw, cooked, tip });

/** Food → how it freezes. The match nearest the end of the name wins (ruleFor); on a tie, the one listed first. */
const RULES: [RegExp, FreezeInfo][] = [
  // Don't freeze at all: watery, crisp, or emulsions that split.
  [/\b(lettuce|romaine|arugula|spring mix|mixed green|salad|cucumber|radish|sprout|jicama|watercress|endive)s?\b/, R(false, false, 'noFreeze')],
  [/\b(dip|queso|guacamole|pico de gallo|tzatziki)s?\b/, R(false, false, 'noFreeze')],
  [/\b(mayo|mayonnaise|aioli|hard[- ]boiled egg|deviled egg|custard|meringue|jello|gelatin)s?\b/, R(false, false, 'noFreeze')],
  // Bread, cooked dishes and drinks first: "corn tortilla", "tomato sauce", "egg noodles" and "chicken broth" go by what they are.
  [/\b(bread|bun|roll|bagel|tortilla|pita|naan|english muffin|croissant|muffin|baguette)s?\b/, R(true, true, 'sliceBread')],
  [/\b(soup|stew|chili|broth|stock|sauce|curry|hummus|juice)s?\b/, R(true, true, 'leaveRoom')],
  [/\b(cooked rice|rice|pasta|noodle|lasagna|casserole|meatball)s?\b/, R(true, true, 'portion')],
  // Dairy that splits raw but is fine baked into a dish.
  [/\b(sour cream|cream cheese|cottage cheese|ricotta|creme fraiche|crème fraîche)\b/, R(false, true, 'cookFirst')],
  [/\b(yogh?urt)s?\b/, R(true, true, 'forCooking')],
  [/\b(milk|buttermilk)\b/, R(true, true, 'milk')],
  [/\b(heavy cream|whipping cream|half and half|cream)\b/, R(true, true, 'forCooking')],
  [/\b(butter)\b/, R(true, true, 'butter')],
  [/\b(cheddar|mozzarella|parmesan|swiss|gouda|provolone|monterey jack|jack|colby|pepper jack|gruyere|shredded cheese|cheese)\b/, R(true, true, 'shredCheese')],
  [/\b(egg)s?\b/, R(true, true, 'eggs')],
  // Vegetables.
  [/\b(mushroom)s?\b/, R(false, true, 'sauteFirst')],
  [/\b(potato|sweet potato|yam)e?s?\b/, R(false, true, 'cookFirst')],
  [/\b(eggplant|zucchini|summer squash|yellow squash)s?\b/, R(false, true, 'cookFirst')],
  [/\b(spinach|kale|chard|collard|bok choy)s?\b/, R(true, true, 'forCooking')],
  [/\b(broccoli|cauliflower|green bean|asparagus|brussels sprout|carrot|pea|snap pea|snow pea|corn|cabbage|okra|winter squash|butternut squash|beet)s?\b/, R(true, true, 'blanch')],
  [/\b(bell pepper|pepper|jalapeno|jalapeño|onion|scallion|green onion|leek|celery|shallot)s?\b/, R(true, true, 'chopFirst')],
  [/\b(tomato)e?s?\b/, R(true, true, 'tomatoes')],
  [/\b(garlic|ginger)\b/, R(true, true, 'chopFirst')],
  [/\b(basil|cilantro|parsley|mint|dill|thyme|rosemary|chive|oregano|sage|tarragon|herb)s?\b/, R(true, true, 'herbsInOil')],
  [/\b(pesto)\b/, R(true, true, 'herbsInOil')],
  [/\b(avocado)s?\b/, R(true, true, 'mashAvocado')],
  // Fruit.
  [/\b(banana)s?\b/, R(true, true, 'peelBanana')],
  [/\b(lemon|lime|orange|grapefruit|clementine|mandarin)s?\b/, R(true, true, 'juiceZest')],
  [/\b(berry|berries|strawberr(y|ies)|blueberr(y|ies)|raspberr(y|ies)|blackberr(y|ies)|cranberr(y|ies)|grape|cherr(y|ies)|pineapple|mango|melon|watermelon|cantaloupe|honeydew|kiwi)s?\b/, R(true, true, 'trayFreeze')],
  [/\b(apple|pear|peach|nectarine|plum|apricot)s?\b/, R(true, true, 'sliceFruit')],
  // Protein.
  [/\b(tofu|tempeh)\b/, R(true, true, 'tofu')],
  [/\b(ground beef|ground turkey|ground pork|ground chicken|ground meat)\b/, R(true, true, 'wrapFlat')],
  [/\b(bacon|sausage|hot dog|chorizo|ham|salami|pepperoni|prosciutto|turkey|roast beef|deli|bologna|lunch meat)s?\b/, R(true, true, 'portion')],
  [/\b(chicken|beef|steak|pork|lamb|veal|duck|salmon|tuna|shrimp|fish|cod|tilapia|scallop|crab|lobster)s?\b/, R(true, true, 'wrapFlat')],
];

/** By category, when no food rule matched. */
const BY_CATEGORY: Record<Category, FreezeInfo> = {
  meat: R(true, true, 'wrapFlat'),
  poultry: R(true, true, 'wrapFlat'),
  seafood: R(true, true, 'wrapFlat'),
  deli: R(true, true, 'portion'),
  dairy: R(false, true, 'cookFirst'),
  cheese: R(true, true, 'shredCheese'),
  eggs: R(true, true, 'eggs'),
  leafy: R(false, false, 'noFreeze'),
  produce: R(true, true, 'blanch'),
  hardy_produce: R(true, true, 'chopFirst'),
  fruit: R(true, true, 'trayFreeze'),
  herbs: R(true, true, 'herbsInOil'),
  bread: R(true, true, 'sliceBread'),
  grain: R(true, true, 'portion'),
  condiment: R(false, false),
  leftovers: R(true, true, 'portion'),
  other: R(false, false),
};

/** How a food freezes. Bakes the app knows (cheesecake, cream pie) go by domain/bakeKeeping. */
export function freezeInfo(item: Pick<InventoryItem, 'name' | 'category'>): FreezeInfo {
  const bake = itemKeeping(item);
  if (bake) return bake.freezerDays > 0 ? R(true, true, 'portion') : R(false, false, 'noFreeze');
  const lower = item.name.toLowerCase();
  // A leftover dish freezes as a dish ("leftover chicken soup"), unless it's a salad.
  if (item.category === 'leftovers') {
    if (/\b(salad|slaw|sandwich|fries|fried)\b/.test(lower)) return R(false, false, 'noFreeze');
    return R(true, true, 'portion');
  }
  const name = spanishDish(item.name) ?? coreName(item.name);
  return ruleFor(name) ?? ruleFor(lower) ?? BY_CATEGORY[item.category];
}

/**
 * The rule for the food a name is: the match nearest the end, since the last word says
 * what it is ("artichoke and jalapeño dip" is a dip, "guava yogurt" is yogurt). On a tie,
 * the first rule listed ("cream cheese" before "cheese").
 */
function ruleFor(name: string): FreezeInfo | undefined {
  let best: FreezeInfo | undefined;
  let bestEnd = -1;
  for (const [re, info] of RULES) {
    for (const m of name.matchAll(new RegExp(re.source, 'g'))) {
      const end = m.index + m[0].length;
      if (end > bestEnd) {
        bestEnd = end;
        best = info;
      }
    }
  }
  return best;
}

/** Days it keeps in the freezer once frozen. */
export function freezerDays(item: Pick<InventoryItem, 'name' | 'category'>): number {
  return itemKeeping(item)?.freezerDays || shelfDays(item.category, 'freezer');
}
