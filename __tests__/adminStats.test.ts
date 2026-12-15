// server/adminStats.ts: GET /api/admin/stats with a fake Supabase (auth + PostgREST).

import {
  AI_PRICE_USD_PER_MTOK,
  AI_TOKENS_PER_REQUEST_ESTIMATE,
  type AdminStats,
  dailyFromUsage,
  EST_AI_COST_PER_REQUEST_USD,
  estimateAiCostUsd,
  handleAdminStats,
  lastDays,
  type StatsDeps,
} from '../server/adminStats';
import { memoryCache } from '../server/limits';

const URL_ = 'https://fake.supabase.co';
const ADMIN = '11111111-1111-4111-8111-111111111111';
const PLAIN = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-12-13T15:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

interface Fake {
  tables: Record<string, Record<string, unknown>[] | undefined>;
  users: { id: string; created_at: string }[];
  calls: { method: string; url: string }[];
}

function fakeSupabase(over: Partial<Fake['tables']> = {}): { fake: Fake; fetcher: typeof fetch } {
  const fake: Fake = {
    calls: [],
    users: [
      { id: ADMIN, created_at: daysAgo(100) },
      { id: PLAIN, created_at: daysAgo(3) },
      { id: 'u3', created_at: daysAgo(20) },
      { id: 'u4', created_at: daysAgo(40) },
    ],
    tables: {
      app_admins: [{ user_id: ADMIN }],
      user_plans: [
        { user_id: ADMIN, plan: 'paid', paid_until: null },
        { user_id: 'u3', plan: 'free', paid_until: null },
      ],
      usage_daily: [
        { user_id: ADMIN, day: utc(0), kind: 'ai', used: 4 },
        { user_id: PLAIN, day: utc(0), kind: 'youtube_search', used: 2 },
        { user_id: PLAIN, day: utc(1), kind: 'ai', used: 10 },
        { user_id: 'u3', day: utc(1), kind: 'ai', used: 0 },
      ],
      households: [{ id: 'h1' }, { id: 'h2' }],
      household_members: [{ user_id: ADMIN }, { user_id: PLAIN }, { user_id: 'u3' }],
      recipe_bank: [{ status: 'published' }, { status: 'published' }, { status: 'draft' }, { status: 'retired' }],
      billing_customers: undefined, // migration 0009 not run
      ...over,
    },
  };

  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const method = init?.method ?? 'GET';
    fake.calls.push({ method, url: url.toString() });
    const headers = new Headers(init?.headers);

    if (url.pathname === '/auth/v1/user') {
      const token = headers.get('authorization')?.replace('Bearer ', '');
      const id = token === 'admin-token' ? ADMIN : token === 'plain-token' ? PLAIN : null;
      return id ? Response.json({ id, email: `${id}@x.test` }) : new Response('{}', { status: 401 });
    }
    if (headers.get('apikey') !== 'sb_secret_test') return new Response('{}', { status: 401 });
    if (url.pathname === '/auth/v1/admin/users') {
      return Response.json({ users: url.searchParams.get('page') === '1' ? fake.users : [] });
    }
    const table = url.pathname.replace('/rest/v1/', '');
    const rows = fake.tables[table];
    if (!rows) return Response.json({ code: 'PGRST205', message: `Could not find the table 'public.${table}'` }, { status: 404 });

    let out = rows;
    const p = url.searchParams;
    if (table === 'app_admins') out = rows.filter((r) => `eq.${r.user_id}` === p.get('user_id'));
    if (table === 'user_plans' && p.get('plan')) {
      const f = p.get('plan')!;
      const plans = f.startsWith('in.(') ? f.slice(4, -1).split(',') : [f.replace('eq.', '')];
      out = rows.filter((r) => plans.includes(String(r.plan)));
    }
    if (table === 'recipe_bank' && p.get('status')) out = rows.filter((r) => `eq.${r.status}` === p.get('status'));
    if (table === 'usage_daily') {
      const from = p.get('day')!.replace('gte.', '');
      const offset = Number(p.get('offset') ?? 0);
      out = rows.filter((r) => String(r.day) >= from).slice(offset, offset + Number(p.get('limit') ?? 1000));
    }
    if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `0-0/${out.length}` } });
    return Response.json(out);
  }) as typeof fetch;

  return { fake, fetcher };
}

function utc(n: number) {
  return new Date(Date.parse(NOW.toISOString().slice(0, 10)) - n * 86_400_000).toISOString().slice(0, 10);
}

const req = (token?: string) => new Request('https://site.test/api/admin/stats', { headers: token ? { authorization: `Bearer ${token}` } : {} });

function deps(fetcher: typeof fetch, over: Partial<StatsDeps> = {}): StatsDeps {
  return { supabaseUrl: URL_, anonKey: 'anon', secretKey: 'sb_secret_test', fetcher, now: () => NOW, cache: memoryCache(), ...over };
}

describe('GET /api/admin/stats', () => {
  test('needs a login token', async () => {
    const { fake, fetcher } = fakeSupabase();
    expect((await handleAdminStats(req(), deps(fetcher))).status).toBe(401);
    expect((await handleAdminStats(req('forged'), deps(fetcher))).status).toBe(401);
    // Never touched the data with the secret key.
    expect(fake.calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
  });

  test('a signed-in non-admin gets 403 and no numbers', async () => {
    const { fake, fetcher } = fakeSupabase();
    const r = await handleAdminStats(req('plain-token'), deps(fetcher));
    expect(r.status).toBe(403);
    expect(r.body).toEqual({ error: expect.any(String) });
    expect(fake.calls.filter((c) => c.url.includes('/rest/v1/')).map((c) => new URL(c.url).pathname)).toEqual(['/rest/v1/app_admins']);
  });

  test('no admin when app_admins can’t be read (fail closed)', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { fetcher } = fakeSupabase({ app_admins: undefined });
    expect((await handleAdminStats(req('admin-token'), deps(fetcher))).status).toBe(403);
  });

  test('Family subscribers count as paying, and are counted on their own too', async () => {
    const { fetcher } = fakeSupabase({
      user_plans: [
        { user_id: ADMIN, plan: 'paid', paid_until: null },
        { user_id: 'u3', plan: 'family', paid_until: null },
        { user_id: 'u4', plan: 'free', paid_until: null },
      ],
    });
    const s = (await handleAdminStats(req('admin-token'), deps(fetcher))).body as AdminStats;
    expect(s.plans.value).toEqual({ paid: 2, free: 2, family: 1 });
  });

  test('503 without the secret key, after checking the login', async () => {
    const { fetcher } = fakeSupabase();
    expect((await handleAdminStats(req('admin-token'), deps(fetcher, { secretKey: undefined }))).status).toBe(503);
    expect((await handleAdminStats(req(), deps(fetcher, { secretKey: undefined }))).status).toBe(401);
  });

  test('an admin gets the numbers', async () => {
    const { fetcher } = fakeSupabase();
    const r = await handleAdminStats(req('admin-token'), deps(fetcher));
    expect(r.status).toBe(200);
    const s = r.body as AdminStats;
    expect(s.signups.value).toEqual({ total: 4, last7: 1, last30: 2 });
    expect(s.plans.value).toEqual({ paid: 1, free: 3 });
    expect(s.households.value).toEqual({ households: 2, members: 3 });
    expect(s.recipeBank.value).toEqual({ total: 4, published: 2, draft: 1 });
    expect(s.daily.value).toHaveLength(30);
    expect(s.daily.value!.at(-1)).toEqual({ day: utc(0), activeUsers: 2, aiRequests: 4, estAiCostUsd: estimateAiCostUsd(4) });
    // u3's row has used = 0, so it isn't an active person.
    expect(s.daily.value!.at(-2)).toEqual({ day: utc(1), activeUsers: 1, aiRequests: 10, estAiCostUsd: estimateAiCostUsd(10) });
    expect(s.daily.value![0]).toEqual({ day: utc(29), activeUsers: 0, aiRequests: 0, estAiCostUsd: 0 });
    expect(s.ai30.value).toEqual({ requests: 14, estCostUsd: estimateAiCostUsd(14) });
    expect(s.aiCost.perRequestUsd).toBe(EST_AI_COST_PER_REQUEST_USD);
    // No ai_calls table yet (0013 not run): measured cost is null with a note.
    expect(s.aiSpend30).toEqual({ value: null, note: expect.stringContaining('ai_calls') });
  });

  test('measured AI cost from ai_calls: totals, per feature, per model, per person', async () => {
    const { fake, fetcher } = fakeSupabase({
      ai_calls: [
        { user_id: ADMIN, route: 'recipes', models: 'claude-haiku-5-5', cost_usd: 0.003, web_searches: 0, failed_calls: 0, created_at: daysAgo(2) },
        { user_id: ADMIN, route: 'recipes', models: 'claude-haiku-5-5', cost_usd: '0.005', web_searches: 0, failed_calls: 0, created_at: '2026-12-13T09:00:00Z' },
        { user_id: PLAIN, route: 'find-recipes', models: 'claude-haiku-5-5', cost_usd: 0.042, web_searches: 4, failed_calls: 1 },
        { user_id: PLAIN, route: 'receipt', models: 'claude-sonnet-5-5', cost_usd: 0.01, web_searches: 0, failed_calls: 0, created_at: '2026-12-13T00:00:00Z' },
        { user_id: null, route: 'receipt', models: 'claude-haiku-5-5', cost_usd: 0.001, web_searches: 0, failed_calls: 0 },
      ],
    });
    const s = (await handleAdminStats(req('admin-token'), deps(fetcher))).body as AdminStats;
    const spend = s.aiSpend30.value!;
    expect(spend.requests).toBe(5);
    expect(spend.costUsd).toBeCloseTo(0.061, 9);
    expect(spend.avgUsd).toBeCloseTo(0.0122, 9);
    expect(spend.webSearches).toBe(4);
    expect(spend.failedCalls).toBe(1);
    // Today (UTC) so far, what the spending cap compares: rows from midnight on.
    expect(s.aiSpend30.value!.todayUsd).toBeCloseTo(0.015, 9);
    // The row without a user (account deleted) counts in the totals but not as a person.
    expect(spend.people).toBe(2);
    expect(spend.perPersonUsd).toBeCloseTo(0.0305, 9);
    expect(spend.topPersonUsd).toBeCloseTo(0.052, 9);
    expect(spend.byRoute.map((r) => [r.route, r.requests])).toEqual([
      ['find-recipes', 1],
      ['receipt', 2],
      ['recipes', 2],
    ]);
    expect(spend.byRoute[2].avgUsd).toBeCloseTo(0.004, 9);
    expect(spend.byModel.map((m) => [m.model, m.requests])).toEqual([
      ['claude-haiku-5-5', 4],
      ['claude-sonnet-5-5', 1],
    ]);
    // Only the last 30 days, and still read-only.
    const aiCall = fake.calls.find((c) => c.url.includes('/rest/v1/ai_calls'))!;
    expect(new URL(aiCall.url).searchParams.get('created_at')).toBe(`gte.${utc(29)}T00:00:00Z`);
    expect(aiCall.method).toBe('GET');
  });

  test('a missing table becomes null with a note, not an error', async () => {
    const { fetcher } = fakeSupabase({ recipe_bank: undefined });
    const s = (await handleAdminStats(req('admin-token'), deps(fetcher))).body as AdminStats;
    expect(s.subscriptions).toEqual({ value: null, note: expect.stringContaining('billing_customers') });
    expect(s.recipeBank).toEqual({ value: null, note: expect.stringContaining('recipe_bank') });
    expect(s.households.value).not.toBeNull();
  });

  test('subscriptions are counted once billing_customers exists', async () => {
    const { fetcher } = fakeSupabase({ billing_customers: [{ subscription_status: 'active' }, { subscription_status: 'canceled' }] });
    const s = (await handleAdminStats(req('admin-token'), deps(fetcher))).body as AdminStats;
    // The fake doesn't filter on status, so both counts are 2; the point is that it isn't null.
    expect(s.subscriptions.value).toEqual({ customers: 2, active: 2 });
  });

  test('missing user_plans or usage_daily: those metrics are null', async () => {
    const { fetcher } = fakeSupabase({ user_plans: undefined, usage_daily: undefined });
    const s = (await handleAdminStats(req('admin-token'), deps(fetcher))).body as AdminStats;
    expect(s.plans.value).toBeNull();
    expect(s.daily.value).toBeNull();
    expect(s.ai30.value).toBeNull();
    expect(s.signups.value).not.toBeNull();
  });

  test('only reads: every call to Supabase is GET or HEAD', async () => {
    const { fake, fetcher } = fakeSupabase();
    await handleAdminStats(req('admin-token'), deps(fetcher));
    expect(new Set(fake.calls.map((c) => c.method))).toEqual(new Set(['GET', 'HEAD']));
  });

  test('caches the numbers for a few minutes, but checks admin every time', async () => {
    const { fake, fetcher } = fakeSupabase();
    const d = deps(fetcher);
    await handleAdminStats(req('admin-token'), d);
    const after1 = fake.calls.length;
    const r2 = await handleAdminStats(req('admin-token'), d);
    expect(r2.status).toBe(200);
    // Second time: only the login check and the admin check.
    expect(fake.calls.slice(after1).map((c) => new URL(c.url).pathname)).toEqual(['/auth/v1/user', '/rest/v1/app_admins']);
    // A non-admin still can't read the cached answer.
    expect((await handleAdminStats(req('plain-token'), d)).status).toBe(403);
  });
});

describe('estimated AI cost', () => {
  test('per-request constant comes from the price and token estimate', () => {
    const expected =
      (AI_TOKENS_PER_REQUEST_ESTIMATE.input * AI_PRICE_USD_PER_MTOK.input + AI_TOKENS_PER_REQUEST_ESTIMATE.output * AI_PRICE_USD_PER_MTOK.output) /
      1e6;
    expect(EST_AI_COST_PER_REQUEST_USD).toBeCloseTo(expected, 10);
    // Claude Haiku 5.5: 3,000 × $0.10 + 2,500 × $0.50 per million tokens.
    expect(EST_AI_COST_PER_REQUEST_USD).toBeCloseTo(0.00155, 10);
  });

  test('rounds to the cent and never goes negative', () => {
    expect(estimateAiCostUsd(0)).toBe(0);
    expect(estimateAiCostUsd(1000)).toBe(1.55);
    expect(estimateAiCostUsd(100, 0.062)).toBe(6.2);
    expect(estimateAiCostUsd(7, 0.062)).toBe(0.43); // 0.434
    expect(estimateAiCostUsd(-5)).toBe(0);
    expect(estimateAiCostUsd(10, 0.5)).toBe(5);
  });

  test('daily series fills empty days and sums AI per day', () => {
    const days = lastDays(NOW, 3);
    expect(days).toEqual([utc(2), utc(1), utc(0)]);
    const out = dailyFromUsage(
      [
        { user_id: 'a', day: utc(0), kind: 'ai', used: 3 },
        { user_id: 'b', day: utc(0), kind: 'ai', used: 2 },
        { user_id: 'a', day: utc(0), kind: 'youtube_search', used: 1 },
      ],
      days,
      0.1,
    );
    expect(out.map((d) => [d.activeUsers, d.aiRequests, d.estAiCostUsd])).toEqual([
      [0, 0, 0],
      [0, 0, 0],
      [2, 5, 0.5],
    ]);
  });
});
