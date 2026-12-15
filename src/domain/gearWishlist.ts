// Gear wishlist: kitchen tools you've saved for later ("☆ Save for later" under a
// recipe's "Need a …?" links, or "Want this" in My kitchen gear). It shows as its own
// "Kitchen gear" section on the List tab, never mixed into the groceries.
//
// Kept in the profile on this device only, like "My kitchen gear": it isn't part of
// the shopping list a household shares, and nothing goes to a server.
// "Got it ✓" takes a tool off the wishlist and adds it to your gear, so the recipes
// that wanted it stop showing "needs: …".
// Kitchen basics (a skillet, a whisk) can be saved too, from the Kitchen basics page.
// "Got it ✓" only takes those off the list: they're never part of your gear.

import { COMMON_GEAR, equipmentById, isBasicGear } from './equipment';
import type { Profile } from './types';

export interface GearWish {
  /** Tool id from domain/equipment. */
  id: string;
  /** Recipes that wanted it, most recent last. Empty when added from the gear picker. */
  recipeIds: string[];
  /** When it was first saved (ISO). */
  addedAt: string;
}

/** Most recipes remembered per tool. */
const MAX_RECIPES = 5;

/** The saved wishlist, cleaned: known tools only, each once. */
export function cleanWishlist(raw: unknown): GearWish[] {
  if (!Array.isArray(raw)) return [];
  const out: GearWish[] = [];
  for (const w of raw) {
    if (!w || typeof w !== 'object') continue;
    const { id, recipeIds, addedAt } = w as Partial<GearWish>;
    if (typeof id !== 'string' || !equipmentById(id) || out.some((o) => o.id === id)) continue;
    out.push({
      id,
      recipeIds: Array.isArray(recipeIds) ? [...new Set(recipeIds.filter((r): r is string => typeof r === 'string'))].slice(-MAX_RECIPES) : [],
      addedAt: typeof addedAt === 'string' ? addedAt : new Date(0).toISOString(),
    });
  }
  return out;
}

export function isWished(list: GearWish[] | undefined, id: string): boolean {
  return !!list?.some((w) => w.id === id);
}

/** Save a tool (and the recipe that wanted it). Saving it again only adds the recipe. */
export function addWish(list: GearWish[] | undefined, id: string, recipeId?: string, now: Date = new Date()): GearWish[] {
  const current = cleanWishlist(list);
  const existing = current.find((w) => w.id === id);
  if (existing) {
    if (!recipeId || existing.recipeIds.includes(recipeId)) return current;
    return current.map((w) => (w.id === id ? { ...w, recipeIds: [...w.recipeIds, recipeId].slice(-MAX_RECIPES) } : w));
  }
  if (!equipmentById(id)) return current;
  return [...current, { id, recipeIds: recipeId ? [recipeId] : [], addedAt: now.toISOString() }];
}

export function removeWish(list: GearWish[] | undefined, id: string): GearWish[] {
  return cleanWishlist(list).filter((w) => w.id !== id);
}

/** Save it, or unsave it if it's already saved. */
export function toggleWish(list: GearWish[] | undefined, id: string, recipeId?: string, now: Date = new Date()): GearWish[] {
  return isWished(list, id) ? removeWish(list, id) : addWish(list, id, recipeId, now);
}

/**
 * "Got it ✓": off the wishlist and into your gear. Before you've set your gear, the
 * common tools you start with (sheet pan, baking dishes) are kept. A kitchen basic only
 * leaves the wishlist: your gear stays as it was.
 */
export function gotGear(profile: Pick<Profile, 'gear' | 'gearWishlist'>, id: string): Pick<Profile, 'gear' | 'gearWishlist'> {
  if (isBasicGear(id)) return { gear: profile.gear, gearWishlist: removeWish(profile.gearWishlist, id) };
  const owned = profile.gear ?? COMMON_GEAR;
  return {
    gear: owned.includes(id) ? owned : [...owned, id],
    gearWishlist: removeWish(profile.gearWishlist, id),
  };
}
