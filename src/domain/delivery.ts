// Send the shopping list to a delivery service (feature 12).
//
// Two layers:
// 1. Works with no keys: per-item search links on Instacart and Walmart, "Copy list",
//    and the share sheet. Built here, offline.
// 2. When INSTACART_API_KEY is set on the server, one shoppable Instacart list page
//    (server/delivery.ts). The app asks for it first and falls back to layer 1.
//
// Only unchecked items are sent, staples you always have are left out, and an
// amount at the start of a name ("2 lb ground beef", "6 eggs") is passed along.

import type { ShoppingItem } from './types';
import { coreName, own } from './normalize';
import { isStaple } from './matcher';
import { t } from '../i18n';

export interface DeliveryItem {
  /** The food, without the amount: what to search for. */
  name: string;
  /** How many, when the list says ("2 lb ground beef" → 2). */
  quantity?: number;
  /** "lb", "oz", "can"... when the list says. */
  unit?: string;
  /** How it reads on the list ("2 lb ground beef"). */
  label: string;
}

const NUMBER_WORDS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, dozen: 12,
};

/** Units a store understands. Plural and abbreviated forms map to one name. */
const UNITS: [RegExp, string][] = [
  [/^(lbs?|pounds?)$/, 'lb'],
  [/^(oz|ounces?)$/, 'oz'],
  [/^(gallons?|gal)$/, 'gallon'],
  [/^(quarts?|qt)$/, 'quart'],
  [/^(pints?|pt)$/, 'pint'],
  [/^(kg|kilograms?)$/, 'kg'],
  [/^(g|grams?)$/, 'g'],
  [/^(cans?)$/, 'can'],
  [/^(jars?)$/, 'jar'],
  [/^(bottles?)$/, 'bottle'],
  [/^(bags?)$/, 'bag'],
  [/^(boxe?s?)$/, 'box'],
  [/^(packs?|packages?|pkgs?)$/, 'package'],
  [/^(bunch(es)?)$/, 'bunch'],
  [/^(heads?)$/, 'head'],
  [/^(cartons?)$/, 'carton'],
  [/^(loaf|loaves)$/, 'loaf'],
  [/^(dozen)$/, 'dozen'],
];

function toNumber(q: string): number | undefined {
  const word = own(NUMBER_WORDS, q);
  if (word !== undefined) return word;
  if (q.includes('/')) {
    const [a, b] = q.split('/').map(Number);
    return b ? a / b : undefined;
  }
  const n = Number(q);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * Split an amount off the front of a list entry:
 *   "2 lb ground beef" → { quantity: 2, unit: 'lb', name: 'ground beef' }
 *   "6 eggs"           → { quantity: 6, name: 'eggs' }
 *   "a dozen eggs"     → { quantity: 12, name: 'eggs' }
 *   "milk"             → { name: 'milk' }
 */
export function splitAmount(raw: string): { name: string; quantity?: number; unit?: string } {
  const words = raw.trim().replace(/\s+/g, ' ').split(' ');
  let quantity: number | undefined;
  let unit: string | undefined;
  let i = 0;
  const first = (words[0] ?? '').toLowerCase();
  // "a dozen eggs": the article only counts when a unit or "dozen" follows.
  if (/^(a|an)$/.test(first) && words.length > 2 && words[1].toLowerCase() === 'dozen') {
    quantity = 12;
    i = 2;
  } else if (!/^(a|an)$/.test(first) && words.length > 1) {
    const n = toNumber(first);
    if (n !== undefined) {
      quantity = n;
      i = 1;
    }
  }
  if (quantity !== undefined && i < words.length - 1) {
    const u = words[i].toLowerCase().replace(/\.$/, '');
    const hit = UNITS.find(([re]) => re.test(u));
    if (hit) {
      if (hit[1] === 'dozen') quantity *= 12;
      else unit = hit[1];
      i += 1;
      if (words[i]?.toLowerCase() === 'of' && i < words.length - 1) i += 1;
    }
  }
  const name = words.slice(i).join(' ').trim();
  if (!name) return { name: raw.trim() };
  return { name, ...(quantity !== undefined ? { quantity } : {}), ...(unit ? { unit } : {}) };
}

/**
 * What to send: the unchecked items, without staples you always have
 * (salt, oil...), each food once.
 */
export function deliveryItems(list: ShoppingItem[], staples: string[] = []): DeliveryItem[] {
  const out: DeliveryItem[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    if (item.checked) continue;
    const label = item.name.trim();
    if (!label) continue;
    const { name, quantity, unit } = splitAmount(label);
    if (isStaple(name, staples)) continue;
    const key = coreName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, label, ...(quantity !== undefined ? { quantity } : {}), ...(unit ? { unit } : {}) });
  }
  return out;
}

/** The list as plain text, for "Copy list" and the share sheet. */
export function deliveryText(items: DeliveryItem[]): string {
  if (!items.length) return '';
  return [t('food.delivery.listHeader'), ...items.map((i) => `☐ ${i.label}`)].join('\n');
}

// ---- Links (layer 1) ----
//
// Walmart: https://www.walmart.com/search?q=<item> is Walmart's public search page
// (checked: it answers 200 with results). With a Walmart affiliate account (Impact),
// links are wrapped the way Walmart's own affiliate API returns them:
//   https://goto.walmart.com/c/<publisher id>/<ad id>/<campaign id>?veh=aff&u=<encoded url>
//   (walmart.io/docs/affiliates/v1/product-lookup)
// Instacart: it has no documented search link, so without the API key the app copies
// the list and opens https://www.instacart.com/ to paste it.

export const INSTACART_HOME = 'https://www.instacart.com/';

export interface WalmartAffiliate {
  publisherId?: string;
  adId?: string;
  campaignId?: string;
}

const ID = /^[A-Za-z0-9_-]{1,40}$/;

/** The affiliate wrapper, only when all three ids are set and look like ids. */
export function walmartAffiliateFrom(a: WalmartAffiliate | undefined): Required<WalmartAffiliate> | undefined {
  if (!a?.publisherId || !a.adId || !a.campaignId) return undefined;
  if (![a.publisherId, a.adId, a.campaignId].every((v) => ID.test(v))) return undefined;
  return { publisherId: a.publisherId, adId: a.adId, campaignId: a.campaignId };
}

/** Walmart's search page for one item, wrapped in the affiliate link when it's set up. */
export function walmartSearchUrl(query: string, affiliate?: WalmartAffiliate): string {
  const url = `https://www.walmart.com/search?q=${encodeURIComponent(query.trim())}`;
  const aff = walmartAffiliateFrom(affiliate);
  if (!aff) return url;
  return `https://goto.walmart.com/c/${aff.publisherId}/${aff.adId}/${aff.campaignId}?veh=aff&u=${encodeURIComponent(url)}`;
}

export interface SearchLink {
  label: string;
  url: string;
}

/** One Walmart search link per item. */
export function walmartLinks(items: DeliveryItem[], affiliate?: WalmartAffiliate): SearchLink[] {
  return items.map((i) => ({ label: i.label, url: walmartSearchUrl(i.name, affiliate) }));
}
