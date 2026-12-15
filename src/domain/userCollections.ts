// Collections you make yourself ("Sunday dinners", "Grandma's recipes"), next to the
// built-in ones (domain/collections). You choose what's in them: any recipe from any
// collection, ones you write, and AI ideas you keep. Built-in collections are rules
// over the recipes and can't be changed; these are yours to rename, fill and delete.
//
// Allergies: you put these recipes here yourself, so one with an allergen for whoever
// you're cooking for isn't hidden (it would look lost). It goes last and says so, as
// Want to cook does.

import type { InventoryItem, Recipe } from './types';
import { expiringItems } from './matcher';
import { violatesAllergies } from './taste';
import { entryFor, type Collection, type CollectionEntry } from './collections';

export interface UserCollection {
  id: string;
  name: string;
  icon: string;
  note: string;
  createdAt: string;
  /** Newest added first. A recipe that no longer exists is skipped when shown. */
  recipeIds: string[];
}

/** Icons to choose from; the first is the default. */
export const COLLECTION_ICONS = ['⭐', '❤️', '🏠', '👵', '🎉', '🎄', '🍝', '🍲', '🥗', '🌮', '🍰', '🔥'] as const;
export const DEFAULT_COLLECTION_ICON = COLLECTION_ICONS[0];
export const MAX_COLLECTION_NAME = 60;
export const MAX_COLLECTION_NOTE = 200;

/** Trimmed and cut to length; an icon that isn't one of ours becomes the default. */
export function cleanCollectionFields(f: { name: string; icon?: string; note?: string }): { name: string; icon: string; note: string } {
  return {
    name: f.name.replace(/\s+/g, ' ').trim().slice(0, MAX_COLLECTION_NAME).trim(),
    icon: (COLLECTION_ICONS as readonly string[]).includes(f.icon ?? '') ? f.icon! : DEFAULT_COLLECTION_ICON,
    note: (f.note ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_COLLECTION_NOTE).trim(),
  };
}

export interface UserCollectionInput {
  /** A recipe by id (state's findRecipe: food only, versions included). */
  findRecipe: (id: string) => Recipe | undefined;
  inventory: InventoryItem[];
  staples: string[];
  /** Allergies of whoever you're cooking for (planningProfile.allergies). */
  allergies: string[];
  expiryWarnDays: number;
  today?: Date;
}

/**
 * Your collections in the shape the Collections screen shows, in the order you made
 * them. Recipes newest-added first, any with an allergen last; ones that no longer
 * exist are left out.
 */
export function buildUserCollections(user: UserCollection[], input: UserCollectionInput): Collection[] {
  const today = input.today ?? new Date();
  const expiring = expiringItems(input.inventory, input.expiryWarnDays, today);
  return user.map((c) => {
    const safe: CollectionEntry[] = [];
    const unsafe: CollectionEntry[] = [];
    const seen = new Set<string>();
    for (const id of c.recipeIds) {
      const recipe = input.findRecipe(id);
      if (!recipe || seen.has(recipe.id)) continue;
      seen.add(recipe.id);
      const entry = entryFor(recipe, input.inventory, input.staples, expiring, today);
      if (violatesAllergies(recipe, input.allergies)) unsafe.push({ ...entry, canMake: false, unsafe: true });
      else safe.push(entry);
    }
    const entries = [...safe, ...unsafe];
    return {
      id: c.id,
      title: c.name,
      blurb: c.note,
      icon: c.icon || DEFAULT_COLLECTION_ICON,
      entries,
      canMakeNow: entries.filter((e) => e.canMake).length,
      mine: true,
    };
  });
}

/** The ids of your collections a recipe is in. */
export function collectionsWith(user: UserCollection[], recipeId: string): Set<string> {
  return new Set(user.filter((c) => c.recipeIds.includes(recipeId)).map((c) => c.id));
}

/** The server takes at most this much extra request text. */
const MAX_REQUEST = 500;

/**
 * What to ask the AI for new recipes that fit a collection: its name and note, what
 * you added ("something for kids"), and as many of the dishes already in it as fit,
 * so it suggests others in the same spirit.
 */
export function collectionIdeasRequest(c: { name: string; note: string }, titles: string[], extra = ''): string {
  const head = [
    `Recipes for my own recipe collection called "${c.name}"${c.note ? ` (${c.note})` : ''}. Every recipe must fit it.`,
    extra.trim() ? `Also: ${extra.trim()}.` : '',
  ]
    .filter(Boolean)
    .join(' ')
    .slice(0, MAX_REQUEST);
  if (!titles.length) return head;
  const lead = ' It already has: ';
  const tail = '. Suggest different dishes in the same spirit.';
  const room = MAX_REQUEST - head.length - lead.length - tail.length;
  const kept: string[] = [];
  let used = 0;
  for (const title of titles) {
    const add = (kept.length ? 2 : 0) + title.length;
    if (used + add > room) break;
    kept.push(title);
    used += add;
  }
  return kept.length ? `${head}${lead}${kept.join('; ')}${tail}` : head;
}
