// Finding recipes on someone's favorite sites (Web recipes → Find on your sites).
//
// Two ways to search, picked under Admin → Features (app_settings 'site_search_engine'):
//
// - 'ai', the default and free of any extra service: Claude's web search, limited to
//   the sites (findRecipes in core.ts). Many big recipe publishers block Anthropic's
//   crawler, and the API then refuses the whole search. So those sites are left out
//   before searching: the ones in AI_BLOCKED_SITES, and any other site the API refused
//   in the last week (kept in the shared cache). The app shows them as "search it
//   yourself" links instead.
// - 'brave': the Brave Search API, a paid service and an ordinary search engine that
//   those sites do allow. It needs BRAVE_SEARCH_API_KEY on the server; without it the
//   server uses 'ai'. One search per site for each food (the foods may not go
//   together), up to BRAVE_MAX_SEARCHES a tap, each kept for a day in the shared cache.
//   It only returns links (title, address, the search engine's snippet): people open
//   the recipe on the site.
//
// The app keeps the same list and setting in src/domain/sites.ts;
// __tests__/siteSearch.test.ts checks that the two agree. The server can't import app code.

import type { CacheStore } from './limits.js';

// ---------- Sites that block AI search ----------

/**
 * Sites whose robots.txt keeps out Anthropic's crawler, so Claude's web search refuses
 * them ("not accessible to our user agent"). Checked against the API on 2026-12-15.
 * Sites change this, so the server also learns new ones as it goes (rememberAiBlocked).
 * A subdomain is its own site: cooking.nytimes.com was allowed when nytimes.com wasn't.
 */
export const AI_BLOCKED_SITES: readonly string[] = [
  'allrecipes.com',
  'bbc.co.uk',
  'bbc.com',
  'bbcgoodfood.com',
  'bhg.com',
  'bonappetit.com',
  'chefkoch.de',
  'countryliving.com',
  'delish.com',
  'eatingwell.com',
  'epicurious.com',
  'foodandwine.com',
  'goodhousekeeping.com',
  'marmiton.org',
  'marthastewart.com',
  'myrecipes.com',
  'nytimes.com',
  'realsimple.com',
  'seriouseats.com',
  'simplyrecipes.com',
  'southernliving.com',
  'taste.com.au',
  'theguardian.com',
  'thepioneerwoman.com',
  'thespruceeats.com',
  'womansday.com',
];

/** How long a site the API refused is skipped before it's tried again. */
export const AI_BLOCKED_TTL_MS = 7 * 24 * 3_600_000;
const blockedKey = (site: string) => `ai-blocked:${site}`;

/** The sites to leave out of an AI search: the known list, and any the API refused lately. */
export async function aiBlockedOf(sites: string[], cache: CacheStore): Promise<string[]> {
  const learned = await Promise.all(sites.map((s) => (AI_BLOCKED_SITES.includes(s) ? true : cache.get(blockedKey(s)))));
  return sites.filter((_, i) => learned[i] === true);
}

/** Skip these sites in AI searches for a week (shared by every function instance when the cache is Supabase's). */
export async function rememberAiBlocked(sites: string[], cache: CacheStore): Promise<void> {
  await Promise.all(sites.map((s) => cache.put(blockedKey(s), true, AI_BLOCKED_TTL_MS)));
}

/** What the app is told when none of the sites can be searched with AI. language.ts has it in Spanish. */
export function allBlockedMessage(blocked: string[]): string {
  return `${blocked.join(', ')} ${blocked.length === 1 ? "doesn't" : "don't"} allow AI search. Use the links to search ${blocked.length === 1 ? 'it' : 'them'} yourself, or add another site.`;
}

// ---------- Which way to search (Admin → Features) ----------

export type SiteSearchEngine = 'ai' | 'brave';
export const SITE_SEARCH_ENGINE_KEY = 'site_search_engine';
export const DEFAULT_SITE_SEARCH_ENGINE: SiteSearchEngine = 'ai';

/** The saved choice; anything else is the default (AI web search). */
export function parseSiteSearchEngine(v: unknown): SiteSearchEngine {
  return v === 'brave' ? 'brave' : DEFAULT_SITE_SEARCH_ENGINE;
}

// ---------- Brave Search ----------

export class SiteSearchError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export const BRAVE_URL = 'https://api.search.brave.com/res/v1/web/search';
/** Searches one tap can run (each one is billed by Brave). */
export const BRAVE_MAX_SEARCHES = 15;
/** Results asked for in each search. */
const PER_SEARCH = 5;
/** Searches at a time: Brave limits requests per second. */
const AT_ONCE = 3;
const BRAVE_TTL_MS = 24 * 3_600_000;
/** Recipes sent back. */
const MAX_FOUND = 12;

export interface BraveRequest {
  sites: string[];
  /** The foods picked, soonest to expire first. */
  ingredients: string[];
  allergies: string[];
}

export interface BraveFound {
  title: string;
  url: string;
  site: string;
  /** The search engine's snippet of the page. */
  why: string;
  /** Which of the foods searched for found it. */
  uses: string[];
}

export interface BraveSearch {
  site: string;
  /** '' = any recipe (no food picked). */
  food: string;
  q: string;
}

/**
 * The searches for one tap: each food on each site, the soonest-to-expire food first,
 * as many foods as fit in BRAVE_MAX_SEARCHES (always the first one, on every site).
 */
export function braveSearches(sites: string[], foods: string[]): BraveSearch[] {
  const list = foods.length ? foods : [''];
  const perSite = Math.max(1, Math.floor(BRAVE_MAX_SEARCHES / Math.max(1, sites.length)));
  const out: BraveSearch[] = [];
  for (const food of list.slice(0, perSite)) {
    for (const site of sites) out.push({ site, food, q: `site:${site} ${food ? `${food} ` : ''}recipe` });
  }
  return out;
}

/** "<strong>Blueberry</strong> &amp; lemon" → "Blueberry & lemon" */
export function plainText(s: string): string {
  return s
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Search, category and tag pages aren't recipes. */
const LIST_PAGE = /\/(search|tag|tags|category|categories|collections?|page)(\/|$)|[?&](s|q|search)=/i;

/** A recipe page on one of the sites, or null. */
function recipeOn(url: string, sites: string[]): { url: string; site: string } | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '');
  const site = sites.find((s) => host === s || host.endsWith(`.${s}`));
  if (!site || u.pathname === '/' || LIST_PAGE.test(u.pathname + u.search)) return null;
  return { url: u.toString(), site };
}

interface BraveResult {
  title?: unknown;
  url?: unknown;
  description?: unknown;
}

async function braveOne(q: string, key: string, fetcher: typeof fetch): Promise<BraveResult[]> {
  let res: Response;
  try {
    res = await fetcher(`${BRAVE_URL}?${new URLSearchParams({ q, count: String(PER_SEARCH) })}`, {
      headers: { Accept: 'application/json', 'X-Subscription-Token': key },
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    throw new SiteSearchError(502, 'Could not reach Brave Search.');
  }
  if (res.status === 401 || res.status === 403) throw new SiteSearchError(500, "The server's Brave Search key is invalid.");
  if (res.status === 402 || res.status === 429) throw new SiteSearchError(429, 'Brave Search is busy or out of searches for now. Try again later.');
  if (!res.ok) throw new SiteSearchError(502, `Brave Search error ${res.status}`);
  const body = (await res.json().catch(() => ({}))) as { web?: { results?: unknown } };
  const results = body.web?.results;
  return Array.isArray(results) ? (results as BraveResult[]) : [];
}

/** Does a title name one of these allergies? (The snippet isn't the ingredient list, so the app still says to check.) */
const namesAllergy = (title: string, allergies: string[]) =>
  allergies.some((a) => {
    const w = a.trim().toLowerCase();
    return w.length > 1 && new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i').test(title);
  });

/**
 * Recipe pages on the sites for the foods, through Brave Search. Recipes that more of
 * the foods found come first, then the soonest-to-expire food's, each in Brave's order.
 * Searches that fail are left out; if every one fails, the first failure is the answer.
 */
export async function braveFindRecipes(
  r: BraveRequest,
  key: string,
  opts: { cache: CacheStore; fetch?: typeof fetch },
): Promise<{ recipes: BraveFound[]; blocked: string[]; engine: 'brave' }> {
  const fetcher = opts.fetch ?? fetch;
  const searches = braveSearches(r.sites, r.ingredients);
  const answers: (BraveResult[] | SiteSearchError)[] = new Array(searches.length);
  let next = 0;
  async function worker() {
    while (next < searches.length) {
      const i = next++;
      const ck = `brave:${searches[i].q}`;
      try {
        const hit = (await opts.cache.get(ck)) as BraveResult[] | undefined;
        if (hit) {
          answers[i] = hit;
          continue;
        }
        const found = await braveOne(searches[i].q, key, fetcher);
        await opts.cache.put(ck, found, BRAVE_TTL_MS);
        answers[i] = found;
      } catch (e) {
        answers[i] = e instanceof SiteSearchError ? e : new SiteSearchError(502, 'Could not reach Brave Search.');
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, searches.length) }, worker));
  if (answers.every((a) => a instanceof SiteSearchError)) throw answers[0] as SiteSearchError;

  // Within one food, the sites take turns: each site's best result, then each one's second…
  const n = r.sites.length;
  const order = (i: number, rank: number) => Math.floor(i / n) * PER_SEARCH * n + rank * n + (i % n);
  const byUrl = new Map<string, BraveFound & { first: number }>();
  answers.forEach((a, i) => {
    if (a instanceof SiteSearchError) return;
    const { food } = searches[i];
    a.forEach((x, rank) => {
      const title = typeof x.title === 'string' ? plainText(x.title) : '';
      const page = typeof x.url === 'string' ? recipeOn(x.url, r.sites) : null;
      if (!title || !page || namesAllergy(title, r.allergies)) return;
      const seen = byUrl.get(page.url);
      if (seen) {
        if (food && !seen.uses.includes(food)) seen.uses.push(food);
        return;
      }
      const why = typeof x.description === 'string' ? plainText(x.description).slice(0, 200) : '';
      byUrl.set(page.url, { title, url: page.url, site: page.site, why, uses: food ? [food] : [], first: order(i, rank) });
    });
  });
  const recipes = [...byUrl.values()]
    .sort((a, b) => b.uses.length - a.uses.length || a.first - b.first)
    .slice(0, MAX_FOUND)
    .map(({ first: _first, ...x }) => x);
  return { recipes, blocked: [], engine: 'brave' };
}
