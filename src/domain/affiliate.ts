// "Get the gear" links at the bottom of a recipe (Amazon first, Walmart second), and
// protein powder options on Amazon from a recipe's ingredients (see the end).
//
// Hand-picked products first: a tool's curated Amazon ASIN or Walmart item id in
// domain/equipment.ts. Without one, a store search for the tool's query.
// Tracking ids are optional and come from the build's env (lib/affiliateConfig.ts):
//   Amazon: the Associates tracking id as the `tag=` param on amazon.com links.
//   Walmart: the same Impact wrapper the grocery links use (domain/delivery.ts
//   walmartAffiliateFrom), so there's one source of truth.
// With no ids set, the links still work, just untagged. US stores only for now.

import type { Equipment } from './equipment';
import { walmartAffiliateFrom, type WalmartAffiliate } from './delivery';
import { isAllergen } from './taste';
import { t as tr } from '../i18n';

export interface AffiliateIds {
  /** Amazon Associates tracking id, e.g. "yourname-20". */
  amazonTag?: string;
  walmart?: WalmartAffiliate;
}

export interface GearLinks {
  amazon: string;
  walmart: string;
  /** True when the link goes to a hand-picked product rather than a search. */
  amazonCurated: boolean;
  walmartCurated: boolean;
}

const AMAZON_TAG = /^[A-Za-z0-9_-]{1,64}$/;
const ASIN = /^[A-Z0-9]{10}$/;
const WALMART_ITEM = /^\d{4,15}$/;

/** The Amazon tracking id, only when it looks like one. */
export function amazonTagFrom(tag: string | undefined): string | undefined {
  const t = tag?.trim();
  return t && AMAZON_TAG.test(t) ? t : undefined;
}

/** A product page (curated ASIN) or a search on amazon.com, tagged when the id is set. */
export function amazonUrl(tool: Pick<Equipment, 'query' | 'amazonAsin'>, tag?: string): string {
  const asin = tool.amazonAsin?.trim().toUpperCase();
  const url = asin && ASIN.test(asin) ? new URL(`https://www.amazon.com/dp/${asin}`) : new URL('https://www.amazon.com/s');
  if (!(asin && ASIN.test(asin))) url.searchParams.set('k', tool.query.trim());
  const t = amazonTagFrom(tag);
  if (t) url.searchParams.set('tag', t);
  return url.toString();
}

/** A product page (curated item id) or a search on walmart.com, wrapped in the affiliate link when it's set up. */
export function walmartUrl(tool: Pick<Equipment, 'query' | 'walmartItemId'>, affiliate?: WalmartAffiliate): string {
  const item = tool.walmartItemId?.trim();
  let url: URL;
  if (item && WALMART_ITEM.test(item)) url = new URL(`https://www.walmart.com/ip/${item}`);
  else {
    url = new URL('https://www.walmart.com/search');
    url.searchParams.set('q', tool.query.trim());
  }
  const aff = walmartAffiliateFrom(affiliate);
  if (!aff) return url.toString();
  const wrapped = new URL(`https://goto.walmart.com/c/${aff.publisherId}/${aff.adId}/${aff.campaignId}`);
  wrapped.searchParams.set('veh', 'aff');
  wrapped.searchParams.set('u', url.toString());
  return wrapped.toString();
}

export function gearLinks(tool: Equipment, ids: AffiliateIds = {}): GearLinks {
  return {
    amazon: amazonUrl(tool, ids.amazonTag),
    walmart: walmartUrl(tool, ids.walmart),
    amazonCurated: !!tool.amazonAsin && ASIN.test(tool.amazonAsin.trim().toUpperCase()),
    walmartCurated: !!tool.walmartItemId && WALMART_ITEM.test(tool.walmartItemId.trim()),
  };
}

/**
 * Show the store links only in the US. The region comes from the device locale
 * ("en-US" → US); a locale with no region ("en") or none at all counts as US.
 */
export function storeRegionOk(locale: string | undefined): boolean {
  if (!locale) return true;
  const parts = locale.replace(/_/g, '-').split('-');
  const region = parts.slice(1).find((p) => /^[A-Za-z]{2}$/.test(p) || /^\d{3}$/.test(p));
  if (!region) return true;
  return region.toUpperCase() === 'US';
}

export const AMAZON_DISCLOSURE = 'As an Amazon Associate we earn from qualifying purchases.';
export const AFFILIATE_NOTE = 'Already Dinner may earn a small commission from store links, at no extra cost to you.';

// ---------- Protein powder: the options on Amazon ----------
// Every recipe with protein powder links to it from its ingredient list: an Amazon search
// for that powder ("vanilla whey protein powder"), to see the options. Never a link to
// something you're allergic to: plant protein powder instead (most protein powder is
// whey), or no link at all.

const PROTEIN_POWDER = /\bprotein powders?\b|\b(?:whey|casein) protein\b/;
const PLANT_PROTEIN_POWDER = 'plant protein powder';
// Most protein powder is whey or casein, both milk; plant protein says so. Spelled out
// here as well, so a milk allergy never gets a link to whey, whatever the allergen lists say.
const PLANT_POWDER = /\b(?:pea|soy|rice|hemp|pumpkin seed|plant|plant[- ]based) protein\b/;
const MILK = ['milk', 'whey', 'casein', 'lactose'];

const allergic = (powder: string, allergies: string[]): boolean =>
  isAllergen(powder, allergies) || (!PLANT_POWDER.test(powder) && MILK.some((m) => isAllergen(m, allergies)));

/** "protein powder", "vanilla whey protein powder", "whey protein"; not "protein bar" or "high-protein bread". */
export function isProteinPowder(name: string): boolean {
  return PROTEIN_POWDER.test(name.toLowerCase());
}

export interface ProteinPowderLink {
  url: string;
  /** The search is for plant protein: the recipe's own, or in place of a powder you're allergic to. */
  plant: boolean;
}

/** Amazon's options for this protein powder. Undefined when it isn't protein powder, or every choice is an allergen. */
export function proteinPowderLink(name: string, allergies: string[], amazonTag?: string): ProteinPowderLink | undefined {
  if (!isProteinPowder(name)) return undefined;
  const query = name.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (!allergic(query, allergies)) return { url: amazonUrl({ query }, amazonTag), plant: PLANT_POWDER.test(query) };
  if (!allergic(PLANT_PROTEIN_POWDER, allergies)) return { url: amazonUrl({ query: PLANT_PROTEIN_POWDER }, amazonTag), plant: true };
  return undefined;
}

/** The disclosures in the app's language (the constants above are the English wording). */
export const amazonDisclosure = (): string => tr('tonight.gear.amazonDisclosure');
export const affiliateNote = (): string => tr('tonight.gear.affiliateNote');
