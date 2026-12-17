// "What people look for" (Admin → Stats): recipe searches that found nothing, restaurants
// people asked for copycat ideas of, and the sites of recipe links and video links they
// pasted. Counted anonymously by supabase/migrations/0025_search_interest.sql, which shows
// a term only once 3 or more different people asked for it.
//
// A term is cleaned here, on the phone, before it's sent, and dropped if it could say who
// someone is: anything with a digit, an @, a link or something that looks like one, an email
// or a phone number. Links are sent as their site only ("allrecipes.com"), never the link.
// The migration checks the same rules again.

/** What's counted. */
export const INTEREST_KINDS = ['search', 'restaurant', 'import_site', 'video_site'] as const;
export type InterestKind = (typeof INTEREST_KINDS)[number];

/** Longest term kept. */
export const MAX_TERM = 40;

// Letters (any language), spaces and the punctuation in names: "mac & cheese", "p.f. chang's",
// "crème brûlée", "chick-fil-a". Nothing else: no digits, @, slashes, colons, #, +, …
const WORDS = /^\p{L}[\p{L}\p{M} '’&.-]*$/u;
// Something that looks like a link or a site: "www.", or a dot then letters ending a word
// ("allrecipes.com", "bit.ly"). "st. louis" and "p.f. chang's" aren't.
const LINKISH = /www\.|\.\p{L}{2,}(?=$|[\s'’&-])/u;
// A site, as kept: lowercase labels of letters and hyphens, ending in a dot and 2+ letters.
const SITE = /^[a-z](?:[a-z-]*[a-z])?(?:\.[a-z](?:[a-z-]*[a-z])?)*\.[a-z]{2,}$/;

/** Lowercase, trimmed, spaces collapsed, at most MAX_TERM characters. */
function tidy(raw: string): string {
  return raw.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, MAX_TERM).trim();
}

/**
 * A search or a restaurant name as it may be counted, or null to drop it: lowercase, one
 * space between words, at most 40 characters, letters and name punctuation only. Anything
 * with a digit, an @ or a link (or that looks like an email, a phone number or a site) is
 * dropped, as is anything shorter than 2 letters.
 */
export function cleanTerm(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  if (/[\d@/:\\#+=%]/.test(raw)) return null;
  const t = tidy(raw);
  if (t.length < 2 || !WORDS.test(t) || LINKISH.test(t)) return null;
  return t;
}

// Second-level names under a country's domain: "bbc.co.uk" is the site, not "co.uk".
const SHARED_SECOND_LEVEL = new Set(['co', 'com', 'org', 'net', 'ac', 'gov', 'edu', 'gob', 'ne', 'or']);

/**
 * The site of a link, for counting imports and video links: its domain without "www." or a
 * person's own subdomain ("jane.blogspot.com" → "blogspot.com", "m.youtube.com" →
 * "youtube.com"). Null when it isn't a web link, or the site breaks the term rules (an IP
 * address, a digit, too long).
 */
export function siteOf(link: string): string | null {
  let host: string;
  try {
    const u = new URL(link.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    host = u.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
  const labels = host.split('.');
  if (labels.length < 2) return null;
  const keep = labels.length >= 3 && labels[labels.length - 1].length === 2 && SHARED_SECOND_LEVEL.has(labels[labels.length - 2]) ? 3 : 2;
  const site = labels.slice(-keep).join('.');
  return site.length <= MAX_TERM && SITE.test(site) ? site : null;
}

/** The term to send for a kind, cleaned, or null to send nothing. */
export function interestTerm(kind: InterestKind, raw: string): string | null {
  return kind === 'import_site' || kind === 'video_site' ? siteOf(raw) : cleanTerm(raw);
}
