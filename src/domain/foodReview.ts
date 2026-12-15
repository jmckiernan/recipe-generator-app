// The review step shared by "Photo of food" and voice add: a list of foods the
// person can untick, rename, change the amount of and move between fridge,
// freezer and pantry before anything is added. Pure, so it's tested.

import { z } from 'zod';
import type { Location, QtyLevel } from './types';
import { normalizeName } from './normalize';
import { classify, usualPlace } from './taxonomy';
import { categorize, defaultLocation } from './shelfLife';
import type { ParsedEntry } from './quickAdd';
import { t } from '../i18n';

export interface ReviewRow {
  key: string;
  name: string;
  /** Free text: "half full", "about 1 lb", or empty. */
  amount: string;
  count: number;
  location: Location;
  keep: boolean;
  /** Said with the food and kept with it ("thawed"); not shown while reviewing. */
  notes?: string;
}

/** The food-photo reply, checked again in the app: a reply that doesn't fit is an error, never half-read. */
const PhotoReplySchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      count: z.number(),
      amount: z.string(),
      location: z.enum(['fridge', 'freezer', 'pantry', 'unknown']),
    }),
  ),
});

export interface PhotoFoodItem {
  name: string;
  count: number;
  amount: string;
  location?: Location;
}

const clampCount = (n: number) => Math.min(99, Math.max(1, Math.round(n) || 1));

/** Clean the server's reply: plain names, sensible counts, one row per food. Throws on a malformed reply. */
export function cleanPhotoItems(reply: unknown): PhotoFoodItem[] {
  const parsed = PhotoReplySchema.safeParse(reply);
  if (!parsed.success) throw new Error(t('food.review.badReply'));
  const byName = new Map<string, PhotoFoodItem>();
  for (const raw of parsed.data.items) {
    const name = normalizeName(raw.name);
    if (!name) continue;
    const location = raw.location === 'unknown' ? undefined : raw.location;
    const amount = raw.amount.trim().slice(0, 40);
    const seen = byName.get(name);
    if (seen) {
      seen.count = clampCount(seen.count + raw.count);
      seen.location ??= location;
      if (!seen.amount) seen.amount = amount;
    } else {
      byName.set(name, { name, count: clampCount(raw.count), amount, location });
    }
  }
  return [...byName.values()];
}

/** Where a food usually lives, the same way quick add decides it. */
export function homeFor(name: string): Location {
  return usualPlace(name, classify(name), defaultLocation(categorize(name)));
}

export function photoRows(items: PhotoFoodItem[]): ReviewRow[] {
  return items.map((i, idx) => ({
    key: `p${idx}`,
    name: i.name,
    amount: i.amount,
    count: i.count,
    location: i.location ?? homeFor(i.name),
    keep: true,
  }));
}

const levelWords = (l: QtyLevel): string => (l === 'full' ? '' : t(`food.amount.${l}` as const));

/**
 * Quick-add entries (typed or spoken) as review rows. A spoken "in the freezer" wins over the
 * usual place, and a note said with a food ("ground beef, thawed") stays with it.
 */
export function entryRows(entries: (ParsedEntry & { location?: Location; notes?: string })[]): ReviewRow[] {
  return entries.map((e, idx) => ({
    key: `e${idx}`,
    name: e.name,
    amount: levelWords(e.qtyLevel),
    count: e.count,
    location: e.location ?? homeFor(e.name),
    keep: true,
    ...(e.notes ? { notes: e.notes } : {}),
  }));
}

/** "half full" → half, "nearly empty" → a little, anything else → full. Spanish too ("la mitad", "un poco"). */
export function qtyFromAmount(amount: string): QtyLevel {
  const a = amount.toLowerCase();
  if (/\bhalf\b|1\/2|\b(mitad|medio|media)\b/.test(a)) return 'half';
  if (/\b(little|bit|nearly empty|almost empty|almost gone|low|some left|quarter|poco|poquito|casi)\b|1\/4/.test(a)) return 'little';
  return 'full';
}

export interface NewFood {
  name: string;
  count: number;
  qtyLevel: QtyLevel;
  location: Location;
  /** A measured amount ("about 1 lb"), kept as the item's size. */
  size?: string;
  notes?: string;
}

/** The ticked rows, ready for the same add as quick add (which fills in category and estimated expiry). */
export function rowsToNewFoods(rows: ReviewRow[]): NewFood[] {
  const out: NewFood[] = [];
  for (const r of rows) {
    if (!r.keep) continue;
    const name = normalizeName(r.name);
    if (!name) continue;
    const amount = r.amount.trim();
    const qtyLevel = qtyFromAmount(amount);
    const size = qtyLevel === 'full' && /\d/.test(amount) ? amount : undefined;
    out.push({ name, count: clampCount(r.count), qtyLevel, location: r.location, size, ...(r.notes ? { notes: r.notes } : {}) });
  }
  return out;
}
