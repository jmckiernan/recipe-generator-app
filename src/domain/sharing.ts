// What you share with your household. Each person chooses for themselves:
// a category that's on is sent to the household and you see everyone else's;
// a category that's off stays on this device and you don't get the household's.

import type { Table } from '../sync/engine';
import { joinList, t, type TKey } from '../i18n';

export type ShareKey = 'food' | 'shopping' | 'recipes' | 'history' | 'bookmarks';

export type ShareSettings = Record<ShareKey, boolean>;

/** label and hint are read in the current language each time (getters). */
export interface ShareOption {
  key: ShareKey;
  table: Table;
  /** Tables shared along with it: what you paid for your food, and your meals out, go with My food. */
  also: Table[];
  readonly label: string;
  readonly hint: string;
  /** The label as it reads inside a sentence ("Sharing my food"). */
  readonly inline: string;
}

const option = (key: ShareKey, table: Table, also: Table[] = []): ShareOption => ({
  key,
  table,
  also,
  get label() {
    return t(`account.share.options.${key}.label` as TKey);
  },
  get hint() {
    return t(`account.share.options.${key}.hint` as TKey);
  },
  get inline() {
    return t(`account.share.options.${key}.inline` as TKey);
  },
});

export const SHARE_OPTIONS: ShareOption[] = [
  option('food', 'items', ['prices', 'meals_out']),
  option('shopping', 'shopping'),
  option('recipes', 'recipes'),
  option('history', 'waste_log'),
  option('bookmarks', 'bookmarks'),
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
  return SHARE_OPTIONS.filter((o) => s[o.key]).flatMap((o) => [o.table, ...o.also]);
}

/**
 * Everything that syncs: what you share, plus the people without an account
 * (kids) the household cooks for. Their allergies keep everyone's suggestions
 * safe, so they always sync.
 */
export function syncTables(saved: Partial<ShareSettings> | undefined): Table[] {
  return [...sharedTables(saved), 'household_people'];
}

/** The sync tables a share choice covers. */
export function tablesFor(key: ShareKey): Table[] {
  const o = SHARE_OPTIONS.find((x) => x.key === key)!;
  return [o.table, ...o.also];
}

/** "Sharing my food, shopping list and saved recipes". */
export function sharingSummary(saved: Partial<ShareSettings> | undefined): string {
  const s = shareSettings(saved);
  const on = SHARE_OPTIONS.filter((o) => s[o.key]).map((o) => o.inline);
  if (on.length === 0) return t('account.share.summaryNothing');
  if (on.length === SHARE_OPTIONS.length) return t('account.share.summaryEverything');
  return t('account.share.summary', { list: joinList(on) });

}
