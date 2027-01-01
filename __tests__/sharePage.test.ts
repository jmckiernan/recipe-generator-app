// server/share.ts: public recipe pages, sitemap and robots.txt.

import {
  escapeHtml,
  fetchSitemapEntries,
  handleSharePath,
  jsonForScript,
  parsePublicRecipe,
  recipeJsonLd,
  renderRecipePage,
  renderSitemap,
  type PublicRecipe,
} from '../server/share';
import { shareLangFrom } from '../server/shareText';

const ORIGIN = 'https://fridgechef.example';
const env = { SUPABASE_URL: 'https://proj.supabase.co/', SUPABASE_ANON_KEY: 'anon-key' };

const row = (over: Record<string, unknown> = {}) => ({
  id: 'spaghetti-bolognese',
  updated_at: '2026-11-02T10:00:00.000Z',
  recipe: {
    id: 'spaghetti-bolognese',
    title: 'Spaghetti bolognese',
    kind: 'recipe',
    minutes: 60,
    activeMinutes: 25,
    servings: 4,
    cuisine: 'italian',
    tags: ['dinner', 'pasta'],
    ingredients: [
      { name: 'ground beef', use: 'all', amount: '1 lb' },
      { name: 'spaghetti', use: 'all', amount: '12 oz' },
      { name: 'basil', use: 'some', optional: true },
    ],
    steps: ['Brown the beef.', 'Simmer the sauce.', 'Toss with pasta.'],
    nutrition: { kcal: 700, protein: 38, carbs: 86, fat: 22 },
    ...over,
  },
});

const recipe = (over: Record<string, unknown> = {}) => parsePublicRecipe(row(over)) as PublicRecipe;

/** Fake Supabase REST: answers recipe_bank reads from a list of rows. */
function fakeSupabase(rows: ReturnType<typeof row>[], opts: { status?: number } = {}) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const f = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> });
    if (opts.status) return new Response('nope', { status: opts.status });
    const q = new URL(url).searchParams;
    let out = rows;
    const id = q.get('id');
    if (id) out = out.filter((r) => `eq.${r.id}` === id);
    const offset = Number(q.get('offset') ?? 0);
    const limit = Number(q.get('limit') ?? 1000);
    out = out.slice(offset, offset + limit);
    return Response.json(out.map((r) => (q.get('select') === 'id,updated_at' ? { id: r.id, updated_at: r.updated_at } : r)));
  }) as unknown as typeof fetch;
  return { f, calls };
}

describe('escaping', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml(`<b>"Tom's" & Jerry</b>`)).toBe('&lt;b&gt;&quot;Tom&#39;s&quot; &amp; Jerry&lt;/b&gt;');
  });

  it('keeps JSON-LD inside its script tag and still valid JSON', () => {
    const nasty = { name: '</script><script>alert(1)</script><!-- & \u2028' };
    const out = jsonForScript(nasty);
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(out)).toEqual(nasty);
  });

  it('escapes recipe text everywhere on the page', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = renderRecipePage(
      recipe({
        title: `Pie </script><script>alert("t")</script> ${evil}`,
        cuisine: evil,
        ingredients: [{ name: evil, use: 'all', amount: '"1" <cup>' }],
        steps: [`Step ${evil}`],
      }),
      ORIGIN,
    );
    expect(html).not.toContain(evil);
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('&quot;1&quot; &lt;cup&gt;');
    // Exactly one script element: the JSON-LD.
    expect(html.match(/<script/g)).toHaveLength(1);
    expect(html.match(/<\/script>/g)).toHaveLength(1);
    const ld = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1];
    expect(JSON.parse(ld).name).toContain('</script>');
  });
});

describe('recipe page', () => {
  const html = renderRecipePage(recipe(), ORIGIN);

  it('shows the recipe', () => {
    expect(html).toContain('<h1>Spaghetti bolognese</h1>');
    expect(html).toContain('1 hr · 4 servings · Italian');
    expect(html).toContain('<span class="amt">1 lb</span> ground beef');
    expect(html).toContain('basil <span class="opt">optional</span>');
    expect(html).toContain('<li>Simmer the sauce.</li>');
    expect(html).toContain('700 kcal');
  });

  it('follows the browser into dark mode', () => {
    expect(html).toContain('<meta name="color-scheme" content="light dark">');
    expect(html).toMatch(/@media\(prefers-color-scheme:dark\)\{:root\{--bg:#121513;/);
  });

  it('links to the in-app recipe page', () => {
    expect(html).toContain(`href="${ORIGIN}/recipe/spaghetti-bolognese"`);
    expect(html).toContain('Get Already Dinner');
  });

  it('has canonical, Open Graph and Twitter tags', () => {
    expect(html).toContain(`<link rel="canonical" href="${ORIGIN}/r/spaghetti-bolognese">`);
    expect(html).toContain('<meta property="og:title" content="Spaghetti bolognese">');
    expect(html).toContain(`<meta property="og:url" content="${ORIGIN}/r/spaghetti-bolognese">`);
    expect(html).toContain('<meta name="twitter:card" content="summary">');
    expect(html).not.toContain('og:image');
    expect(html).toMatch(/<meta name="description" content="Italian recipe ready in 1 hr, serves 4\. With ground beef, spaghetti\.">/);
  });

  it('shows a photo when the row has one (https only)', () => {
    const withPhoto = renderRecipePage(recipe({ image: 'https://cdn.example/p.jpg' }), ORIGIN);
    expect(withPhoto).toContain('<img class="hero" src="https://cdn.example/p.jpg"');
    expect(withPhoto).toContain('<meta property="og:image" content="https://cdn.example/p.jpg">');
    expect(withPhoto).toContain('summary_large_image');
    expect(recipe({ image: 'javascript:alert(1)' }).image).toBeUndefined();
    expect(recipe({ image: 'http://insecure.example/p.jpg' }).image).toBeUndefined();
  });

  it('describes the recipe as schema.org Recipe JSON-LD', () => {
    const ld = recipeJsonLd(recipe(), ORIGIN);
    expect(ld).toMatchObject({
      '@context': 'https://schema.org',
      '@type': 'Recipe',
      name: 'Spaghetti bolognese',
      totalTime: 'PT1H',
      prepTime: 'PT25M',
      recipeYield: '4 servings',
      recipeCuisine: 'Italian',
      recipeIngredient: ['1 lb ground beef', '12 oz spaghetti', 'basil (optional)'],
      nutrition: { '@type': 'NutritionInformation', calories: '700 calories' },
    });
    expect((ld.recipeInstructions as unknown[])[1]).toEqual({ '@type': 'HowToStep', position: 2, text: 'Simmer the sauce.' });
    expect(recipeJsonLd(recipe({ minutes: 95 }), ORIGIN).totalTime).toBe('PT1H35M');
  });

  it('rejects rows it cannot show', () => {
    expect(parsePublicRecipe(row({ steps: [] }))).toBeUndefined();
    expect(parsePublicRecipe(row({ ingredients: [] }))).toBeUndefined();
    expect(parsePublicRecipe({ ...row(), id: 'Bad Id' })).toBeUndefined();
    expect(parsePublicRecipe({ id: 'x-y', recipe: null })).toBeUndefined();
  });
});

describe('routing', () => {
  it('serves a published recipe with cache headers, reading Supabase with the anon key', async () => {
    const { f, calls } = fakeSupabase([row()]);
    const res = await handleSharePath('/r/spaghetti-bolognese', ORIGIN, env, f);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/html/);
    expect(res.headers['cache-control']).toMatch(/public, max-age=\d+/);
    expect(res.headers['netlify-cdn-cache-control']).toMatch(/s-maxage=\d+/);
    expect(res.body).toContain('<h1>Spaghetti bolognese</h1>');
    expect(calls[0].url).toMatch(/^https:\/\/proj\.supabase\.co\/rest\/v1\/recipe_bank\?/);
    expect(calls[0].url).toContain('status=eq.published');
    expect(calls[0].url).toContain('id=eq.spaghetti-bolognese');
    expect(calls[0].headers.apikey).toBe('anon-key');
  });

  it('gives a 404 page for unknown, unpublished or malformed ids without querying bad ones', async () => {
    const { f, calls } = fakeSupabase([row()]);
    for (const p of ['/r/no-such-dish', '/r/%3Cscript%3E', '/r/a', '/r/%E0%A4%A', '/r/x/y']) {
      const res = await handleSharePath(p, ORIGIN, env, f);
      expect(res.status).toBe(404);
      expect(res.body).toContain('Recipe not found');
      expect(res.body).toContain('noindex');
    }
    expect(calls).toHaveLength(1);
  });

  it('gives a 503, not cached, when Supabase is down or not set up', async () => {
    const down = await handleSharePath('/r/spaghetti-bolognese', ORIGIN, env, fakeSupabase([], { status: 500 }).f);
    expect(down.status).toBe(503);
    expect(down.headers['cache-control']).toBe('no-store');
    const unset = await handleSharePath('/r/spaghetti-bolognese', ORIGIN, {}, fakeSupabase([row()]).f);
    expect(unset.status).toBe(503);
  });

  it('serves robots.txt pointing at the sitemap', async () => {
    const res = await handleSharePath('/robots.txt', ORIGIN, env, fakeSupabase([]).f);
    expect(res.headers['content-type']).toMatch(/text\/plain/);
    expect(res.body).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(res.body).toContain('Disallow: /api/');
  });
});

describe('sitemap', () => {
  it('lists every published recipe page, a page of rows at a time', async () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ ...row(), id: `dish-${i}` }));
    const { f, calls } = fakeSupabase(rows);
    const entries = await fetchSitemapEntries(env, f, 2);
    expect(entries.map((e) => e.id)).toEqual(['dish-0', 'dish-1', 'dish-2', 'dish-3', 'dish-4']);
    expect(calls).toHaveLength(3);
    expect(calls.every((c) => c.url.includes('status=eq.published'))).toBe(true);
  });

  it('writes valid sitemap XML with escaped locations and lastmod dates', () => {
    const xml = renderSitemap(
      [
        { id: 'spaghetti-bolognese', updatedAt: '2026-11-02T10:00:00Z' },
        { id: 'tacos', updatedAt: undefined },
        { id: 'Not<Valid>', updatedAt: '2026-01-01' },
      ],
      ORIGIN,
    );
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');
    expect(xml).toContain(`<url><loc>${ORIGIN}/r/spaghetti-bolognese</loc><lastmod>2026-11-02</lastmod></url>`);
    expect(xml).toContain(`<url><loc>${ORIGIN}/r/tacos</loc></url>`);
    expect(xml).not.toContain('Valid');
  });

  it('is served as XML', async () => {
    const res = await handleSharePath('/sitemap.xml', ORIGIN, env, fakeSupabase([row()]).f);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/xml/);
    expect(res.body).toContain(`${ORIGIN}/r/spaghetti-bolognese`);
  });
});

describe('language', () => {
  it('picks Spanish when the first preferred language is Spanish', () => {
    expect(shareLangFrom('es-MX,es;q=0.9,en;q=0.8')).toBe('es');
    expect(shareLangFrom('es')).toBe('es');
    expect(shareLangFrom('es-419')).toBe('es');
    expect(shareLangFrom('en;q=0.5, es')).toBe('es');
    expect(shareLangFrom('en-US,en;q=0.9,es;q=0.8')).toBe('en');
    expect(shareLangFrom('fr-FR, es;q=0.9')).toBe('en');
    expect(shareLangFrom('est')).toBe('en');
    expect(shareLangFrom('')).toBe('en');
    expect(shareLangFrom(null)).toBe('en');
    expect(shareLangFrom(undefined)).toBe('en');
  });

  it('renders the page in Spanish, keeping the recipe itself in English', () => {
    const es = renderRecipePage(recipe(), ORIGIN, 'es');
    expect(es).toContain('<html lang="es">');
    expect(es).toContain('<h1>Spaghetti bolognese</h1>');
    expect(es).toContain('1 h · 4 porciones · Italian');
    expect(es).toContain('<span class="amt">1 lb</span> ground beef');
    expect(es).toContain('basil <span class="opt">opcional</span>');
    expect(es).toContain('<li>Simmer the sauce.</li>');
    expect(es).toContain('<h2>Ingredientes</h2>');
    expect(es).toContain('<h2>Pasos</h2>');
    expect(es).toContain('Por porción ≈ 700 kcal · 38 g de proteína');
    expect(es).toContain('Descarga Already Dinner · Abre esta receta');
    expect(es).toContain('Abrir en la app');
    expect(es).toMatch(/<meta name="description" content="Receta \(Italian\) lista en 1 h, rinde 4 porciones\. Con ground beef, spaghetti\.">/);
    expect(es).not.toMatch(/Get Already Dinner|Ingredients|Per serving/);
    // Search engines get the English structured data either way.
    const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(es)![1]);
    expect(ld.recipeYield).toBe('4 servings');
    expect(ld.description).toMatch(/^Italian recipe ready in 1 hr/);
  });

  it('keeps English pages in English', () => {
    const en = renderRecipePage(recipe(), ORIGIN);
    expect(en).toContain('<html lang="en">');
    expect(en).toContain('<h2>Ingredients</h2>');
    expect(en).toContain('Per serving ≈ 700 kcal · 38 g protein · 86 g carbs · 22 g fat');
    expect(en).not.toMatch(/Ingredientes|porciones/);
  });

  it('answers in the language of the Accept-Language header, varying caches on it', async () => {
    const { f } = fakeSupabase([row()]);
    const es = await handleSharePath('/r/spaghetti-bolognese', ORIGIN, env, f, 'es-MX,es;q=0.9');
    expect(es.status).toBe(200);
    expect(es.body).toContain('<html lang="es">');
    expect(es.headers.vary).toBe('Accept-Language');
    expect(es.headers['netlify-cdn-cache-control']).toMatch(/s-maxage=\d+/);
    const en = await handleSharePath('/r/spaghetti-bolognese', ORIGIN, env, f, 'en-US');
    expect(en.body).toContain('<html lang="en">');
    expect(en.headers.vary).toBe('Accept-Language');
    const none = await handleSharePath('/r/spaghetti-bolognese', ORIGIN, env, f);
    expect(none.body).toContain('<html lang="en">');

    const missing = await handleSharePath('/r/no-such-dish', ORIGIN, env, f, 'es');
    expect(missing.status).toBe(404);
    expect(missing.body).toContain('<html lang="es">');
    expect(missing.body).toContain('Receta no encontrada');
    expect(missing.headers.vary).toBe('Accept-Language');

    const down = await handleSharePath('/r/spaghetti-bolognese', ORIGIN, env, fakeSupabase([], { status: 500 }).f, 'es');
    expect(down.status).toBe(503);
    expect(down.body).toContain('Algo salió mal');
    expect(down.headers['cache-control']).toBe('no-store');
  });

  it('does not vary robots.txt or the sitemap, which have no words to translate', async () => {
    const robots = await handleSharePath('/robots.txt', ORIGIN, env, fakeSupabase([]).f, 'es');
    expect(robots.headers.vary).toBeUndefined();
    const sitemap = await handleSharePath('/sitemap.xml', ORIGIN, env, fakeSupabase([row()]).f, 'es');
    expect(sitemap.headers.vary).toBeUndefined();
  });
});
