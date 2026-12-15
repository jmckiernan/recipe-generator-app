// The server code's only way out to the internet, faked. installHermeticFetch()
// replaces globalThis.fetch before any server module loads:
//   localhost / 127.0.0.1           → the real fetch (the fake Supabase and friends)
//   fake-anthropic.e2e.invalid      → fake Claude (anthropic.ts)
//   www.googleapis.com/youtube/v3   → fake YouTube
//   www.instagram.com               → fake Instagram post pages
//   connect(.dev).instacart.*       → fake Instacart
//   recipe sites                    → fixture pages (a test can add its own)
//   anything else                   → refused and logged. The live Supabase project
//                                     in particular is never contacted.

import { currentNs } from './context';
import { fakeMessages } from './anthropic';

export const ANTHROPIC_HOST = 'fake-anthropic.e2e.invalid';
const realFetch = globalThis.fetch;

export interface Page {
  status?: number;
  headers?: Record<string, string>;
  body: string;
  /** Redirect to this URL instead. */
  location?: string;
}

/** Outbound requests the harness refused, by namespace. */
export const blocked = new Map<string, string[]>();
/** Pages a test registered (by full URL), by namespace. */
const sites = new Map<string, Map<string, Page>>();
/** YouTube / Instagram / Instacart behaviour a test chose, by namespace. */
export const socialScript = new Map<string, { youtubeError?: { status: number; reason: string }; instagram?: Page; instacart?: { status: number; body: unknown } }>();

export function addSite(ns: string, url: string, page: Page) {
  let m = sites.get(ns);
  if (!m) sites.set(ns, (m = new Map()));
  m.set(url, page);
}
export function resetOutside(ns: string) {
  blocked.delete(ns);
  sites.delete(ns);
  socialScript.delete(ns);
}

const html = (body: string, status = 200, headers: Record<string, string> = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** A recipe page with schema.org JSON-LD, like most recipe sites. */
export function recipePage(title: string, ingredients: string[], steps: string[], extra = ''): string {
  const ld = {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: title,
    recipeYield: '4 servings',
    totalTime: 'PT30M',
    recipeIngredient: ingredients,
    recipeInstructions: steps.map((text) => ({ '@type': 'HowToStep', text })),
    image: 'https://images.e2e.invalid/recipe.jpg',
  };
  return `<!doctype html><html><head><title>${title}</title><script type="application/ld+json">${JSON.stringify(ld)}</script></head><body><h1>${title}</h1>${extra}</body></html>`;
}

function defaultSite(url: URL): Response | undefined {
  if (!url.pathname.startsWith('/e2e-')) return undefined;
  if (url.pathname === '/e2e-recipe-1' || url.pathname === '/e2e-recipe') {
    return html(
      recipePage(
        'E2E Sheet-pan chicken',
        ['1 1/2 lb chicken thighs', '2 cups broccoli florets', '1 tbsp olive oil', '½ tsp salt', '2 cloves garlic, minced'],
        ['Heat the oven to 425°F.', 'Toss everything on a sheet pan.', 'Roast 25 minutes.'],
      ),
    );
  }
  if (url.pathname === '/e2e-peanut') {
    return html(recipePage('E2E Peanut noodles', ['8 oz rice noodles', '1/3 cup peanut butter', '2 tbsp soy sauce'], ['Cook noodles.', 'Toss with sauce.']));
  }
  if (url.pathname === '/e2e-not-recipe') return html('<!doctype html><html><head><title>About us</title></head><body>No recipe here.</body></html>');
  if (url.pathname === '/e2e-pdf') return new Response('%PDF-1.4', { headers: { 'content-type': 'application/pdf' } });
  if (url.pathname === '/e2e-403') return html('Forbidden', 403);
  if (url.pathname === '/e2e-500') return html('Oops', 500);
  if (url.pathname === '/e2e-redirect') return new Response(null, { status: 302, headers: { location: `${url.origin}/e2e-recipe-1` } });
  if (url.pathname === '/e2e-redirect-private') return new Response(null, { status: 302, headers: { location: 'http://127.0.0.1:8101/__e2e/health' } });
  return undefined;
}

const YT_THUMB = 'http://localhost:8101/__e2e/img/thumb.png';
const vid = (n: number) => `e2eVid${String(n).padStart(5, '0')}`; // 11 chars

function youtube(ns: string, url: URL): Response {
  const err = socialScript.get(ns)?.youtubeError;
  if (err) return json(err.status, { error: { code: err.status, message: 'fake', errors: [{ reason: err.reason }] } });
  const path = url.pathname.replace('/youtube/v3/', '');
  const q = url.searchParams.get('q') ?? '';
  const snippet = (n: number, title: string) => ({
    title,
    channelId: 'UCe2eChannel000000000001',
    channelTitle: 'E2E Kitchen &amp; Co',
    publishedAt: new Date(Date.UTC(2026, 10, n + 1)).toISOString(),
    thumbnails: { medium: { url: YT_THUMB } },
  });
  if (path === 'search' && url.searchParams.get('type') === 'channel') {
    return json(200, { items: [{ id: { channelId: 'UCe2eChannel000000000001' }, snippet: { ...snippet(1, 'E2E Kitchen'), customUrl: '@e2ekitchen' } }] });
  }
  if (path === 'search') {
    if (/nothing ?found/i.test(q)) return json(200, { items: [] });
    return json(200, {
      items: [1, 2, 3].map((n) => ({ id: { videoId: vid(n) }, snippet: snippet(n, `${q.replace(/ recipe$| receta$/, '')} video ${n} &amp; more`) })),
    });
  }
  if (path === 'playlistItems') {
    return json(200, { items: [1, 2].map((n) => ({ snippet: { ...snippet(n, `Latest upload ${n}`), resourceId: { videoId: vid(10 + n) } } })) });
  }
  if (path === 'channels') {
    const handle = url.searchParams.get('forHandle');
    if (handle === '@nobody') return json(200, { items: [] });
    return json(200, { items: [{ id: 'UCe2eChannel000000000001', snippet: { title: 'E2E Kitchen', customUrl: '@e2ekitchen', thumbnails: { medium: { url: YT_THUMB } } } }] });
  }
  if (path === 'videos') {
    // One id (Get recipe), or several at once (the descriptions sent with search results).
    const ids = (url.searchParams.get('id') ?? '').split(',').filter((id) => id && id !== 'e2eMissing0');
    // The third search result, like a challenge video, has no written recipe.
    const noRecipe = (id: string) => id === 'e2eNoRecipe' || id === vid(3);
    const description = (id: string) =>
      noRecipe(id)
        ? 'Thanks for watching! Follow me on Instagram. Gear I use: https://example.invalid/gear'
        : 'Garlic butter noodles\n\nIngredients:\n- 8 oz spaghetti\n- 3 tbsp butter\n- 4 cloves garlic\n- 1/4 cup parmesan\n\n1. Boil the pasta.\n2. Melt butter with garlic.\n3. Toss and top with parmesan.\n\n#pasta #easy';
    return json(200, {
      items: ids.map((id) => ({
        id,
        snippet: { ...snippet(1, 'Garlic butter noodles #shorts'), description: description(id) },
        contentDetails: { duration: 'PT12M31S' },
      })),
    });
  }
  return json(404, { error: { code: 404, message: 'not found', errors: [{ reason: 'notFound' }] } });
}

function instagram(ns: string, url: URL): Response {
  const scripted = socialScript.get(ns)?.instagram;
  if (scripted) return html(scripted.body, scripted.status ?? 200, scripted.headers);
  const code = url.pathname.split('/')[2] ?? '';
  if (code === 'e2eGone01') return html('Not found', 404);
  if (code === 'e2eLogin1') return html('<html><head><title>Login • Instagram</title></head><body>Log in</body></html>');
  const caption =
    'Crispy chickpea bowl 🥙 Ingredients: - 1 can chickpeas - 1 cup rice - 2 tbsp tahini - 1 cucumber. 1. Roast chickpeas. 2. Cook rice. 3. Assemble with tahini.';
  return html(
    `<html><head><meta property="og:title" content="E2E Cook on Instagram: &quot;${caption}&quot;"><meta property="og:description" content="1,234 likes, 56 comments - e2e.cook on March 3, 2026: &quot;${caption}&quot;"><meta property="og:image" content="${YT_THUMB}"></head><body></body></html>`,
  );
}

function instacart(ns: string): Response {
  const s = socialScript.get(ns)?.instacart;
  if (s) return json(s.status, s.body);
  return json(200, { products_link_url: 'https://customers.dev.instacart.tools/store/shopping_lists/e2e-123' });
}

async function hermeticFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const req = new Request(input, init);
  const url = new URL(req.url);
  const host = url.hostname;
  const ns = currentNs();
  if (host === 'localhost' || host === '127.0.0.1') return realFetch(req);
  if (host === ANTHROPIC_HOST) return fakeMessages(ns, req);
  if (host === 'www.googleapis.com' && url.pathname.startsWith('/youtube/v3/')) return youtube(ns, url);
  if (host === 'www.instagram.com') return instagram(ns, url);
  if (host === 'connect.instacart.com' || host === 'connect.dev.instacart.tools') return instacart(ns);
  const page = sites.get(ns)?.get(url.href) ?? sites.get('*')?.get(url.href);
  if (page) {
    if (page.location) return new Response(null, { status: page.status ?? 302, headers: { location: page.location } });
    return new Response(page.body, { status: page.status ?? 200, headers: { 'content-type': 'text/html; charset=utf-8', ...page.headers } });
  }
  if (url.protocol === 'https:') {
    const fixture = defaultSite(url);
    if (fixture) return fixture;
  }
  blocked.set(ns, [...(blocked.get(ns) ?? []), `${req.method} ${url.href}`]);
  console.warn(`[e2e] blocked outbound request from the server: ${req.method} ${url.href}`);
  throw new TypeError(`fetch failed: the e2e harness blocks ${host}`);
}

export function installHermeticFetch() {
  globalThis.fetch = hermeticFetch as typeof fetch;
}
