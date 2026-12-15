// Your favorite recipe sites (feature #3). We link out to them rather than copying content.

/** "https://www.SeriousEats.com/recipes" → "seriouseats.com" */
export function normalizeSite(input: string): string | null {
  const s = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .split(/[/?#]/)[0];
  return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(s) ? s : null;
}

/** Sites with a known search page; everything else uses a site-restricted web search. */
const SEARCH_PAGES: Record<string, (q: string) => string> = {
  'allrecipes.com': (q) => `https://www.allrecipes.com/search?q=${q}`,
  'seriouseats.com': (q) => `https://www.seriouseats.com/search?q=${q}`,
  'bonappetit.com': (q) => `https://www.bonappetit.com/search?q=${q}`,
  'budgetbytes.com': (q) => `https://www.budgetbytes.com/?s=${q}`,
  'food52.com': (q) => `https://food52.com/recipes/search?q=${q}`,
  'foodnetwork.com': (q) => `https://www.foodnetwork.com/search/${q}-`,
  'simplyrecipes.com': (q) => `https://www.simplyrecipes.com/search?q=${q}`,
  'delish.com': (q) => `https://www.delish.com/search/?q=${q}`,
  'bbcgoodfood.com': (q) => `https://www.bbcgoodfood.com/search?q=${q}`,
  'cooking.nytimes.com': (q) => `https://cooking.nytimes.com/search?q=${q}`,
};

export function siteSearchUrl(site: string, terms: string[]): string {
  const q = encodeURIComponent(terms.join(' '));
  const page = SEARCH_PAGES[site];
  if (page) return page(q);
  return `https://duckduckgo.com/?q=${encodeURIComponent(`site:${site} ${terms.join(' ')} recipe`)}`;
}

/** Search links for each food on its own, then (with two or more) all of them together. */
export function searchGroups(foods: string[]): string[][] {
  if (foods.length < 2) return [foods];
  return [...foods.map((f) => [f]), foods];
}

/**
 * Suggested sites, all of which allow AI search (checked 2026-12-15). Big publishers
 * like allrecipes.com and seriouseats.com block it (AI_BLOCKED_SITES below).
 */
export const SUGGESTED_SITES = ['budgetbytes.com', 'recipetineats.com', 'foodnetwork.com', 'tasteofhome.com', 'food52.com', 'smittenkitchen.com'];

/**
 * Sites that keep out Anthropic's crawler, so "Search my sites for me" can't search
 * them with AI (only with Brave Search, if the admin turned it on). Same list as the
 * server's (server/siteSearch.ts; __tests__/siteSearch.test.ts checks they agree);
 * the server also learns new ones as it goes and reports them.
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

export const aiBlocked = (site: string) => AI_BLOCKED_SITES.includes(site);

// ---------- How "Search my sites for me" searches (Admin → Features) ----------

/** 'ai': Claude's web search (included). 'brave': Brave Search (paid; needs its key on the server). */
export type SiteSearchEngine = 'ai' | 'brave';
export const SITE_SEARCH_ENGINE_KEY = 'site_search_engine';
export const DEFAULT_SITE_SEARCH_ENGINE: SiteSearchEngine = 'ai';

/** Most Brave searches one tap runs (server/siteSearch.ts). */
export const BRAVE_MAX_SEARCHES = 15;

export function parseSiteSearchEngine(v: unknown): SiteSearchEngine {
  return v === 'brave' ? 'brave' : DEFAULT_SITE_SEARCH_ENGINE;
}
