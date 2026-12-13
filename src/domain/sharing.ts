// What you share with your household. Each person chooses for themselves:
// a category that's on is sent to the household and you see everyone else's;
// a category that's off stays on this device and you don't get the household's.

import type { Table } from '../sync/engine';

export type ShareKey = 'food' | 'shopping' | 'recipes' | 'history' | 'bookmarks';

export type ShareSettings = Record<ShareKey, boolean>;

export const SHARE_OPTIONS: { key: ShareKey; table: Table; label: string; hint: string }[] = [
  { key: 'food', table: 'items', label: 'My food', hint: 'What’s in the fridge, freezer, and pantry' },
  { key: 'shopping', table: 'shopping', label: 'Shopping list', hint: 'One list everyone can add to and check off' },
  { key: 'recipes', table: 'recipes', label: 'Saved recipes', hint: 'Recipes imported from websites or saved from AI ideas' },
  { key: 'history', table: 'waste_log', label: 'Food history', hint: 'What got used or tossed, for the food report' },
  { key: 'bookmarks', table: 'bookmarks', label: 'Want to cook list', hint: 'Recipes you bookmarked. Likes stay personal' },
];

/** Food, the list, recipes, and history were always shared; bookmarks start personal. */
export const DEFAULT_SHARE: ShareSettings = {
  food: true,
  shopping: true,
  recipes: true,
  history: true,
  bookmarks: false,
};

/** Fill in anything missing (older saved settings) with the defaults. */
export function shareSettings(saved: Partial<ShareSettings> | undefined): ShareSettings {
  return { ...DEFAULT_SHARE, ...(saved ?? {}) };
}

/** The sync tables for what's shared. */
export function sharedTables(saved: Partial<ShareSettings> | undefined): Table[] {
  const s = shareSettings(saved);
  return SHARE_OPTIONS.filter((o) => s[o.key]).map((o) => o.table);
}

/**
 * Everything that syncs: what you share, plus the people without an account
 * (kids) the household cooks for. Their allergies keep everyone's suggestions
 * safe, so they always sync.
 */
export function syncTables(saved: Partial<ShareSettings> | undefined): Table[] {
  return [...sharedTables(saved), 'household_people'];
}

export function tableFor(key: ShareKey): Table {
  return SHARE_OPTIONS.find((o) => o.key === key)!.table;
}

/** "Sharing my food, shopping list and saved recipes". */
export function sharingSummary(saved: Partial<ShareSettings> | undefined): string {
  const s = shareSettings(saved);
  const on = SHARE_OPTIONS.filter((o) => s[o.key]).map((o) => o.label.toLowerCase());
  if (on.length === 0) return 'Sharing nothing';
  if (on.length === SHARE_OPTIONS.length) return 'Sharing everything';
  return `Sharing ${on.length === 1 ? on[0] : `${on.slice(0, -1).join(', ')} and ${on[on.length - 1]}`}`;
}
