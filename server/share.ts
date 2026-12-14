// Public pages for the shared recipe bank: /r/<id>, /sitemap.xml and /robots.txt.
// Served by netlify/functions/share.mts as plain server-rendered HTML, so a shared
// link opens fast, without loading the app (or its SQLite / cross-origin-isolation
// setup), and search engines can read it.
//
// Reads only published rows of public.recipe_bank over Supabase REST with the
// public anon key (the same read phones do signed out). Never writes.
//
// Environment (Netlify → Environment variables, scope must include Functions):
//   SUPABASE_URL       https://<project>.supabase.co   (EXPO_PUBLIC_SUPABASE_URL also read)
//   SUPABASE_ANON_KEY  the project's publishable / anon key (EXPO_PUBLIC_SUPABASE_ANON_KEY also read)

type Env = Record<string, string | undefined>;

/** Same rule as the recipe_bank.id check constraint. */
export const BANK_ID = /^[a-z0-9][a-z0-9-]{1,79}$/;

export interface PublicIngredient {
  name: string;
  amount?: string;
  optional?: boolean;
}

/** The parts of a bank recipe the public page shows. */
export interface PublicRecipe {
  id: string;
  title: string;
  minutes: number;
  activeMinutes?: number;
  servings: number;
  cuisine?: string;
  tags: string[];
  kind: 'assembly' | 'recipe';
  ingredients: PublicIngredient[];
  steps: string[];
  nutrition?: { kcal: number; protein: number; carbs: number; fat: number };
  /** A photo, when the row has one (https only). */
  image?: string;
  sourceUrl?: string;
  updatedAt?: string;
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);
const httpsUrl = (v: unknown): string | undefined => {
  const s = str(v);
  if (!s) return undefined;
  try {
    return new URL(s).protocol === 'https:' ? s : undefined;
  } catch {
    return undefined;
  }
};

/** Check a recipe_bank row and keep what the page needs. Undefined if it's unusable. */
export function parsePublicRecipe(row: { id?: unknown; recipe?: unknown; updated_at?: unknown }): PublicRecipe | undefined {
  const id = str(row.id);
  const r = row.recipe as Record<string, unknown> | null;
  if (!id || !BANK_ID.test(id) || !r || typeof r !== 'object') return undefined;
  const title = str(r.title);
  const minutes = num(r.minutes);
  const ingredients = (Array.isArray(r.ingredients) ? r.ingredients : [])
    .map((i: Record<string, unknown>) => ({ name: str(i?.name) ?? '', amount: str(i?.amount), optional: i?.optional === true }))
    .filter((i) => i.name);
  const steps = (Array.isArray(r.steps) ? r.steps : []).map(str).filter((s): s is string => !!s);
  if (!title || !minutes || !ingredients.length || !steps.length) return undefined;
  const n = r.nutrition as Record<string, unknown> | undefined;
  const nutrition =
    n && typeof n === 'object' && [n.kcal, n.protein, n.carbs, n.fat].every((x) => typeof x === 'number')
      ? { kcal: n.kcal as number, protein: n.protein as number, carbs: n.carbs as number, fat: n.fat as number }
      : undefined;
  return {
    id,
    title,
    minutes: Math.round(minutes),
    activeMinutes: num(r.activeMinutes),
    servings: Math.round(num(r.servings) ?? 2),
    cuisine: str(r.cuisine),
    tags: (Array.isArray(r.tags) ? r.tags : []).map(str).filter((t): t is string => !!t),
    kind: r.kind === 'assembly' ? 'assembly' : 'recipe',
    ingredients,
    steps,
    nutrition,
    image: httpsUrl(r.image) ?? httpsUrl(r.photo) ?? httpsUrl(r.imageUrl),
    sourceUrl: httpsUrl(r.sourceUrl),
    updatedAt: str(row.updated_at),
  };
}

// ---------------------------------------------------------------------------
// Escaping

/** Text and attribute values in HTML. */
export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

/**
 * JSON for inside <script type="application/ld+json">. JSON.stringify alone lets
 * "</script>" or "<!--" in a title end the script block, so every <, > and & is
 * written as a \u escape (still the same JSON), plus the two line separators
 * some parsers choke on.
 */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Text and attribute values in XML (the sitemap). */
export const escapeXml = escapeHtml;

// ---------------------------------------------------------------------------
// The recipe page

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const minutesText = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`);
const isoDuration = (m: number) => `PT${Math.floor(m / 60) ? `${Math.floor(m / 60)}H` : ''}${m % 60 || m === 0 ? `${m % 60}M` : ''}`;
const ingredientLine = (i: PublicIngredient) => `${i.amount ? `${i.amount} ` : ''}${i.name}${i.optional ? ' (optional)' : ''}`;

/** One line for search results and link previews, at most ~160 characters. */
export function describe(r: PublicRecipe): string {
  const what = r.cuisine ? `${cap(r.cuisine)} recipe` : 'Recipe';
  const lead = `${what} ready in ${minutesText(r.minutes)}, serves ${r.servings}. With `;
  let names = '';
  for (const i of r.ingredients.filter((x) => !x.optional)) {
    const next = names ? `${names}, ${i.name}` : i.name;
    if (lead.length + next.length > 150) return `${lead}${names}, and more.`;
    names = next;
  }
  return `${lead}${names}.`;
}

/** The in-app recipe page (Expo Router route src/app/recipe/[id].tsx). */
export const appRecipeUrl = (origin: string, id: string) => `${origin}/recipe/${encodeURIComponent(id)}`;
export const publicRecipeUrl = (origin: string, id: string) => `${origin}/r/${encodeURIComponent(id)}`;

/** schema.org Recipe, for Google's recipe results. */
export function recipeJsonLd(r: PublicRecipe, origin: string): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    name: r.title,
    description: describe(r),
    url: publicRecipeUrl(origin, r.id),
    ...(r.image ? { image: [r.image] } : {}),
    author: { '@type': 'Organization', name: 'FridgeChef', url: origin },
    publisher: { '@type': 'Organization', name: 'FridgeChef', url: origin },
    ...(r.updatedAt ? { dateModified: r.updatedAt } : {}),
    totalTime: isoDuration(r.minutes),
    ...(r.activeMinutes && r.activeMinutes <= r.minutes ? { prepTime: isoDuration(Math.round(r.activeMinutes)) } : {}),
    recipeYield: `${r.servings} servings`,
    ...(r.cuisine ? { recipeCuisine: cap(r.cuisine) } : {}),
    recipeCategory: r.tags.includes('breakfast') ? 'Breakfast' : r.tags.includes('lunch') ? 'Lunch' : 'Dinner',
    ...(r.tags.length ? { keywords: r.tags.join(', ') } : {}),
    recipeIngredient: r.ingredients.map(ingredientLine),
    recipeInstructions: r.steps.map((text, i) => ({ '@type': 'HowToStep', position: i + 1, text })),
    ...(r.nutrition
      ? {
          nutrition: {
            '@type': 'NutritionInformation',
            calories: `${r.nutrition.kcal} calories`,
            proteinContent: `${r.nutrition.protein} g`,
            carbohydrateContent: `${r.nutrition.carbs} g`,
            fatContent: `${r.nutrition.fat} g`,
            servingSize: '1 serving',
          },
        }
      : {}),
  };
}

const STYLE = `
:root{color-scheme:light dark;--bg:#F7F5F0;--card:#fff;--text:#1F2421;--muted:#5E6661;--primary:#2F7D5B;--on-primary:#fff;--soft:#E3F1EA;--border:#E2DED5}
@media(prefers-color-scheme:dark){:root{--bg:#121513;--card:#1C201E;--text:#E9ECEA;--muted:#A2AAA5;--primary:#62C295;--on-primary:#0B1A12;--soft:#1E3A2D;--border:#343B37}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif}
a{color:var(--primary)}
header.top{display:flex;align-items:center;justify-content:space-between;gap:12px;max-width:980px;margin:0 auto;padding:14px 16px}
.brand{font-weight:800;font-size:18px;color:var(--primary);text-decoration:none}
main{max-width:980px;margin:0 auto;padding:0 16px 48px}
h1{font-size:clamp(28px,6vw,40px);line-height:1.15;margin:8px 0 6px}
.meta{color:var(--muted);margin:0 0 16px}
.hero{width:100%;max-height:420px;object-fit:cover;border-radius:14px;background:var(--border);display:block;margin:8px 0 16px}
.cta{background:var(--soft);border-radius:14px;padding:16px;margin:0 0 20px;display:flex;flex-wrap:wrap;align-items:center;gap:12px 20px}
.cta p{margin:0;flex:1 1 260px}
.btn{display:inline-block;background:var(--primary);color:var(--on-primary);text-decoration:none;font-weight:700;padding:12px 20px;border-radius:999px;text-align:center}
.btn.small{padding:8px 14px;font-size:14px}
.cols{display:grid;gap:20px}
@media(min-width:760px){.cols{grid-template-columns:minmax(260px,340px) 1fr;align-items:start}}
section.card{background:var(--card);border:1px solid var(--border);border-radius:14px;padding:16px 18px}
h2{font-size:20px;margin:0 0 10px}
ul.ing{list-style:none;margin:0;padding:0}
ul.ing li{padding:7px 0;border-bottom:1px solid var(--border)}
ul.ing li:last-child{border-bottom:0}
.amt{font-weight:600}
.opt{color:var(--muted);font-size:14px}
ol.steps{margin:0;padding-left:22px}
ol.steps li{margin:0 0 12px}
.nut{color:var(--muted);font-size:14px;margin-top:12px}
footer{color:var(--muted);font-size:14px;max-width:980px;margin:0 auto;padding:0 16px 32px}
.center{text-align:center;padding:64px 16px}
`;

function shell(o: { title: string; head: string; body: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(o.title)}</title>
<meta name="theme-color" content="#2F7D5B">
<link rel="icon" href="/favicon.ico">
${o.head}
<style>${STYLE}</style>
</head>
<body>
${o.body}
</body>
</html>
`;
}

export function renderRecipePage(r: PublicRecipe, origin: string): string {
  const url = publicRecipeUrl(origin, r.id);
  const app = appRecipeUrl(origin, r.id);
  const title = `${r.title} · FridgeChef`;
  const description = describe(r);
  const e = escapeHtml;
  const meta = [minutesText(r.minutes), `${r.servings} serving${r.servings === 1 ? '' : 's'}`, r.cuisine ? cap(r.cuisine) : '']
    .filter(Boolean)
    .join(' · ');
  const head = [
    `<meta name="description" content="${e(description)}">`,
    `<link rel="canonical" href="${e(url)}">`,
    `<meta property="og:type" content="article">`,
    `<meta property="og:site_name" content="FridgeChef">`,
    `<meta property="og:title" content="${e(r.title)}">`,
    `<meta property="og:description" content="${e(description)}">`,
    `<meta property="og:url" content="${e(url)}">`,
    ...(r.image ? [`<meta property="og:image" content="${e(r.image)}">`] : []),
    `<meta name="twitter:card" content="${r.image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${e(r.title)}">`,
    `<meta name="twitter:description" content="${e(description)}">`,
    ...(r.image ? [`<meta name="twitter:image" content="${e(r.image)}">`] : []),
    `<script type="application/ld+json">${jsonForScript(recipeJsonLd(r, origin))}</script>`,
  ].join('\n');
  const ingredients = r.ingredients
    .map(
      (i) =>
        `<li>${i.amount ? `<span class="amt">${e(i.amount)}</span> ` : ''}${e(i.name)}${i.optional ? ' <span class="opt">optional</span>' : ''}</li>`,
    )
    .join('\n');
  const steps = r.steps.map((s) => `<li>${e(s)}</li>`).join('\n');
  const nutrition = r.nutrition
    ? `<p class="nut">Per serving ≈ ${r.nutrition.kcal} kcal · ${r.nutrition.protein} g protein · ${r.nutrition.carbs} g carbs · ${r.nutrition.fat} g fat</p>`
    : '';
  const body = `<header class="top">
<a class="brand" href="/">🥕 FridgeChef</a>
<a class="btn small" href="${e(app)}">Open in the app</a>
</header>
<main>
<article>
<h1>${e(r.title)}</h1>
<p class="meta">${e(meta)}</p>
${r.image ? `<img class="hero" src="${e(r.image)}" alt="${e(r.title)}" loading="eager">` : ''}
<div class="cta">
<p><strong>Cook this with what's in your fridge.</strong> FridgeChef checks this recipe against your food, scales it, suggests swaps, and walks you through it step by step. Free on the web and your phone.</p>
<a class="btn" href="${e(app)}">Get FridgeChef · Open this recipe</a>
</div>
<div class="cols">
<section class="card">
<h2>Ingredients</h2>
<ul class="ing">
${ingredients}
</ul>
${nutrition}
</section>
<section class="card">
<h2>${r.kind === 'assembly' ? 'How' : 'Steps'}</h2>
<ol class="steps">
${steps}
</ol>
</section>
</div>
</article>
</main>
<footer>From the FridgeChef recipe bank. <a href="${e(app)}">Open in FridgeChef</a> · <a href="fridgechef://recipe/${e(encodeURIComponent(r.id))}">Open in the phone app</a></footer>`;
  return shell({ title, head, body });
}

export function renderNotFoundPage(): string {
  return shell({
    title: 'Recipe not found · FridgeChef',
    head: '<meta name="robots" content="noindex">',
    body: `<header class="top"><a class="brand" href="/">🥕 FridgeChef</a></header>
<main class="center">
<h1>Recipe not found</h1>
<p class="meta">This recipe may have been removed, or the link is incomplete.</p>
<p><a class="btn" href="/">Find something to cook in FridgeChef</a></p>
</main>`,
  });
}

export function renderErrorPage(): string {
  return shell({
    title: 'FridgeChef',
    head: '<meta name="robots" content="noindex">',
    body: `<main class="center"><h1>Something went wrong</h1><p class="meta">Please try again in a minute.</p><p><a class="btn" href="/">Open FridgeChef</a></p></main>`,
  });
}

// ---------------------------------------------------------------------------
// Sitemap and robots.txt

export interface SitemapEntry {
  id: string;
  updatedAt?: string;
}

export function renderSitemap(entries: SitemapEntry[], origin: string): string {
  const urls = entries
    .filter((x) => BANK_ID.test(x.id))
    .map((x) => {
      const day = x.updatedAt && /^\d{4}-\d{2}-\d{2}/.test(x.updatedAt) ? x.updatedAt.slice(0, 10) : '';
      return `<url><loc>${escapeXml(publicRecipeUrl(origin, x.id))}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`;
    });
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`;
}

export function renderRobots(origin: string): string {
  return `User-agent: *
Allow: /r/
Disallow: /api/
Disallow: /admin

Sitemap: ${origin}/sitemap.xml
`;
}

// ---------------------------------------------------------------------------
// Reading the bank

export class BankUnavailable extends Error {}

function supabase(env: Env): { url: string; key: string } {
  const url = (env.SUPABASE_URL ?? env.EXPO_PUBLIC_SUPABASE_URL)?.replace(/\/$/, '');
  const key = env.SUPABASE_ANON_KEY ?? env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) throw new BankUnavailable('SUPABASE_URL / SUPABASE_ANON_KEY are not set');
  return { url, key };
}

async function getRows(env: Env, doFetch: typeof fetch, query: string): Promise<Record<string, unknown>[]> {
  const { url, key } = supabase(env);
  let res: Response;
  try {
    // The key goes only in `apikey`, which works for legacy anon keys and the newer sb_publishable_ keys.
    res = await doFetch(`${url}/rest/v1/recipe_bank?${query}`, { headers: { apikey: key, accept: 'application/json' }, signal: AbortSignal.timeout(8_000) });
  } catch (err) {
    throw new BankUnavailable(err instanceof Error ? err.message : String(err));
  }
  if (!res.ok) throw new BankUnavailable(`recipe_bank read failed (${res.status})`);
  const rows = (await res.json()) as unknown;
  return Array.isArray(rows) ? rows : [];
}

/** A published bank recipe, or undefined when there's no such (usable) recipe. */
export async function fetchPublicRecipe(id: string, env: Env, doFetch: typeof fetch = fetch): Promise<PublicRecipe | undefined> {
  if (!BANK_ID.test(id)) return undefined;
  const rows = await getRows(env, doFetch, `select=id,recipe,updated_at&status=eq.published&id=eq.${encodeURIComponent(id)}&limit=1`);
  return rows[0] ? parsePublicRecipe(rows[0]) : undefined;
}

/** Every published recipe id, a page at a time (Supabase returns at most 1,000 rows per request). */
export async function fetchSitemapEntries(env: Env, doFetch: typeof fetch = fetch, page = 1000): Promise<SitemapEntry[]> {
  const out: SitemapEntry[] = [];
  for (let offset = 0; offset < 50_000; offset += page) {
    const rows = await getRows(env, doFetch, `select=id,updated_at&status=eq.published&order=id.asc&limit=${page}&offset=${offset}`);
    for (const r of rows) if (typeof r.id === 'string') out.push({ id: r.id, updatedAt: typeof r.updated_at === 'string' ? r.updated_at : undefined });
    if (rows.length < page) break;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Routing

export interface ShareResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const HTML = 'text/html; charset=utf-8';
// Browsers keep a page 10 minutes; Netlify's CDN keeps it a day and serves a stale
// copy for a week while it refreshes. A new deploy clears the CDN cache.
const CACHE_OK = { 'cache-control': 'public, max-age=600', 'netlify-cdn-cache-control': 'public, durable, s-maxage=86400, stale-while-revalidate=604800' };
const CACHE_MISS = { 'cache-control': 'public, max-age=60', 'netlify-cdn-cache-control': 'public, durable, s-maxage=600' };
const NO_STORE = { 'cache-control': 'no-store' };

/** Answer a GET for /r/<id>, /sitemap.xml or /robots.txt. `origin` is the site's address, no trailing slash. */
export async function handleSharePath(pathname: string, origin: string, env: Env, doFetch: typeof fetch = fetch): Promise<ShareResponse> {
  try {
    if (pathname === '/robots.txt') {
      return { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8', ...CACHE_OK }, body: renderRobots(origin) };
    }
    if (pathname === '/sitemap.xml') {
      const entries = await fetchSitemapEntries(env, doFetch);
      return { status: 200, headers: { 'content-type': 'application/xml; charset=utf-8', ...CACHE_OK }, body: renderSitemap(entries, origin) };
    }
    const m = /^\/r\/([^/]+)\/?$/.exec(pathname);
    let id = '';
    try {
      id = m ? decodeURIComponent(m[1]).toLowerCase() : '';
    } catch {
      id = '';
    }
    const recipe = id ? await fetchPublicRecipe(id, env, doFetch) : undefined;
    if (!recipe) return { status: 404, headers: { 'content-type': HTML, ...CACHE_MISS }, body: renderNotFoundPage() };
    return { status: 200, headers: { 'content-type': HTML, ...CACHE_OK }, body: renderRecipePage(recipe, origin) };
  } catch (err) {
    console.error('share page:', err instanceof Error ? err.message : err);
    return { status: 503, headers: { 'content-type': HTML, ...NO_STORE, 'retry-after': '60' }, body: renderErrorPage() };
  }
}
