// What PostHog receives from the web app never carries text people typed or pasted, or the
// household invite code: not in page views ($current_url, $referrer, $session_entry_url,
// $prev_pageview_pathname, $initial_… in $set_once), not in session replay's page
// addresses, and not in the network requests replay records.
//
// The e2e build runs with analytics off (no PostHog key), so this test doesn't use the app's
// build: it bundles the app's real web client (src/lib/analytics/client.web.ts) with the
// installed posthog-js, starts it on a page served here, and answers PostHog's endpoints
// (config, flags, the replay recorder script, event ingestion) itself, keeping every request
// so it can be searched for the typed text. Nothing reaches the internet.

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';
import { expect, test, type Request } from '@playwright/test';

const ROOT = resolve(__dirname, '../..');
const SITE = 'https://fridgechef.e2e.test';
const POSTHOG = 'https://ph.e2e.test';

// What someone typed or pasted, and an invite code, in every form a URL can carry them.
const SEARCH = 'gluten free brownies';
const RESTAURANT = 'Olive Garden';
const PASTED = 'https://www.allrecipes.com/recipe/12345/secret-sauce/';
const CODE = 'ZX81QK';
const SECRETS = [SEARCH, 'gluten+free', 'gluten%20free', 'brownies', RESTAURANT, 'Olive+Garden', 'Olive%20Garden', 'allrecipes', 'secret-sauce', CODE];

let bundle = '';

// posthog-js drops everything from a browser that looks automated (a headless user agent,
// navigator.webdriver, userAgentData): look like a person's phone, as the real thing would.
test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36' });

test.beforeAll(async () => {
  const entry = `
    import { createClient } from ${JSON.stringify(join(ROOT, 'src/lib/analytics/client.web.ts'))};
    window.__startAnalytics = () => {
      window.__analytics = createClient({ key: 'phc_e2e', host: ${JSON.stringify(POSTHOG)}, allow: () => true });
    };
  `;
  const out = await build({
    stdin: { contents: entry, resolveDir: ROOT, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    target: 'es2020',
    logLevel: 'silent',
  });
  bundle = out.outputFiles[0].text;
});

/** A request body as text: posthog-js sends gzip, base64 or plain JSON, as form data or not. */
function bodyText(req: Request): string {
  const raw = req.postDataBuffer();
  if (!raw?.length) return '';
  try {
    return gunzipSync(raw).toString('utf8');
  } catch {}
  const text = raw.toString('utf8');
  const data = new URLSearchParams(text).get('data');
  if (data) {
    try {
      return Buffer.from(data, 'base64').toString('utf8');
    } catch {}
  }
  return text;
}

/**
 * rrweb events can carry gzip-compressed strings (posthog-js compress_events); open them so
 * the search covers what replay would show.
 */
function expandCompressed(text: string): string {
  try {
    const found: string[] = [];
    const walk = (v: unknown) => {
      if (typeof v === 'string' && v.charCodeAt(0) === 0x1f && v.charCodeAt(1) === 0x8b) {
        try {
          found.push(gunzipSync(Buffer.from(v, 'latin1')).toString('utf8'));
        } catch {}
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(JSON.parse(text));
    return [text, ...found].join('\n');
  } catch {
    return text;
  }
}

test('PostHog never receives typed text, pasted links or the invite code', async ({ page }) => {
  const sent: { url: string; body: string }[] = [];

  await page.addInitScript(() => {
    Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
    Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
  });
  await page.route(`${POSTHOG}/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/config')) {
      return route.fulfill({
        json: {
          token: 'phc_e2e',
          sessionRecording: { endpoint: '/s/' },
          capturePerformance: { network_timing: true, web_vitals: false },
          heatmaps: true,
          autocapture_opt_out: false,
          supportedCompression: ['gzip', 'gzip-js'],
        },
      });
    }
    if (url.pathname.endsWith('/config.js')) return route.fulfill({ contentType: 'text/javascript', body: '' });
    // The installed posthog-js's own extension scripts (the replay recorder, dead clicks).
    if (url.pathname.startsWith('/static/')) {
      const file = join(ROOT, 'node_modules/posthog-js/dist', url.pathname.split('/').pop()!);
      return route.fulfill({ contentType: 'text/javascript', body: existsSync(file) ? readFileSync(file, 'utf8') : '' });
    }
    if (url.pathname.startsWith('/flags')) {
      sent.push({ url: req.url(), body: bodyText(req) });
      return route.fulfill({ json: { flags: {}, errorsWhileComputingFlags: false, sessionRecording: { endpoint: '/s/' } } });
    }
    sent.push({ url: req.url(), body: expandCompressed(bodyText(req)) });
    return route.fulfill({ json: { status: 1 } });
  });

  // The app's own pages and functions, served here. The page makes a request carrying a pasted
  // link (like the import screen does), which replay's network capture sees.
  await page.route(`${SITE}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true } });
    return route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html><head><title>Already Dinner</title></head><body>
        <main><h1>Recipes</h1><button id="b">Search</button><a href="/i/${CODE}">invite</a></main>
        <script>${bundle.replace(/<\/script/gi, '<\\/script')}</script>
        <script>window.__startAnalytics()</script>
      </body></html>`,
    });
  });

  // Arrive from a search engine, on a search's results, then move around the app like a
  // person would: an invite link, a copycat link, a pasted import link.
  await page.goto(`${SITE}/collections?q=${encodeURIComponent(SEARCH)}&gear=air-fryer#${encodeURIComponent(SEARCH)}`, {
    referer: `https://www.google.com/search?q=${encodeURIComponent(SEARCH)}`,
  });
  await page.evaluate(
    async ({ code, restaurant, pasted }) => {
      const go = (path: string) => {
        history.pushState({}, '', path);
        return new Promise((r) => setTimeout(r, 300));
      };
      await go(`/i/${code}`);
      // Signing in sends the person's first page and referrer ($set_once).
      (window as unknown as { __analytics: { identify(id: string): void } }).__analytics.identify('00000000-0000-4000-8000-0000000000e2');
      await go(`/?ask=${encodeURIComponent(`Cheaper home versions from ${restaurant}`)}&buy=3&meal=dessert`);
      await go(`/import?url=${encodeURIComponent(pasted)}`);
      await fetch(`/api/import?url=${encodeURIComponent(pasted)}`);
      document.getElementById('b')!.click();
      await go('/scan?mode=photo');
    },
    { code: CODE, restaurant: RESTAURANT, pasted: PASTED },
  );

  // Let posthog-js flush its queues: events, and replay's snapshots.
  await expect
    .poll(() => sent.filter((s) => s.body.includes('$snapshot')).length, { timeout: 20_000, message: 'session replay sent snapshots' })
    .toBeGreaterThan(0);
  await expect
    .poll(() => sent.some((s) => s.body.includes('/scan?mode=photo')), { timeout: 20_000, message: 'the last page view arrived' })
    .toBe(true);
  await page.waitForTimeout(1500);

  const all = sent.map((s) => `${s.url}\n${s.body}`).join('\n');
  // Events arrived, with the pages scrubbed rather than dropped…
  expect(all).toContain('$pageview');
  expect(all).toContain('$identify');
  expect(all).toContain('$initial_current_url');
  expect(all).toContain(`${SITE}/collections`);
  expect(all).toContain(`${SITE}/i/[code]`);
  expect(all).toContain(`${SITE}/?buy=3&meal=dessert`);
  expect(all).toContain(`${SITE}/import`);
  expect(all).toContain('https://www.google.com');
  // …replay's network capture saw the request, without its query…
  expect(all).toContain(`${SITE}/api/import`);
  // …and nothing typed, pasted or private left the browser.
  for (const secret of SECRETS) expect(all, `PostHog received "${secret}"`).not.toContain(secret);
});
