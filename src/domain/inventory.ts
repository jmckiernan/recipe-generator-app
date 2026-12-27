// Partial-quantity math. An item is "count" units where the last opened unit
// may be full, half, or a little. Cooking subtracts from that.

import type { InventoryItem, Location, QtyLevel, Recipe, UseAmount } from './types';
import { classify, GROUPS, type GroupId } from './taxonomy';
import { t } from '../i18n';
import { ingredientMatches, juiceForFruit, matchName, normalizeName, SAYS_DRIED, SAYS_FRESH, wholeFood } from './normalize';
import { daysUntil } from './shelfLife';

const LEVEL_VALUE: Record<QtyLevel, number> = { full: 1, half: 0.5, little: 0.25 };
const USE_VALUE: Record<UseAmount, number> = { all: 1, half: 0.5, some: 0.25 };

export function totalAmount(item: Pick<InventoryItem, 'count' | 'qtyLevel'>): number {
  return Math.max(0, item.count - 1) + LEVEL_VALUE[item.qtyLevel];
}

/** Days ahead that count as "use soon": My food's Expiring soon list and the Food report. */
export const SOON_DAYS = 3;

/** Near its date (within SOON_DAYS, or past it), or marked Use soon. */
export function isUseSoon(item: Pick<InventoryItem, 'useSoon' | 'expiresAt'>, today: Date = new Date()): boolean {
  return !!item.useSoon || daysUntil(item.expiresAt, today) <= SOON_DAYS;
}

/** Turn a numeric amount back into count + level. Returns null when used up. */
export function fromAmount(total: number): { count: number; qtyLevel: QtyLevel } | null {
  if (total <= 0.1) return null;
  const count = Math.ceil(total - 1e-9);
  const frac = total - (count - 1);
  const qtyLevel: QtyLevel = frac >= 0.75 ? 'full' : frac >= 0.375 ? 'half' : 'little';
  return { count, qtyLevel };
}

/** One food on My food, with everything you have of it: each purchase is its own item, with its own dates. */
export interface FoodEntry {
  key: string;
  /** What you called the purchase to use first. */
  name: string;
  /** The purchases, in the order given (My food's: soonest date first). Never empty. */
  items: InventoryItem[];
}

/**
 * Food bought more than once is one entry, not one per purchase. The same food in another
 * place is another entry: frozen blueberries aren't the ones in the fridge.
 */
export function foodEntries(items: InventoryItem[]): FoodEntry[] {
  const byKey = new Map<string, FoodEntry>();
  for (const i of items) {
    const key = `${i.location}|${normalizeName(i.name) || i.name}`;
    const entry = byKey.get(key);
    if (entry) entry.items.push(i);
    else byKey.set(key, { key, name: i.name, items: [i] });
  }
  return [...byKey.values()];
}

/** How much there is across purchases: "3", or "2 + ½" when one is half used. */
export function describeTotal(items: Pick<InventoryItem, 'count' | 'qtyLevel'>[]): string {
  const partial = items.filter((i) => i.qtyLevel !== 'full');
  if (partial.length <= 1) {
    return describeAmount({ count: items.reduce((n, i) => n + i.count, 0), qtyLevel: partial[0]?.qtyLevel ?? 'full' });
  }
  return describeAmount(fromAmount(items.reduce((n, i) => n + totalAmount(i), 0)) ?? { count: 1, qtyLevel: 'little' });
}

export type InventoryChange =
  | { id: number; kind: 'update'; count: number; qtyLevel: QtyLevel; name: string }
  | { id: number; kind: 'remove'; name: string };

/**
 * Pick which inventory item to use for a recipe ingredient: the one expiring soonest.
 * Expired items are skipped, so the app never quietly cooks with spoiled food.
 */
/**
 * Does this item count as the recipe's ingredient? The names must match, and
 * it has to be the same kind of food: "pickled onion" and "onion salt" are not
 * an onion, "buffalo sauce with avocado oil" is not an avocado, and canned
 * tomatoes are not the fresh tomatoes a recipe's plain "tomatoes" means.
 */
export function itemMatches(item: Pick<InventoryItem, 'name' | 'group'> & { location?: Location }, ingredientName: string): boolean {
  const gi = (item.group && item.group in GROUPS ? item.group : classify(item.name)) as GroupId;
  const have = item.name.toLowerCase();
  const want = ingredientName.toLowerCase();
  // Herbs in the spice rack (or the pantry) are dried; herbs in the fridge are fresh. So
  // is fruit that's usually dried, in the pantry: "cranberries" there are dried ones.
  const shelf = item.location === 'pantry' ? matchName(item.name) : '';
  const jar = GROUPS[gi].section === 'spices' || (gi === 'herbs' && item.location === 'pantry') || DRIED_ON_SHELF.has(shelf);
  if (SAYS_FRESH.test(want) && jar && !SAYS_FRESH.test(have)) return false;
  if (/\b(?:dried|dry)\b/.test(want) && gi === 'herbs' && item.location !== 'pantry' && !SAYS_DRIED.test(have)) return false;
  if (!ingredientMatches(item.name, ingredientName)) {
    // A jar in the spice rack is the dried, ground spice: "ground turmeric" is the turmeric
    // there. Ginger in the pantry is the jar too, or a root on the counter: either will do.
    const plain = want.replace(/\b(?:ground|dried|dry)\b/g, ' ').replace(/\s+/g, ' ').trim();
    return (jar || ROOT_SPICES.has(shelf)) && plain !== want.trim() && plain !== '' && itemMatches(item, plain);
  }
  // The same food by name is the same food, whatever its group: "tortilla chips" in the
  // pantry are filed as chips, a recipe's singular "tortilla chip" as tortillas.
  if (matchName(item.name) === matchName(ingredientName)) return true;
  // Bottled lemon juice is filed with condiments, but it does for a recipe's lemon.
  if (juiceForFruit(item.name, ingredientName)) return true;
  const gr = classify(ingredientName);
  if (gi === 'other' || gr === 'other' || gi === gr || GROUPS[gi].section === GROUPS[gr].section) return true;
  // Canned tomatoes for crushed or diced ones (a plain "tomato" is fresh), and frozen corn
  // or peas for canned.
  if (gi === 'canned' && GROUPS[gr].section === 'vegetables' && CANNED_CUES.test(want)) return true;
  if (gr === 'canned' && item.location === 'freezer' && GROUPS[gi].section === 'vegetables') return true;
  // A part is checked as the food it comes from: lemons count for "lemon juice", though
  // bottled lemon juice is filed with condiments.
  const whole = wholeFood(ingredientName);
  return whole !== '' && itemMatches(item, whole);
}

/** Fruit that, kept in the pantry, is the dried kind. */
const DRIED_ON_SHELF = new Set(['cranberry', 'apricot', 'fig', 'cherry', 'blueberry', 'currant', 'goji berry', 'mango', 'prune', 'date']);
/** Roots that, kept in the pantry, may be the ground spice. */
const ROOT_SPICES = new Set(['ginger', 'turmeric']);
/** How a recipe names vegetables that usually come in a can: "crushed tomatoes", "whole peeled tomatoes". */
const CANNED_CUES = /\b(?:crushed|diced|stewed|peeled|pureed?|cream[- ]style)\b/;

export function findItemFor(
  inventory: InventoryItem[],
  ingredientName: string,
  today: Date = new Date(),
): InventoryItem | undefined {
  const day = today.getFullYear() * 10_000 + today.getMonth() * 100 + today.getDate();
  let answers = lookups.get(inventory);
  if (!answers || answers.day !== day) {
    answers = { day, found: new Map() };
    lookups.set(inventory, answers);
  }
  let item = answers.found.get(ingredientName);
  if (item === undefined) {
    item = soonestMatch(inventory, ingredientName, today) ?? null;
    answers.found.set(ingredientName, item);
  }
  return item ?? undefined;
}

/**
 * Answers per list of food and day. Screens look up the same ingredient names in the
 * same food list thousands of times (every recipe in the bank, on several screens).
 * Food lists are never changed in place: any change makes a new list, so a list's
 * answers hold for as long as it exists, and go with it (weak keys).
 */
const lookups = new WeakMap<readonly InventoryItem[], { day: number; found: Map<string, InventoryItem | null> }>();

/** The usable match expiring soonest; the first one listed when several expire the same day. */
function soonestMatch(inventory: InventoryItem[], ingredientName: string, today: Date): InventoryItem | undefined {
  let best: InventoryItem | undefined;
  for (const i of inventory) {
    if (i.category === 'leftovers' || !itemMatches(i, ingredientName) || daysUntil(i.expiresAt, today) < 0) continue;
    if (!best || i.expiresAt.localeCompare(best.expiresAt) < 0) best = i;
  }
  return best;
}

/**
 * findItemFor for many names against the same food and day: the usable items are
 * sorted once, and each name's answer is kept. Same answers as findItemFor.
 */
export function itemFinder(
  inventory: InventoryItem[],
  today: Date = new Date(),
): (ingredientName: string) => InventoryItem | undefined {
  // Stable sort, so equal dates keep inventory order, as in findItemFor.
  const usable = inventory
    .filter((i) => i.category !== 'leftovers' && daysUntil(i.expiresAt, today) >= 0)
    .sort((a, b) => a.expiresAt.localeCompare(b.expiresAt));
  const found = new Map<string, InventoryItem | undefined>();
  return (name) => {
    if (found.has(name)) return found.get(name);
    const item = usable.find((i) => itemMatches(i, name));
    found.set(name, item);
    return item;
  };
}

/** Compute inventory changes for cooking a recipe (feature #11). */
export function changesForCooking(
  inventory: InventoryItem[],
  recipe: Recipe,
  staples: string[],
  today: Date = new Date(),
  /** Batches: a 3x batch uses three times as much. */
  times = 1,
): InventoryChange[] {
  const changes: InventoryChange[] = [];
  // Work on a copy so two ingredients matching the same item stack correctly.
  const remaining = new Map(inventory.map((i) => [i.id, totalAmount(i)]));
  for (const ing of recipe.ingredients) {
    if (staples.some((s) => ingredientMatches(s, ing.name))) continue;
    const item = findItemFor(inventory, ing.name, today);
    if (!item) continue;
    const left = (remaining.get(item.id) ?? 0) - USE_VALUE[ing.use] * times;
    remaining.set(item.id, left);
  }
  for (const item of inventory) {
    const before = totalAmount(item);
    const after = remaining.get(item.id)!;
    if (Math.abs(before - after) < 1e-9) continue;
    const next = fromAmount(after);
    changes.push(
      next
        ? { id: item.id, kind: 'update', name: item.name, ...next }
        : { id: item.id, kind: 'remove', name: item.name },
    );
  }
  return changes;
}

/** Manual "used half" / "used it" from the fridge screen. */
export function amountAfterUse(item: InventoryItem, use: UseAmount): InventoryChange {
  const next = fromAmount(totalAmount(item) - USE_VALUE[use]);
  return next
    ? { id: item.id, kind: 'update', name: item.name, ...next }
    : { id: item.id, kind: 'remove', name: item.name };
}

export function describeAmount(item: Pick<InventoryItem, 'count' | 'qtyLevel'>): string {
  const lvl = item.qtyLevel === 'full' ? '' : item.qtyLevel === 'half' ? '½' : t('food.amount.little');
  if (item.count <= 1) return lvl || '1';
  return lvl ? `${item.count - 1} + ${lvl}` : String(item.count);
}

/** "Fridge" / "Refri": a storage place, in the app language. */
export const placeLabel = (l: Location): string => t(`food.places.${l}` as const);
/** "fridge" / "refri", for inside a sentence or a chip. */
export const placeWord = (l: Location): string => t(`food.placesLower.${l}` as const);
