// The shared fixture every e2e test uses.
//
// - Each test gets its own namespace in the fake backend (x-e2e-ns header), so tests
//   run in parallel without seeing each other's users, households or settings.
// - Nothing leaves the machine: requests to anything but the local fakes are answered
//   here (images, external links) and recorded; the live Supabase project is refused.
// - Every page is watched for uncaught errors, unhandled promise rejections, console
//   errors and warnings, and failed requests. A test that produces one fails, unless
//   it's on KNOWN_NOISE (each entry names the finding it belongs to) or the test
//   allowed it because it provokes that error on purpose.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { test as base, expect, type BrowserContext, type Page } from '@playwright/test';
import { translate, type Lang, type TKey, type TParams } from '../../src/i18n/core';
import { App } from './app';
import { Control, WEB } from './control';

export { expect };
export type T = (key: TKey, params?: TParams) => string;

/** Messages the app produces that are known, open findings, each naming its finding. Keep this short (empty now). */
export const KNOWN_NOISE: { re: RegExp; finding: string }[] = [];

const LIVE_SUPABASE = 'zmniyjspojmgrxslxxsp';

const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** Open Food Facts answers for the barcodes the tests scan. */
export const OFF_PRODUCTS: Record<string, unknown> = {
  '0123456789012': { status: 1, product: { product_name: 'Greek Yogurt Plain', brands: 'E2E Dairy', quantity: '32 oz', categories_tags: ['en:dairies', 'en:yogurts'] } },
  '0000000000017': { status: 1, product: { product_name: 'Peanut Butter Crunchy', brands: 'E2E', quantity: '16 oz', allergens_tags: ['en:peanuts'] } },
};

export interface Watch {
  problems: string[];
  /** Requests to other hosts, answered by the fixture (url). */
  external: string[];
  /**
   * Dialogs shown, "type: message": the app's own yes/no dialog (components/ConfirmHost) as
   * "confirm: <title>\n\n<message>", and any browser window.alert/confirm/prompt.
   */
  dialogs: string[];
  /** How to answer the next dialogs. 'leave' leaves the app's dialog open for the test to answer. */
  dialogAnswer: 'accept' | 'dismiss' | 'leave';
  allowed: RegExp[];
}

type Fixtures = {
  ns: string;
  lang: Lang;
  t: T;
  wide: boolean;
  control: Control;
  watch: Watch;
  /** Don't fail the test for messages matching this; say why at the call site. */
  allow: (re: RegExp) => void;
  app: App;
  /** Another phone or browser in the same fake world (same namespace), set up and watched like the first. */
  newDevice: (opts?: { wide?: boolean }) => Promise<App>;
};

function describeConsole(type: string, text: string, url?: string) {
  return `console.${type}: ${text}${url ? ` (${url})` : ''}`;
}

export function watchPage(page: Page, w: Watch) {
  page.on('pageerror', (e) => w.problems.push(`pageerror: ${e.message}\n${(e.stack ?? '').split('\n').slice(0, 4).join('\n')}`));
  page.on('console', (m) => {
    const type = m.type();
    if (type !== 'error' && type !== 'warning' && type !== 'assert') return;
    w.problems.push(describeConsole(type, m.text(), m.location()?.url));
  });
  page.on('requestfailed', (r) => {
    const err = r.failure()?.errorText ?? '';
    // Navigating or reloading cancels requests in flight: the browser's doing, not the app's.
    if (err === 'net::ERR_ABORTED') return;
    w.problems.push(`requestfailed: ${r.method()} ${r.url()} ${err}`);
  });
  page.on('dialog', async (d) => {
    w.dialogs.push(`${d.type()}: ${d.message()}`);
    try {
      if (w.dialogAnswer === 'dismiss') await d.dismiss();
      else await d.accept();
    } catch {
      /* already handled */
    }
  });
}

async function routeOutside(context: BrowserContext, w: Watch) {
  await context.route(
    (url) => !(url.hostname === 'localhost' && (url.port === '8100' || url.port === '8101')),
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      w.external.push(req.url());
      if (url.hostname.includes(LIVE_SUPABASE)) {
        w.problems.push(`contacted the live Supabase project: ${req.method()} ${req.url()}`);
        return route.abort('blockedbyclient');
      }
      if (url.hostname === 'world.openfoodfacts.org') {
        const code = /\/product\/(\d+)\.json/.exec(url.pathname)?.[1] ?? '';
        const product = OFF_PRODUCTS[code];
        return route.fulfill({
          status: product ? 200 : 404,
          contentType: 'application/json',
          headers: { 'access-control-allow-origin': '*' },
          body: JSON.stringify(product ?? { status: 0, status_verbose: 'product not found' }),
        });
      }
      const type = req.resourceType();
      if (type === 'image') return route.fulfill({ status: 200, contentType: 'image/png', body: PNG_1PX, headers: { 'access-control-allow-origin': '*' } });
      if (type === 'document') {
        return route.fulfill({ status: 200, contentType: 'text/html', body: `<!doctype html><title>External page</title><h1>External page</h1><p id="url">${req.url()}</p>` });
      }
      return route.fulfill({ status: 204, body: '' });
    },
  );
}

async function prepareContext(context: BrowserContext, ns: string, watch: Watch) {
  await context.setExtraHTTPHeaders({ 'x-e2e-ns': ns });
  await context.addInitScript(() => {
    window.addEventListener('unhandledrejection', (e) => {
      const r = e.reason as { message?: string; stack?: string } | undefined;
      console.error(`[unhandledrejection] ${r?.message ?? String(e.reason)}`);
    });
  });
  await answerAppDialogs(context, watch);
  await routeOutside(context, watch);
  context.on('page', (p) => watchPage(p, watch));
}

/**
 * The app's own yes/no dialog on the web (components/ConfirmHost) is answered as soon as it
 * shows, the way the browser answered window.confirm: recorded in watch.dialogs as
 * "confirm: <title>\n\n<message>" (what window.confirm used to show), then its answer
 * button or Cancel is clicked per watch.dialogAnswer. 'leave' leaves it for the test.
 */
async function answerAppDialogs(context: BrowserContext, w: Watch) {
  await context.exposeBinding('__e2eConfirm', (_source, text: string) => {
    w.dialogs.push(`confirm: ${text}`);
    return w.dialogAnswer;
  });
  await context.addInitScript(() => {
    const ask = (text: string) =>
      (window as unknown as { __e2eConfirm: (text: string) => Promise<'accept' | 'dismiss' | 'leave'> }).__e2eConfirm(text);
    const seen = new WeakSet<Element>();
    async function answer(d: Element) {
      if (seen.has(d)) return;
      seen.add(d);
      // Title, the message (if any), then the row of buttons.
      const [title = '', message = ''] = [...d.children].slice(0, -1).map((c) => c.textContent ?? '');
      const a = await ask(`${title}\n\n${message}`);
      if (a === 'leave') return;
      d.querySelector<HTMLElement>(`[data-testid="${a === 'accept' ? 'confirm-ok' : 'confirm-cancel'}"]`)?.click();
    }
    new MutationObserver(() => document.querySelectorAll('[data-testid="confirm-dialog"]').forEach((d) => void answer(d))).observe(document, {
      childList: true,
      subtree: true,
    });
  });
}

/**
 * Mark the running test as showing an open finding (its comment says what's wrong): Playwright then
 * expects it to fail, and reports "unexpectedly passed" once the bug is fixed.
 * E2E_SHOW_BUGS=1 runs these tests as plain tests, to see the failure itself.
 */
export function bug(id: string, when = true) {
  test.fail(when && !process.env.E2E_SHOW_BUGS, id);
}

let counter = 0;

export const test = base.extend<Fixtures>({
  ns: async ({}, use, info) => {
    const safe = `${info.project.name}-${info.titlePath.slice(1).join('-')}`.replace(/[^a-zA-Z0-9-]+/g, '-').slice(0, 80);
    await use(`${safe}-${process.pid}-${++counter}-${info.retry}`);
  },
  lang: async ({}, use, info) => {
    await use(/^es/.test(info.project.use.locale ?? '') ? 'es' : 'en');
  },
  t: async ({ lang }, use) => {
    await use((key, params) => translate(lang, key, params));
  },
  wide: async ({}, use, info) => {
    await use((info.project.use.viewport?.width ?? 390) >= 900);
  },
  control: async ({ ns }, use) => {
    const c = new Control(ns);
    await c.reset();
    await use(c);
    await c.reset();
  },
  watch: async ({}, use, info) => {
    const w: Watch = { problems: [], external: [], dialogs: [], dialogAnswer: 'accept', allowed: [] };
    await use(w);
    const left = w.problems.filter((p) => !KNOWN_NOISE.some((k) => k.re.test(p)) && !w.allowed.some((re) => re.test(p)));
    if (left.length) {
      const file = info.outputPath('browser-problems.txt');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, left.join('\n\n'));
      await info.attach('browser-problems.txt', { path: file, contentType: 'text/plain' });
    }
    if (info.status === "passed") {
      expect(left, 'uncaught errors, console errors/warnings or failed requests in the browser').toEqual([]);
    }
  },
  allow: async ({ watch }, use) => {
    await use((re) => watch.allowed.push(re));
  },
  context: async ({ context, ns, watch }, use) => {
    await prepareContext(context, ns, watch);
    await use(context);
  },
  newDevice: async ({ browser, ns, watch, t, control, lang }, use, info) => {
    const made: BrowserContext[] = [];
    await use(async (opts = {}) => {
      const wide = opts.wide ?? (info.project.use.viewport?.width ?? 390) >= 900;
      const ctx = await browser.newContext({
        baseURL: WEB,
        viewport: wide ? { width: 1280, height: 800 } : { width: 390, height: 844 },
        locale: info.project.use.locale ?? 'en-US',
        timezoneId: info.project.use.timezoneId ?? 'America/New_York',
        serviceWorkers: 'block',
      });
      made.push(ctx);
      await prepareContext(ctx, ns, watch);
      const page = await ctx.newPage();
      return new App(page, t, control, lang, wide, watch);
    });
    for (const c of made) await c.close();
  },
  page: async ({ page }, use) => {
    // context.on('page') covers this page too.
    await use(page);
  },
  app: async ({ page, t, control, lang, wide, watch }, use) => {
    await use(new App(page, t, control, lang, wide, watch));
  },
});
