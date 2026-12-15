// Dessert analytics (docs/desserts-and-baking.md, Phase 2 item 10): the app counts a few
// features (counts only, per person per day, supabase/migrations/0018_feature_use.sql),
// the server sums them for the owner dashboard with the recipe bank's dessert share, and
// the Desserts card says whether desserts pull their weight.

import * as fs from 'fs';
import * as path from 'path';
jest.mock('../src/sync/supabase', () => ({ getSupabase: () => null }));

import { COUNTED_FEATURES, makeUseCounter, type CountedFeature } from '../src/sync/featureUse';
import { dessertSummary, MIN_COOKS, percent } from '../src/domain/dessertStats';
import { BANK_MAINS, BANK_SWEETS, featureUseFromRows, handleAdminStats, type AdminStats, type StatsDeps } from '../server/adminStats';
import { memoryCache } from '../server/limits';

const ROOT = path.join(__dirname, '..');
const MIGRATION = fs.readFileSync(path.join(ROOT, 'supabase/migrations/0018_feature_use.sql'), 'utf8');

describe('the migration', () => {
  it('accepts exactly the features the app counts', () => {
    const list = MIGRATION.match(/p_feature not in \(([^)]*)\)/)![1];
    const names = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(names.sort()).toEqual([...COUNTED_FEATURES].sort());
  });

  it('keeps counts private: own rows only, written only through count_feature', () => {
    expect(MIGRATION).toMatch(/alter table public\.feature_use enable row level security/);
    expect(MIGRATION).toMatch(/for select to authenticated using \(user_id = auth\.uid\(\)\)/);
    expect(MIGRATION).toMatch(/revoke all on public\.feature_use from anon, authenticated/);
    expect(MIGRATION).not.toMatch(/grant (insert|update|delete)[^;]*to authenticated/);
    expect(MIGRATION).toMatch(/security definer\s+set search_path = ''/);
    expect(MIGRATION).toMatch(/revoke execute on function public\.count_feature\(text\) from public, anon/);
    // Signed-out callers count nothing; rows go with the account.
    expect(MIGRATION).toMatch(/if v_user is null then\s+return;/);
    expect(MIGRATION).toMatch(/references auth\.users \(id\) on delete cascade/);
  });

  it('stores no recipes, foods or text: just who, which day, which feature and how often', () => {
    const table = MIGRATION.match(/create table if not exists public\.feature_use \(([\s\S]*?)\n\);/)![1];
    const columns = table
      .split('\n')
      .map((l) => l.trim().split(/\s+/)[0])
      .filter((c) => c && c !== 'primary');
    expect(columns).toEqual(['user_id', 'day', 'feature', 'used']);
  });
});

describe('every counted feature is counted somewhere in the app', () => {
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) sources.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(ROOT, 'src'));
  const all = sources.join('\n');
  it.each([...COUNTED_FEATURES])('%s', (feature) => {
    expect(all).toContain(`countUse('${feature}')`);
  });
});

describe('counting in the app', () => {
  const setup = (result: () => Promise<{ error: { code?: string; message: string } | null } | undefined>) => {
    const sent: CountedFeature[] = [];
    let now = new Date('2026-12-15T09:00:00Z');
    const count = makeUseCounter({
      send: async (f) => {
        sent.push(f);
        return result();
      },
      now: () => now,
    });
    return { sent, count, nextDay: () => (now = new Date('2026-12-16T09:00:00Z')) };
  };

  it('counts being active and seeing the sweet card once a day, everything else every time', async () => {
    const { sent, count, nextDay } = setup(async () => ({ error: null }));
    await count('active');
    await count('active');
    await count('sweet_card_seen');
    await count('sweet_card_seen');
    await count('meal_dessert');
    await count('meal_dessert');
    expect(sent).toEqual(['active', 'sweet_card_seen', 'meal_dessert', 'meal_dessert']);
    nextDay();
    await count('active');
    expect(sent.filter((f) => f === 'active')).toHaveLength(2);
  });

  it('stops for the session when the server has no count_feature yet (before 0018 runs)', async () => {
    const { sent, count } = setup(async () => ({ error: { code: 'PGRST202', message: 'Could not find the function public.count_feature(p_feature)' } }));
    await count('cooked');
    await count('cooked');
    await count('meal_dessert');
    expect(sent).toEqual(['cooked']);
  });

  it('never throws: offline or signed out just counts nothing', async () => {
    const offline = setup(async () => {
      throw new Error('Network request failed');
    });
    await expect(offline.count('cooked')).resolves.toBeUndefined();
    await offline.count('cooked');
    expect(offline.sent).toEqual(['cooked', 'cooked']); // a failure isn't "not migrated"
    const signedOut = setup(async () => undefined);
    await expect(signedOut.count('cooked')).resolves.toBeUndefined();
  });
});

describe('summing feature use on the server', () => {
  it('counts people once and adds up their uses', () => {
    const use = featureUseFromRows([
      { user_id: 'a', day: '2026-12-10', feature: 'meal_dessert', used: 3 },
      { user_id: 'a', day: '2026-12-11', feature: 'meal_dessert', used: 1 },
      { user_id: 'b', day: '2026-12-11', feature: 'meal_dessert', used: 2 },
      { user_id: 'b', day: '2026-12-09', feature: 'active', used: 1 },
      { user_id: 'c', day: '2026-12-08', feature: 'cooked', used: 0 }, // nothing used: nobody counted
    ]);
    expect(use.features).toEqual({ meal_dessert: { people: 2, uses: 6 }, active: { people: 1, uses: 1 } });
    expect(use.since).toBe('2026-12-09');
  });

  it('is empty before anything is counted', () => {
    expect(featureUseFromRows([])).toEqual({ features: {}, since: null });
  });
});

describe('GET /api/admin/stats: desserts', () => {
  const ADMIN = '11111111-1111-4111-8111-111111111111';
  const NOW = new Date('2026-12-15T15:00:00Z');

  function fakeFetch(tables: Record<string, Record<string, unknown>[] | undefined>): { fetcher: typeof fetch; urls: string[] } {
    const urls: string[] = [];
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      urls.push(url.toString());
      const headers = new Headers(init?.headers);
      if (url.pathname === '/auth/v1/user') return Response.json({ id: ADMIN });
      if (url.pathname === '/auth/v1/admin/users') return Response.json({ users: [] });
      const table = url.pathname.replace('/rest/v1/', '');
      if (table === 'app_admins') return Response.json([{ user_id: ADMIN }]);
      const rows = tables[table];
      if (!rows) return Response.json({ code: 'PGRST205' }, { status: 404 });
      const p = url.searchParams;
      let out = rows;
      if (p.get('status')) out = out.filter((r) => `eq.${r.status}` === p.get('status'));
      if (p.get('variant_of') === 'is.null') out = out.filter((r) => r.variant_of == null);
      const tags = p.get('tags');
      if (tags) {
        const want = tags.replace(/^ov\.\{|\}$/g, '').split(',');
        out = out.filter((r) => (r.tags as string[]).some((t) => want.includes(t)));
      }
      if (p.get('day')) out = out.filter((r) => String(r.day) >= p.get('day')!.replace('gte.', ''));
      if ((init?.method ?? 'GET') === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `0-0/${out.length}` } });
      void headers;
      return Response.json(out);
    }) as typeof fetch;
    return { fetcher, urls };
  }

  const deps = (fetcher: typeof fetch): StatsDeps => ({
    supabaseUrl: 'https://fake.supabase.co',
    anonKey: 'anon',
    secretKey: 'sb_secret_test',
    fetcher,
    now: () => NOW,
    cache: memoryCache(),
  });
  const req = new Request('https://site.test/api/admin/stats', { headers: { authorization: 'Bearer admin-token' } });

  const bank = [
    { status: 'published', variant_of: null, tags: ['dinner'] },
    { status: 'published', variant_of: null, tags: ['dinner'] },
    { status: 'published', variant_of: null, tags: ['dessert', 'baking'] },
    { status: 'published', variant_of: null, tags: ['baking', 'breakfast'] },
    { status: 'published', variant_of: 'x', tags: ['dessert'] }, // a quick version: not counted
    { status: 'draft', variant_of: null, tags: ['dessert'] },
  ];

  it('reads feature use for the window and the bank share of desserts and bakes', async () => {
    const { fetcher, urls } = fakeFetch({
      recipe_bank: bank,
      feature_use: [
        { user_id: 'a', day: '2026-12-14', feature: 'active', used: 1 },
        { user_id: 'b', day: '2026-12-14', feature: 'active', used: 1 },
        { user_id: 'a', day: '2026-12-14', feature: 'meal_dessert', used: 2 },
        { user_id: 'a', day: '2026-12-14', feature: 'cooked', used: 3 },
        { user_id: 'a', day: '2026-12-14', feature: 'cooked_dessert', used: 1 },
        { user_id: 'z', day: '2026-10-01', feature: 'active', used: 1 }, // before the window
      ],
    });
    const r = await handleAdminStats(req, deps(fetcher));
    expect(r.status).toBe(200);
    const body = r.body as AdminStats;
    expect(body.featureUse.value).toEqual({
      features: { active: { people: 2, uses: 2 }, meal_dessert: { people: 1, uses: 2 }, cooked: { people: 1, uses: 3 }, cooked_dessert: { people: 1, uses: 1 } },
      since: '2026-12-14',
    });
    expect(body.dessertBank.value).toEqual({ published: 4, desserts: 2 });
    // Only reads, and the window starts 30 days back.
    expect(urls.some((u) => u.includes('/rest/v1/feature_use?') && u.includes('day=gte.2026-11-16'))).toBe(true);
    expect(urls.some((u) => u.includes(BANK_MAINS))).toBe(true);
    expect(BANK_SWEETS).toContain('tags=ov.');
  });

  it("says to run the migration when feature_use isn't there yet, and still shows the bank", async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { fetcher } = fakeFetch({ recipe_bank: bank });
    const body = (await handleAdminStats(req, deps(fetcher))).body as AdminStats;
    expect(body.featureUse).toEqual({ value: null, note: "feature_use isn't there yet (run its migration)." });
    expect(body.dessertBank.value).toEqual({ published: 4, desserts: 2 });
  });
});

describe('do desserts pull their weight?', () => {
  const bank = { published: 1000, desserts: 100 }; // 10%
  const use = (cooked: number, dessert: number) => ({
    active: { people: 50, uses: 50 },
    meal_dessert: { people: 10, uses: 25 },
    sweet_card_seen: { people: 20, uses: 20 },
    sweet_card_tap: { people: 5, uses: 7 },
    cooked: { people: 30, uses: cooked },
    cooked_dessert: { people: 8, uses: dessert },
  });

  it('pulls its weight when desserts are at least their bank share of cooking', () => {
    const s = dessertSummary(use(100, 14), bank);
    expect(s).toMatchObject({ active: 50, cooks: 100, dessertCooks: 14, verdict: 'pulling' });
    expect(s.mealShare).toBeCloseTo(0.2);
    expect(s.sweetTapShare).toBeCloseTo(0.25);
    expect(s.cookShare).toBeCloseTo(0.14);
    expect(s.bankShare).toBeCloseTo(0.1);
  });

  it("doesn't yet when they're cooked less than the bank offers them", () => {
    expect(dessertSummary(use(100, 6), bank).verdict).toBe('not-yet');
  });

  it(`waits for ${MIN_COOKS} meals cooked before saying either`, () => {
    expect(dessertSummary(use(MIN_COOKS - 1, 20), bank).verdict).toBe('too-early');
    expect(dessertSummary(use(MIN_COOKS, 20), bank).verdict).toBe('pulling');
  });

  it("has nothing to say without counts or the bank", () => {
    expect(dessertSummary(undefined, bank).verdict).toBe('no-data');
    expect(dessertSummary(use(100, 14), undefined).verdict).toBe('no-data');
    expect(dessertSummary({}, bank)).toMatchObject({ active: 0, cooks: 0, verdict: 'too-early', mealShare: undefined, cookShare: undefined });
  });

  it('writes shares as whole percents, with a decimal under 1%', () => {
    expect(percent(0.134)).toBe('13%');
    expect(percent(0.004)).toBe('0.4%');
    expect(percent(0)).toBe('0%');
    expect(percent(undefined)).toBe('—');
  });
});
