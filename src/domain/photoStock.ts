// Food photos and what's already on My food. Each place (fridge, freezer, pantry) is its
// own choice: Combine adds the photo's food to it, and asks for each food already there
// whether the photo's is more of it or replaces it; Replace takes everything off that
// place and fills it from the photo. The other places are never touched.
// Pure, so it's tested; repo.savePhotoFood does the saving and undoPhotoFood the undo.

import { rowsToNewFoods, type NewFood, type ReviewRow } from './foodReview';
import { foodEntries, itemMatches, type FoodEntry } from './inventory';
import { matchName, normalizeName } from './normalize';
import type { InventoryItem, Location, QtyLevel } from './types';

/** How a photo's food goes with the same food already on the list. */
export type Same = 'add' | 'replace';

export interface PhotoRow extends ReviewRow {
  /** The answer for the food it was asked about: renaming or moving the row asks again. */
  same?: { entry: string; how: Same };
}

/** What one photo save does to My food. */
export interface PhotoPlan {
  add: NewFood[];
  update: { id: number; count: number; qtyLevel: QtyLevel; size?: string }[];
  remove: number[];
  /** Foods (not purchases) that come off the list. */
  removedFoods: number;
}

/**
 * The food on the list, in the same place, that this name means: the same name, else the
 * same food spelled another way ("whole milk" is milk), else a kind of it when only one
 * food fits ("cheese" for the one cheddar; with cheddar and brie it's neither).
 */
export function entryFor(entries: FoodEntry[], name: string, location: Location): FoodEntry | undefined {
  const n = normalizeName(name);
  if (!n) return undefined;
  const here = entries.filter((e) => e.items[0].location === location);
  const exact = here.find((e) => normalizeName(e.name) === n);
  if (exact) return exact;
  const m = matchName(n);
  const sameFood = here.filter((e) => matchName(e.name) === m);
  if (sameFood.length) return sameFood[0];
  const kinds = here.filter((e) => itemMatches(e.items[0], n) || itemMatches({ name: n, location }, e.name));
  return kinds.length === 1 ? kinds[0] : undefined;
}

/** The food to ask about for this row, or undefined when there's nothing to ask. */
export function askAbout(row: PhotoRow, entries: FoodEntry[], replaced: ReadonlySet<Location>): FoodEntry | undefined {
  return row.keep && !replaced.has(row.location) ? entryFor(entries, row.name, row.location) : undefined;
}

export const answerFor = (row: PhotoRow, entry: FoodEntry): Same | undefined => (row.same?.entry === entry.key ? row.same.how : undefined);

/**
 * Two photos of one place (a shelf, then the door) can show the same carton: one row per
 * food, with the larger count. Rows you've already changed stay as you left them.
 */
export function mergeRows(rows: PhotoRow[], more: PhotoRow[]): PhotoRow[] {
  const out = [...rows];
  for (const r of more) {
    const at = out.findIndex((x) => normalizeName(x.name) === normalizeName(r.name));
    if (at < 0) out.push(r);
    else out[at] = { ...out[at], count: Math.max(out[at].count, r.count), amount: out[at].amount || r.amount };
  }
  return out;
}

/**
 * The same food as before, in the amount the photo shows. It keeps its bought and expiry
 * dates: a photo can't tell a new carton from last week's, and a fresh date would make old
 * food look safe. The purchases that keep longest stay (the oldest is eaten first).
 */
function toPhotoAmount(entry: FoodEntry, food: NewFood, saysAmount: boolean): Pick<PhotoPlan, 'update' | 'remove'> {
  const newest = [...entry.items].sort((a, b) => b.expiresAt.localeCompare(a.expiresAt));
  const kept: { item: InventoryItem; count: number }[] = [];
  const remove: number[] = [];
  let left = food.count;
  for (const item of newest) {
    if (left <= 0) {
      remove.push(item.id);
      continue;
    }
    const count = Math.min(item.count, left);
    kept.push({ item, count });
    left -= count;
  }
  kept[0].count += left;
  const opened = kept[kept.length - 1];
  return {
    remove,
    update: kept.map((k) => ({
      id: k.item.id,
      count: k.count,
      // No amount in the photo says nothing about how full it is: leave that as it was.
      qtyLevel: !saysAmount ? k.item.qtyLevel : k === opened ? food.qtyLevel : 'full',
      ...(k === opened && food.size ? { size: food.size } : {}),
    })),
  };
}

/** Work out what saving these rows does. `replaced`: the places set to Replace. */
export function planPhoto(rows: PhotoRow[], items: InventoryItem[], replaced: ReadonlySet<Location>): PhotoPlan {
  const entries = foodEntries(items);
  const plan: PhotoPlan = { add: [], update: [], remove: [], removedFoods: 0 };
  const used = new Set<string>();
  // Exact names claim their food first, so "milk" can't take the oat milk's place from "oat milk".
  const foods = rows
    .map((row) => ({ row, food: rowsToNewFoods([row])[0] as NewFood | undefined }))
    .filter((x): x is { row: PhotoRow; food: NewFood } => !!x.food)
    .map((x) => {
      const entry = entryFor(entries, x.food.name, x.food.location);
      return { ...x, entry, exact: !!entry && normalizeName(entry.name) === x.food.name };
    });
  for (const { row, food, entry } of [...foods.filter((f) => f.exact), ...foods.filter((f) => !f.exact)]) {
    const replaces = entry && (replaced.has(food.location) || answerFor(row, entry) === 'replace');
    if (!entry || !replaces || used.has(entry.key)) {
      plan.add.push(food);
      continue;
    }
    used.add(entry.key);
    const { update, remove } = toPhotoAmount(entry, food, !!row.amount.trim());
    plan.update.push(...update);
    plan.remove.push(...remove);
  }
  for (const e of entries) {
    if (!replaced.has(e.items[0].location) || used.has(e.key)) continue;
    plan.remove.push(...e.items.map((i) => i.id));
    plan.removedFoods += 1;
  }
  return plan;
}

/** How long a photo save can be undone. */
export const PHOTO_UNDO_DAYS = 7;

/** The last photo save, for the Undo on My food. */
export interface PhotoUndo {
  at: string;
  /** Places that were replaced; empty when the photo was only combined. */
  replaced: Location[];
  /** Foods from the photo. */
  foods: number;
  /** Foods that came off the list. */
  removed: number;
}
