// Partial-quantity math. An item is "count" units where the last opened unit
// may be full, half, or a little. Cooking subtracts from that.

import type { InventoryItem, Location, QtyLevel, Recipe, UseAmount } from './types';
import { classify, GROUPS, type GroupId } from './taxonomy';
import { t } from '../i18n';
import { ingredientMatches, matchName, wholeFood } from './normalize';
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
 * an onion, "buffalo sauce with avocado oil" is not an avocado.
 */
export function itemMatches(item: Pick<InventoryItem, 'name' | 'group'>, ingredientName: string): boolean {
  if (!ingredientMatches(item.name, ingredientName)) return false;
  // The same food by name is the same food, whatever its group: "tortilla chips" in the
  // pantry are filed as chips, a recipe's singular "tortilla chip" as tortillas.
  if (matchName(item.name) === matchName(ingredientName)) return true;
  const gi = (item.group && item.group in GROUPS ? item.group : classify(item.name)) as GroupId;
  const gr = classify(ingredientName);
  if (gi === 'other' || gr === 'other' || gi === gr || GROUPS[gi].section === GROUPS[gr].section) return true;
  // A part is checked as the food it comes from: lemons count for "lemon juice", though
  // bottled lemon juice is filed with condiments.
  const whole = wholeFood(ingredientName);
  return whole !== '' && itemMatches(item, whole);
}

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
