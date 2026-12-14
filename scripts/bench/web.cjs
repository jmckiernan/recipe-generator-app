// Times the web build in headless Chromium: Tonight's first load and the week plan.
//
//   npx expo export -p web --output-dir /tmp/dist   (with EXPO_PUBLIC_SUPABASE_URL set)
//   node scripts/bench/web.cjs /tmp/dist recipe-bank/published.json [label]
//
// Serves the export with the cross-origin isolation headers wa-sqlite needs (COOP
// same-origin, COEP require-corp) and answers the app's Supabase calls itself: the
// recipe bank from the saved published rows, everything else empty. Nothing is sent
// to Supabase. Adds a fridge through "Import a list", waits for the bank to download,
// then measures. Also checks for page errors at 420px and 1300px wide.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const [dist, bankPath, label = path.basename(dist)] = process.argv.slice(2);
const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8')).sort((a, b) =>
  a.updated_at === b.updated_at ? a.id.localeCompare(b.id) : a.updated_at.localeCompare(b.updated_at),
);

const FRIDGE = `Fridge
2 chicken breasts, use by tomorrow
ground beef
salmon
bacon
sausage
12 eggs
cheddar cheese
parmesan
milk
greek yogurt
butter
heavy cream
spinach, use soon
broccoli
3 bell peppers
3 red onions
4 potatoes
sweet potato
carrots
4 tomatoes
cucumber
zucchini
mushrooms
avocado
lemon
cilantro

Pantry
rice
penne pasta
flour tortillas
black beans
coconut milk
chickpeas

Freezer
shrimp`;

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };
function serve() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split('?')[0]);
    let file = path.join(dist, url);
    if (!file.startsWith(path.resolve(dist))) file = path.join(dist, 'index.html');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = fs.existsSync(file + '.html') ? file + '.html' : path.join(dist, 'index.html');
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((r) => server.listen(0, () => r(server)));
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Cross-Origin-Resource-Policy': 'cross-origin' };
let bankDone = 0;
async function supabase(route) {
  const req = route.request();
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
  const u = new URL(req.url());
  if (u.pathname.endsWith('/rest/v1/recipe_bank')) {
    const since = (u.searchParams.get('updated_at') ?? 'gt.').slice(3);
    const limit = Number(u.searchParams.get('limit') ?? 1000);
    const rows = bank.filter((r) => r.updated_at > since).slice(0, limit);
    if (rows.length < limit) bankDone = Date.now();
    return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: JSON.stringify(rows) });
  }
  return route.fulfill({ status: 200, headers: { ...CORS, 'Content-Type': 'application/json' }, body: '[]' });
}

(async () => {
  const server = await serve();
  const base = `http://localhost:${server.address().port}`;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 900 } });
  await ctx.route('**/*.supabase.co/**', supabase);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(`1300px: ${e.message}`));

  // Food first (a fresh start on Tonight would open the setup).
  await page.goto(`${base}/import-list`);
  await page.getByPlaceholder(/^Fridge/).fill(FRIDGE);
  await page.getByText('Read my list', { exact: true }).click();
  await page.getByText(/^Import \d+ items?$/).click();
  await page.waitForURL((u) => !u.pathname.includes('import-list'), { timeout: 30_000 }).catch(() => {});
  // The bank downloads in the background on start.
  for (let i = 0; i < 120 && !bankDone; i++) await page.waitForTimeout(500);
  await page.waitForTimeout(3000);

  // Tonight: from navigation to the "N ideas" count, with the bank already on the device.
  let t0 = Date.now();
  await page.goto(`${base}/`);
  await page.getByText(/^\d+ ideas?$/).first().waitFor({ timeout: 300_000 });
  const tonightMs = Date.now() - t0;
  const ideas = await page.getByText(/^\d+ ideas?$/).first().textContent();

  // Week plan: tap "Plan my week" → 7 nights shown.
  await page.goto(`${base}/plan`);
  await page.getByText('Plan my week', { exact: true }).waitFor({ timeout: 300_000 });
  t0 = Date.now();
  // A frozen page can't answer clicks; don't let Playwright's click wait on it.
  await page.getByText('Plan my week', { exact: true }).click({ noWaitAfter: true });
  const afterTap = Date.now() - t0;
  await page.waitForFunction(() => [...document.querySelectorAll('div')].filter((d) => d.textContent === 'Swap').length >= 7, null, { timeout: 600_000, polling: 50 });
  const planMs = Date.now() - t0;

  // Re-open the plan screen with a saved plan: tab load to 7 nights.
  t0 = Date.now();
  await page.goto(`${base}/plan`);
  await page.waitForFunction(() => [...document.querySelectorAll('div')].filter((d) => d.textContent === 'Swap').length >= 7, null, { timeout: 600_000, polling: 50 });
  const reopenMs = Date.now() - t0;

  // Both widths, with the food and the plan in place: no page errors on the main tabs.
  for (const route of ['/plan', '/fridge', '/']) {
    await page.goto(`${base}${route}`);
    await page.waitForTimeout(3000);
  }
  await page.screenshot({ path: `/tmp/${label}-tonight-1300.png` });
  await page.setViewportSize({ width: 420, height: 860 });
  page.removeAllListeners('pageerror');
  page.on('pageerror', (e) => errors.push(`420px: ${e.message}`));
  for (const route of ['/', '/fridge', '/plan']) {
    await page.goto(`${base}${route}`);
    await page.waitForTimeout(3000);
  }
  await page.screenshot({ path: `/tmp/${label}-plan-420.png` });

  console.log(JSON.stringify({ label, ideas, tonightMs, planTapReturnedMs: afterTap, planMs, reopenMs, errors }, null, 1));
  await browser.close();
  server.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
