// The whole fake world the e2e suite runs against, in one process:
//   http://localhost:8100  the built web app (dist/), served like Netlify serves it
//                          (same headers, SPA fallback), plus the Netlify functions
//                          (/api/*, /r/*, /sitemap.xml, /robots.txt) and fake Stripe pages
//   http://localhost:8101  fake Supabase (auth, REST, RPCs, realtime) and the
//                          /__e2e control API tests use to set things up and look inside
// Nothing here reaches the internet: see outside.ts.
//
// Run: npx tsx e2e/server/main.ts   (Playwright's webServer does this)

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import { envOverrides } from './context';
import { installHermeticFetch, addSite, blocked, resetOutside, socialScript, type Page } from './outside';
import { aiCalls, resetAi, scriptAi, type AiRoute, type Scripted } from './anthropic';

import * as sb from './supabase';
import * as stripe from './stripe';
import { clearSettingsCache } from '../../server/settings';

/** The settings and account-switch caches: this server's copy, and the functions' (caches.mts). */
async function clearServerCaches() {
  clearSettingsCache();
  (await import('./caches.mts')).clearFunctionCaches();
}
import { deliverStripeEvent, installNetlifyEnv, matchFunction, runFunction, SUPABASE_PORT, WEB_PORT } from './functions';

// Before any server module runs: their fetch and settings are the fakes'.
installHermeticFetch();
installNetlifyEnv();

const ROOT = resolve(__dirname, '../..');
const DIST = join(ROOT, 'dist');
const SUPABASE_BASE = `http://localhost:${SUPABASE_PORT}`;

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.wasm': 'application/wasm',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

// netlify.toml [[headers]] for "/*".
const SITE_HEADERS = {
  'cross-origin-embedder-policy': 'credentialless',
  'cross-origin-opener-policy': 'same-origin',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

const PNG_1PX = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const nsOf = (req: IncomingMessage) => {
  const h = req.headers['x-e2e-ns'];
  return typeof h === 'string' && h ? h : 'default';
};

function sendHtml(res: ServerResponse, status: number, body: string, extra: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', ...SITE_HEADERS, ...extra });
  res.end(body);
}

function serveFile(req: IncomingMessage, res: ServerResponse, file: string) {
  const type = MIME[extname(file)] ?? 'application/octet-stream';
  res.writeHead(200, { 'content-type': type, 'content-length': String(statSync(file).size), ...SITE_HEADERS });
  if (req.method === 'HEAD') return void res.end();
  createReadStream(file).pipe(res);
}

async function web(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', `http://localhost:${WEB_PORT}`);
  const method = req.method ?? 'GET';
  const ns = nsOf(req);

  // Fake Stripe pages.
  let m: RegExpExecArray | null;
  if ((m = /^\/__e2e\/stripe\/checkout\/([\w-]+)$/.exec(url.pathname))) return sendHtml(res, 200, stripe.checkoutPage(m[1]));
  if ((m = /^\/__e2e\/stripe\/portal\/([\w-]+)$/.exec(url.pathname))) return sendHtml(res, 200, stripe.portalPage(m[1]));
  if ((m = /^\/__e2e\/stripe\/pay\/([\w-]+)$/.exec(url.pathname))) {
    const done = stripe.completeCheckout(m[1]);
    if (!done) return sendHtml(res, 404, 'Unknown checkout');
    const r = await deliverStripeEvent(done.session.ns, done.event);
    if (!r.ok) return sendHtml(res, 500, `Webhook failed: ${await r.text()}`);
    res.writeHead(303, { location: done.session.successUrl });
    return void res.end();
  }
  if ((m = /^\/__e2e\/stripe\/cancel\/([\w-]+)$/.exec(url.pathname))) {
    const p = stripe.portals.get(m[1]);
    const done = stripe.cancelFromPortal(m[1]);
    if (!done || !p) return sendHtml(res, 404, 'Unknown portal');
    if (done.event) await deliverStripeEvent(p.ns, done.event);
    res.writeHead(303, { location: done.returnUrl });
    return void res.end();
  }

  const fn = matchFunction(method, url.pathname);
  if (fn) return runFunction(req, res, ns, fn.fn, fn.params);

  // Static files, then the SPA fallback (netlify.toml: /* → /index.html 200).
  const rel = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  const file = join(DIST, rel);
  if (file.startsWith(DIST) && existsSync(file) && statSync(file).isFile()) return serveFile(req, res, file);
  if (method === 'GET' || method === 'HEAD') return serveFile(req, res, join(DIST, 'index.html'));
  res.writeHead(404, { 'content-type': 'text/plain', ...SITE_HEADERS });
  res.end('Not found');
}

// ---------- Control API (port 8101, /__e2e) ----------

async function body<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  return (text ? JSON.parse(text) : {}) as T;
}

const ok = (res: ServerResponse, value: unknown = { ok: true }) => {
  res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(value));
};

const matchRow = (match: Record<string, unknown>) => (r: Record<string, unknown>) =>
  Object.entries(match).every(([k, v]) => String(r[k]) === String(v));

async function control(req: IncomingMessage, res: ServerResponse, url: URL) {
  const path = url.pathname.slice('/__e2e/'.length);
  const q = url.searchParams;
  if (path === 'health') return ok(res, { ok: true });
  if (path === 'img/thumb.png') {
    res.writeHead(200, { 'content-type': 'image/png', 'cross-origin-resource-policy': 'cross-origin', 'access-control-allow-origin': '*' });
    return void res.end(PNG_1PX);
  }
  if (req.method === 'GET') {
    const n = sb.ns(q.get('ns') ?? 'default');
    if (path === 'otp') return ok(res, { code: n.otps.get(String(q.get('email')).toLowerCase())?.code ?? null });
    if (path === 'ai-calls') return ok(res, aiCalls(n.name));
    if (path === 'blocked') return ok(res, blocked.get(n.name) ?? []);
    if (path === 'log') return ok(res, n.log);
    if (path === 'users') return ok(res, [...n.users.values()]);
    if (path.startsWith('table/')) return ok(res, n.rows(path.slice(6)));
    if (path === 'stripe') {
      // This namespace's subscriptions only (the fake Stripe is shared by every test).
      const mine = [...stripe.subscriptions.values()].filter((x) => n.users.has(String(x.metadata.supabase_user_id)));
      return ok(res, { subscriptions: mine, adminCalls: stripe.adminCalls.get(n.name) ?? [] });
    }
  }
  const b = await body<Record<string, unknown> & { ns: string }>(req);
  const n = sb.ns(b.ns ?? 'default');
  const svc = sb.serviceCtx(n);
  const userId = (email: unknown) => n.ensureUser(String(email), { confirmed: true }).id;
  switch (path) {
    case 'reset':
      await clearServerCaches();
      sb.resetNs(n.name);
      resetAi(n.name);
      resetOutside(n.name);
      envOverrides.delete(n.name);
      stripe.stripeDown.delete(n.name);
      return ok(res);
    case 'users': {
      const u = n.ensureUser(String(b.email), { createdAt: b.createdAt as string | undefined, confirmed: b.confirmed as boolean | undefined });
      return ok(res, u);
    }
    case 'session': {
      const u = n.ensureUser(String(b.email), { confirmed: true, createdAt: b.createdAt as string | undefined });
      u.email_confirmed_at ??= new Date().toISOString();
      return ok(res, sb.issueSession(n, u, SUPABASE_BASE, Number(b.expiresIn ?? 3600)));
    }
    case 'admin':
      sb.insertRows(svc, 'app_admins', [{ user_id: userId(b.email) }], { resolution: 'ignore' });
      return ok(res);
    case 'plan':
      sb.insertRows(
        svc,
        'user_plans',
        [{ user_id: userId(b.email), plan: b.plan, paid_until: b.paidUntil ?? null, updated_at: new Date().toISOString() }],
        { resolution: 'merge' },
      );
      return ok(res);
    case 'reward':
      sb.insertRows(svc, 'referral_rewards', [{ user_id: userId(b.email), bonus_until: b.bonusUntil, weeks: 1 }], { resolution: 'merge' });
      return ok(res);
    case 'missing':
      for (const t of (b.tables as string[] | undefined) ?? []) n.missingTables.add(t);
      for (const f of (b.functions as string[] | undefined) ?? []) n.missingFunctions.add(f);
      for (const [t, cols] of Object.entries((b.columns as Record<string, string[]> | undefined) ?? {})) n.missingColumns.set(t, new Set(cols));
      return ok(res);
    case 'fail':
      n.failRules.push({ method: b.method as string | undefined, path: new RegExp(String(b.path)), status: Number(b.status), body: b.body ?? { message: 'injected failure' }, times: Number(b.times ?? 1) });
      return ok(res);
    case 'gate':
      n.gates.push({ hold: new RegExp(String(b.hold)), until: new RegExp(String(b.until)), thenDelayMs: Number(b.thenDelayMs ?? 300), timeoutMs: Number(b.timeoutMs ?? 15_000), released: false });
      return ok(res);
    case 'otp-throttle':
      n.otpThrottleMs = Number(b.ms);
      return ok(res);
    case 'env':
      envOverrides.set(n.name, { ...(envOverrides.get(n.name) ?? {}), ...(b.vars as Record<string, string | null>) });
      return ok(res);
    case 'ai':
      scriptAi(n.name, b.route as AiRoute, b.replies as Scripted[]);
      return ok(res);
    case 'site':
      addSite(n.name, String(b.url), b.page as Page);
      return ok(res);
    case 'social':
      socialScript.set(n.name, { ...(socialScript.get(n.name) ?? {}), ...(b.script as object) });
      return ok(res);
    case 'stripe-down':
      if (b.down) stripe.stripeDown.add(n.name);
      else stripe.stripeDown.delete(n.name);
      return ok(res);
    case 'gift':
      sb.insertRows(
        svc,
        'plan_grants',
        [{ user_id: userId(b.email), paid_until: b.paidUntil, note: b.note ?? '', granted_by: null, updated_at: new Date().toISOString() }],
        { resolution: 'merge' },
      );
      return ok(res);
    case 'settings-cache':
      await clearServerCaches();
      return ok(res);
    case 'charges':
      stripe.charges.set(n.name, b.charges as { customer: string; amount: number; status: string }[]);
      return ok(res);
    case 'subscription': {
      // Someone who already pays, as after checkout and the webhook: the subscription in the
      // fake Stripe and their billing_customers row.
      const uid = userId(b.email);
      const sub = stripe.addSubscription(n.name, uid, String(b.status ?? 'active'));
      const end = new Date(sub.items.data[0].current_period_end * 1000).toISOString();
      sb.insertRows(
        svc,
        'billing_customers',
        [{ user_id: uid, stripe_customer_id: sub.customer, stripe_subscription_id: sub.id, subscription_status: sub.status, current_period_end: end, updated_at: new Date().toISOString() }],
        { resolution: 'merge' },
      );
      return ok(res, { id: sub.id, customer: sub.customer });
    }
    case 'stripe-event':
      return ok(res, await (await deliverStripeEvent(n.name, b.event)).json());
    default:
      break;
  }
  if (path.startsWith('table/')) {
    const [, table, op] = path.split('/');
    // The server keeps settings for a minute and someone's switches for 30 seconds; a test
    // that changes them means now.
    if (table === 'app_settings' || table === 'account_flags') await clearServerCaches();
    if (op === 'insert') return ok(res, sb.insertRows(svc, table, b.rows as Record<string, unknown>[], { resolution: b.upsert ? 'merge' : undefined }));
    if (op === 'patch') {
      const rows = n.rows(table).filter(matchRow(b.match as Record<string, unknown>));
      for (const r of rows) Object.assign(r, b.set);
      return ok(res, rows);
    }
    if (op === 'delete') {
      const keep = n.rows(table).filter((r) => !matchRow(b.match as Record<string, unknown>)(r));
      n.tables.set(table, keep);
      return ok(res);
    }
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: `no control route ${req.method} ${path}` }));
}

async function supabase(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', SUPABASE_BASE);
  if (url.pathname.startsWith('/__e2e/')) {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' });
      return void res.end();
    }
    return control(req, res, url);
  }
  return sb.handleSupabase(req, res, SUPABASE_BASE);
}

const wrap = (h: (req: IncomingMessage, res: ServerResponse) => Promise<void>) => (req: IncomingMessage, res: ServerResponse) => {
  h(req, res).catch((e: unknown) => {
    console.error('[e2e server] request failed', req.method, req.url, e);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('harness error');
  });
};

const webServer = createServer(wrap(web));
const supabaseServer = createServer(wrap(supabase));
supabaseServer.on('upgrade', (req, socket) => {
  if ((req.url ?? '').includes('/realtime/v1/websocket')) sb.handleRealtimeUpgrade(req, socket);
  else socket.destroy();
});

if (!existsSync(join(DIST, 'index.html'))) {
  console.error('[e2e] dist/index.html is missing: run `npm run e2e:build` first.');
  process.exit(1);
}

webServer.listen(WEB_PORT, () => console.log(`[e2e] web app + functions on http://localhost:${WEB_PORT}`));
supabaseServer.listen(SUPABASE_PORT, () => console.log(`[e2e] fake Supabase on http://localhost:${SUPABASE_PORT}`));

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    webServer.close();
    supabaseServer.close();
    process.exit(0);
  });
}
