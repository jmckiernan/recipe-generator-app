// Admin, phase 4: switching a feature off or to testers only, blocking one account from
// AI, the AI model for each feature, deleting an account, and open apps hearing about
// Admin changes straight away. The app and the server read the settings the same way,
// the server refuses before anything is counted, and deleting goes in a safe order.

const mockParse = jest.fn();
jest.mock('@anthropic-ai/sdk', () => {
  const actual = jest.requireActual('@anthropic-ai/sdk');
  class FakeAnthropic {
    static APIError = actual.APIError;
    static APIConnectionTimeoutError = actual.APIConnectionTimeoutError;
    static RateLimitError = actual.RateLimitError;
    static AuthenticationError = actual.AuthenticationError;
    static BadRequestError = actual.BadRequestError;
    beta = { messages: { parse: (...args: unknown[]) => mockParse(...args) } };
  }
  return { __esModule: true, ...actual, default: FakeAnthropic };
});

jest.mock('../src/sync/supabase', () => ({ getSupabase: () => null }));

import type Stripe from 'stripe';
import { handleApi } from '../server/core';
import * as server from '../server/features';
import * as serverSettings from '../server/settings';
import { aiModelFor } from '../server/aiModels';
import { isPricedModel, MODEL_PRICES } from '../server/aiCost';
import { AI_BLOCKED_MESSAGE } from '../server/features';
import { clearAccountFlagsCache, type Meter, type Quota, type QuotaKind, supabaseServer } from '../server/limits';
import {
  type AccountsBackend,
  confirmMatches,
  type DeleteStripeApi,
  handleDeleteAccount,
  MissingMigrationError,
  parseDeleteInput,
  supabaseAccountsBackend,
} from '../server/adminAccounts';
import type { ActivityWriter, Page } from '../server/adminBilling';
import * as app from '../src/domain/features';
import * as adminSettings from '../src/domain/adminSettings';
import { deletedText, deleteEffects, stillRunning } from '../src/domain/adminAccounts';
import { describeActivity, type UserDetail } from '../src/domain/adminUsers';
import { watchAppSettings, type RealtimeClient } from '../src/sync/appSettingsLive';
import { DEFAULT_APP_SETTINGS, loadAppSettings, parseAppSettings, saveFeatureSwitches, type SettingsRemote } from '../src/sync/appSettings';
import { migrate } from '../src/db/schema';
import { nodeDb } from './support/nodeDb';

// ---------- On, testers only, or off ----------

describe('feature switches', () => {
  test('the app and the server read them the same way; everything is on until the admin saves', () => {
    expect(app.DEFAULT_FEATURE_SWITCHES).toEqual(server.DEFAULT_FEATURE_SWITCHES);
    expect(Object.values(app.DEFAULT_FEATURE_SWITCHES).every((s) => s === 'on')).toBe(true);
    expect(Object.keys(app.DEFAULT_FEATURE_SWITCHES)).toEqual([...app.FEATURE_IDS]);
    for (const v of [undefined, null, 'off', [], { ai_ideas: 'off', receipt_scan: 'testers', food_photo: 'maybe', bogus: 'off' }]) {
      expect(app.parseFeatureSwitches(v)).toEqual(server.parseFeatureSwitches(v));
    }
    expect(app.parseFeatureSwitches({ ai_ideas: 'off', receipt_scan: 'testers', food_photo: 'maybe' })).toEqual({
      ...app.DEFAULT_FEATURE_SWITCHES,
      ai_ideas: 'off',
      receipt_scan: 'testers',
    });
  });

  test('the app reads them from the settings rows', () => {
    expect(DEFAULT_APP_SETTINGS.featureSwitches).toEqual(app.DEFAULT_FEATURE_SWITCHES);
    expect(parseAppSettings([{ key: 'feature_switches', value: { youtube_search: 'off' } }]).featureSwitches.youtube_search).toBe('off');
  });

  test('why a feature is shut: off first, then a blocked account, then testers only, then paid', () => {
    const access = { ...app.DEFAULT_FEATURE_ACCESS, receipt_scan: 'paid' as const };
    const sw = { ...app.DEFAULT_FEATURE_SWITCHES, ai_ideas: 'off' as const, food_photo: 'testers' as const };
    const none = { tester: false, aiBlocked: false };
    const tester = { tester: true, aiBlocked: false };
    const blocked = { tester: true, aiBlocked: true };
    // Off is off for everyone, testers and paying people included.
    expect(app.featureBlock(access, sw, 'ai_ideas', 'paid', tester)).toBe('off');
    expect(app.featureBlock(access, sw, 'ai_ideas', 'free', blocked)).toBe('off');
    // A blocked account: every costly feature.
    expect(app.featureBlock(access, sw, 'ai_recipe', 'paid', blocked)).toBe('blocked');
    expect(app.featureBlock(access, sw, 'youtube_search', 'paid', blocked)).toBe('blocked');
    // Testers only: testers get it on any plan; others don't, nor anyone whose switches aren't known yet.
    expect(app.featureBlock(access, sw, 'food_photo', 'free', tester)).toBeUndefined();
    expect(app.featureBlock(access, sw, 'food_photo', 'paid', none)).toBe('testers');
    expect(app.featureBlock(access, sw, 'food_photo', 'paid', undefined)).toBe('testers');
    // Then free / paid as before.
    expect(app.featureBlock(access, sw, 'receipt_scan', 'free', none)).toBe('paid');
    expect(app.featureBlock(access, sw, 'receipt_scan', 'free', undefined)).toBe('paid');
    expect(app.featureBlock(access, sw, 'receipt_scan', 'paid', none)).toBeUndefined();
    expect(app.featureBlock(access, sw, 'item_reader', 'free', undefined)).toBeUndefined();
  });

  test('an admin saves them for everyone, and the phone keeps them', async () => {
    const d = nodeDb();
    await migrate(d);
    const saved: { key: string; value: unknown }[] = [];
    const remote: SettingsRemote = {
      fetch: async () => [],
      isAdmin: async () => true,
      save: async (key, value) => {
        saved.push({ key, value });
      },
    };
    const next = { ...app.DEFAULT_FEATURE_SWITCHES, receipt_scan: 'off' as const };
    await saveFeatureSwitches(d, remote, { ...next, bogus: 'off' } as typeof next);
    expect(saved).toEqual([{ key: 'feature_switches', value: next }]);
    expect((await loadAppSettings(d)).featureSwitches).toEqual(next);
  });
});

// ---------- The server ----------

const RECIPE_IN = {
  title: 'Chicken stir-fry',
  servings: 2,
  minutes: 25,
  cuisine: 'chinese',
  tags: ['dinner'],
  ingredients: [{ name: 'chicken breast', amount: '8 oz' }],
  steps: ['Cook the chicken.'],
};
const REWRITE = { recipe: RECIPE_IN, proteinNow: 22, grams: 30, allergies: [], dislikes: [], have: [] };
const REPLY = {
  recipe: {
    title: 'High-protein chicken stir-fry',
    minutes: 25,
    kind: 'recipe',
    cuisine: 'chinese',
    tags: ['dinner'],
    ingredients: [{ name: 'chicken breasts', use: 'all', optional: false, amount: '1 lb' }],
    steps: ['Cook the chicken.'],
    why: 'More chicken.',
    servings: 2,
    nutrition: { kcal: 460, protein: 48, carbs: 18, fat: 14 },
    copycat: null,
  },
  changes: ['1 lb chicken instead of 8 oz'],
};

function fakeMeter(plan: 'free' | 'paid') {
  const log: string[] = [];
  const quota = (kind: QuotaKind): Quota => ({ allowed: true, plan, kind, used: 1, limit: 20 });
  const meter: Meter = {
    async take(kind) {
      log.push(`take ${kind}`);
      return quota(kind);
    },
    async refund(kind) {
      log.push(`refund ${kind}`);
    },
    async peek(kind) {
      log.push(`peek ${kind}`);
      return quota(kind);
    },
  };
  return { meter, log };
}

const settingsWith = (over: Partial<serverSettings.ServerSettings>) => async () => ({ ...serverSettings.DEFAULT_SERVER_SETTINGS, ...over });

describe('the server', () => {
  const ENV = { ...process.env };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    delete process.env.SUPABASE_URL;
    delete process.env.AI_MODEL;
    delete process.env.AI_MODEL_RECIPES;
    delete process.env.AI_EFFORT_RECIPES;
  });
  afterAll(() => {
    process.env = ENV;
  });
  beforeEach(() => {
    mockParse.mockReset();
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: REPLY });
  });
  const request = () => mockParse.mock.calls[0][0] as { model: string; output_config: { effort: string } };
  const switched = (s: Partial<app.FeatureSwitches>) => ({ ...serverSettings.DEFAULT_FEATURE_SWITCHES, ...s });

  test('a feature switched off is refused for everyone, before anything is counted or sent', async () => {
    const { meter, log } = fakeMeter('paid');
    const settings = settingsWith({ featureSwitches: switched({ ai_high_protein: 'off' }) });
    const accountFlags = async () => ({ tester: true, aiBlocked: false });
    const out = await handleApi('high-protein', REWRITE, { meter, settings, accountFlags });
    expect(out).toEqual({ status: 403, body: { error: server.FEATURE_OFF_MESSAGE, featureOff: true, feature: 'ai_high_protein' } });
    expect(log).toEqual([]);
    expect(mockParse).not.toHaveBeenCalled();
    const es = await handleApi('high-protein', { ...REWRITE, lang: 'es' }, { meter, settings });
    expect((es.body as { error: string }).error).toBe('Esta función está desactivada por ahora. Todo lo demás de Already Dinner sigue funcionando.');
  });

  test('a blocked account is refused every costly feature, YouTube search included', async () => {
    const { meter, log } = fakeMeter('paid');
    const ctx = { meter, settings: settingsWith({}), accountFlags: async () => ({ tester: false, aiBlocked: true }) };
    const out = await handleApi('high-protein', REWRITE, ctx);
    expect(out).toEqual({ status: 403, body: { error: AI_BLOCKED_MESSAGE, aiBlocked: true, feature: 'ai_high_protein' } });
    const yt = await handleApi('youtube-search', { query: 'tacos' }, ctx);
    expect(yt.status).toBe(403);
    expect(yt.body).toMatchObject({ aiBlocked: true, feature: 'youtube_search' });
    expect(log).toEqual([]);
    expect(mockParse).not.toHaveBeenCalled();
  });

  test('switches that can\'t be read block no one', async () => {
    const { meter } = fakeMeter('paid');
    const out = await handleApi('high-protein', REWRITE, { meter, settings: settingsWith({}), accountFlags: async () => undefined });
    expect(out.status).toBe(200);
  });

  test('testers only: a tester gets it on the free plan, anyone else is refused', async () => {
    const settings = settingsWith({ featureSwitches: switched({ ai_high_protein: 'testers' }) });
    const free = fakeMeter('free');
    const tester = await handleApi('high-protein', REWRITE, { meter: free.meter, settings, accountFlags: async () => ({ tester: true, aiBlocked: false }) });
    expect(tester.status).toBe(200);
    // No plan check for a tester (the high-protein rewrite is paid by default).
    expect(free.log).toEqual(['take ai']);

    const paid = fakeMeter('paid');
    for (const accountFlags of [async () => ({ tester: false, aiBlocked: false }), async () => undefined]) {
      const out = await handleApi('high-protein', REWRITE, { meter: paid.meter, settings, accountFlags });
      expect(out).toEqual({ status: 403, body: { error: server.TESTERS_ONLY_MESSAGE, testersOnly: true, feature: 'ai_high_protein' } });
    }
    expect(paid.log).toEqual([]);
  });

  test('a switched-on feature still checks the plan', async () => {
    const { meter } = fakeMeter('free');
    const out = await handleApi('high-protein', REWRITE, { meter, settings: settingsWith({}), accountFlags: async () => ({ tester: false, aiBlocked: false }) });
    expect(out.status).toBe(402);
  });

  test('the model the admin picked for a feature is the one asked', async () => {
    const { meter } = fakeMeter('paid');
    const settings = settingsWith({ aiModels: { ai_high_protein: { model: 'claude-sonnet-5-5', effort: 'high' } } });
    expect((await handleApi('high-protein', REWRITE, { meter, settings })).status).toBe(200);
    expect(request().model).toBe('claude-sonnet-5-5');
    expect(request().output_config.effort).toBe('high');

    // Another feature's pick doesn't touch this one.
    mockParse.mockClear();
    const other = settingsWith({ aiModels: { ai_ideas: { model: 'claude-opus-5-5', effort: 'high' } } });
    await handleApi('high-protein', REWRITE, { meter, settings: other });
    expect(request().model).toBe('claude-haiku-5-5');
    expect(request().output_config.effort).toBe('medium');
  });
});

describe('reading an account\'s switches on the server', () => {
  beforeEach(() => clearAccountFlagsCache());

  test('asks account_flags_of() once per 30 seconds, and treats a failure as no switches', async () => {
    const calls: string[] = [];
    const f = (async (url: string, init: RequestInit) => {
      calls.push(`${url} ${init.body}`);
      return new Response(JSON.stringify({ tester: true, ai_blocked: false }), { status: 200 });
    }) as unknown as typeof fetch;
    const sb = supabaseServer('https://x.supabase.co', 'sb_secret_k', f);
    expect(await sb.accountFlags('user-1')).toEqual({ tester: true, aiBlocked: false });
    expect(await sb.accountFlags('user-1')).toEqual({ tester: true, aiBlocked: false });
    expect(calls).toEqual(['https://x.supabase.co/rest/v1/rpc/account_flags_of {"p_user":"user-1"}']);

    clearAccountFlagsCache();
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const missing = (async () => new Response('{"code":"PGRST202"}', { status: 404 })) as unknown as typeof fetch;
    expect(await supabaseServer('https://x.supabase.co', 'k', missing).accountFlags('user-2')).toBeUndefined();
    warn.mockRestore();
  });

  test('a blocked account stays blocked through a failed read', async () => {
    let up = true;
    const f = (async () =>
      up ? new Response(JSON.stringify({ tester: false, ai_blocked: true }), { status: 200 }) : new Response('timeout', { status: 503 })) as unknown as typeof fetch;
    const sb = supabaseServer('https://x.supabase.co', 'k', f);
    const now = jest.spyOn(Date, 'now');
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      now.mockReturnValue(1_000_000);
      expect(await sb.accountFlags('user-3')).toEqual({ tester: false, aiBlocked: true });
      up = false;
      now.mockReturnValue(1_000_000 + 31_000);
      expect(await sb.accountFlags('user-3')).toEqual({ tester: false, aiBlocked: true });
      // Once it can be read again, the new answer counts.
      up = true;
      now.mockReturnValue(1_000_000 + 62_000);
      expect(await sb.accountFlags('user-3')).toEqual({ tester: false, aiBlocked: true });
    } finally {
      now.mockRestore();
      warn.mockRestore();
    }
  });
});

// ---------- The AI model for each feature ----------

describe('the AI model for each feature', () => {
  test('every model the admin can pick is priced, at the prices Admin shows', () => {
    for (const m of adminSettings.AI_MODEL_CHOICES) {
      expect(isPricedModel(m)).toBe(true);
      expect(MODEL_PRICES[m].input).toBe(adminSettings.AI_MODEL_INFO[m].input);
      expect(MODEL_PRICES[m].output).toBe(adminSettings.AI_MODEL_INFO[m].output);
    }
  });

  test('a pick wins over the Netlify settings; a picked model brings its own usual effort', () => {
    const env = { AI_MODEL_RECIPES: 'claude-opus-5-5', AI_EFFORT_RECIPES: 'high' };
    expect(aiModelFor('recipes', env)).toEqual({ model: 'claude-opus-5-5', effort: 'high' });
    expect(aiModelFor('recipes', env, { model: 'claude-haiku-5-5' })).toEqual({ model: 'claude-haiku-5-5', effort: 'medium' });
    expect(aiModelFor('recipes', env, { model: 'claude-sonnet-5-5', effort: 'medium' })).toEqual({ model: 'claude-sonnet-5-5', effort: 'medium' });
    // Only an effort: the server's model with that effort.
    expect(aiModelFor('recipes', env, { effort: 'low' })).toEqual({ model: 'claude-opus-5-5', effort: 'low' });
    // A model the server can't price is ignored.
    expect(aiModelFor('reading', {}, { model: 'gpt-9' })).toEqual({ model: 'claude-haiku-5-5', effort: 'low' });
  });

  test('Admin shows the model and effort the server will really use', () => {
    const envs: Record<string, string>[] = [{}, { AI_MODEL_RECIPES: 'claude-sonnet-5-5' }, { AI_MODEL: 'claude-opus-5-5', AI_EFFORT_RECIPES: 'high', AI_EFFORT_READING: 'medium' }];
    const picks: (adminSettings.ModelPick | undefined)[] = [
      undefined,
      { model: 'claude-haiku-5-5' },
      { model: 'claude-opus-5-5', effort: 'low' },
      { effort: 'high' },
    ];
    for (const env of envs) {
      for (const task of ['recipes', 'reading'] as const) {
        const serverDefault = aiModelFor(task, env);
        for (const pick of picks) expect(adminSettings.effectiveModel(task, pick, serverDefault)).toEqual(aiModelFor(task, env, pick));
      }
    }
  });

  test('every AI feature belongs to a group, and YouTube search and Spending (no AI) to none', () => {
    expect([...adminSettings.AI_FEATURE_IDS].sort()).toEqual(app.FEATURE_IDS.filter((id) => id !== 'youtube_search' && id !== 'spending' && id !== 'eating_out').sort());
  });
});

// ---------- Open apps hear about changes ----------

describe('watching app_settings', () => {
  function fakeRealtime() {
    const handlers: (() => void)[] = [];
    const log: string[] = [];
    const sb = {
      channel: (name: string) => {
        log.push(`channel ${name}`);
        const ch = {
          on: (_kind: string, filter: Record<string, string>, cb: () => void) => {
            log.push(`on ${filter.schema}.${filter.table}`);
            handlers.push(cb);
            return ch;
          },
          subscribe: () => {
            log.push('subscribe');
            return ch;
          },
        };
        return ch;
      },
      removeChannel: async () => {
        log.push('remove');
        handlers.length = 0;
        return 'ok';
      },
    } as unknown as RealtimeClient;
    return { sb, log, change: () => handlers.forEach((h) => h()) };
  }

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('several saves at once read the settings once, shortly after', () => {
    const rt = fakeRealtime();
    const onChange = jest.fn();
    const w = watchAppSettings(rt.sb, onChange, 800);
    w.start();
    w.start(); // already listening
    expect(rt.log).toEqual(['channel app-settings', 'on public.app_settings', 'subscribe']);
    rt.change();
    jest.advanceTimersByTime(500);
    rt.change();
    jest.advanceTimersByTime(799);
    expect(onChange).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  test('stops listening in the background, and a change waiting to be read is dropped', () => {
    const rt = fakeRealtime();
    const onChange = jest.fn();
    const w = watchAppSettings(rt.sb, onChange, 800);
    w.start();
    rt.change();
    w.stop();
    jest.advanceTimersByTime(2_000);
    expect(onChange).not.toHaveBeenCalled();
    expect(rt.log.at(-1)).toBe('remove');
    // Back in front: listening again.
    w.start();
    rt.change();
    jest.advanceTimersByTime(800);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

// ---------- Deleting an account ----------

const ADMIN = '00000000-0000-4000-8000-000000000001';
const TARGET = '00000000-0000-4000-8000-0000000000aa';
const OTHER_ADMIN = '00000000-0000-4000-8000-0000000000bb';

function deleteHarness(
  opts: {
    billing?: { stripe_customer_id: string; subscription_status: string | null } | null;
    /** Replaces the billing lookup (e.g. the real one over a fake Supabase). */
    billingRow?: AccountsBackend['billingRow'];
    subs?: { id: string; status: string }[];
    stripe?: boolean;
    prepareMissing?: boolean;
    stripeFails?: boolean;
  } = {},
) {
  const log: string[] = [];
  const activity: Parameters<ActivityWriter>[0][] = [];
  const accounts = new Map([
    [TARGET, { id: TARGET, email: 'Cook@Example.com' }],
    [OTHER_ADMIN, { id: OTHER_ADMIN, email: 'boss@example.com' }],
  ]);
  const backend: AccountsBackend = {
    authUser: async (id) => accounts.get(id) ?? null,
    isAdmin: async (id) => id === ADMIN || id === OTHER_ADMIN,
    billingRow: opts.billingRow ?? (async () => opts.billing ?? null),
    prepare: async (id) => {
      if (opts.prepareMissing) throw new MissingMigrationError('Run 0019');
      log.push(`prepare ${id}`);
      return { found: true, household_left: true, household_removed: false, members_left: 2 };
    },
    deleteAuthUser: async (id) => {
      log.push(`delete ${id}`);
      accounts.delete(id);
    },
  };
  const stripe: DeleteStripeApi = {
    subscriptions: {
      list: async (params) => {
        log.push(`list ${params.customer} ${params.status}`);
        return { data: (opts.subs ?? []) as Stripe.Subscription[], has_more: false } as Page<Stripe.Subscription>;
      },
      cancel: async (id) => {
        if (opts.stripeFails) throw Object.assign(new Error('No such subscription'), { type: 'StripeInvalidRequestError' });
        log.push(`cancel ${id}`);
        return {} as Stripe.Subscription;
      },
    },
    customers: {
      del: async (id) => {
        log.push(`del ${id}`);
        return {};
      },
    },
  };
  const fetcher = (async () => new Response(JSON.stringify({ id: ADMIN, email: 'me@example.com' }), { status: 200 })) as unknown as typeof fetch;
  const deps = {
    supabaseUrl: 'https://x.supabase.co',
    anonKey: 'anon',
    secretKey: 'sb_secret_k',
    stripe: opts.stripe === false ? null : stripe,
    fetcher,
    backend,
    log: (async (e) => {
      activity.push(e);
    }) as ActivityWriter,
  };
  const send = (body: unknown, auth = true) =>
    handleDeleteAccount(
      new Request('https://app.test/api/admin/delete-account', {
        method: 'POST',
        headers: auth ? { authorization: 'Bearer token' } : {},
        body: JSON.stringify(body),
      }),
      deps,
    );
  return { send, log, activity, accounts };
}

describe('deleting an account', () => {
  const consoleError = jest.spyOn(console, 'error');
  beforeEach(() => consoleError.mockImplementation(() => {}));
  afterAll(() => consoleError.mockRestore());

  test('reads what was asked: an account id, the confirmation, and whether to delete them in Stripe', () => {
    expect(parseDeleteInput({ user: TARGET.toUpperCase(), confirm: 'x' })).toEqual({ user: TARGET, confirm: 'x', deleteStripeCustomer: false });
    expect(parseDeleteInput({ user: TARGET, confirm: 'x', deleteStripeCustomer: 'yes' })?.deleteStripeCustomer).toBe(false);
    expect(parseDeleteInput({ user: 'not-a-uuid', confirm: 'x' })).toBeNull();
    expect(parseDeleteInput({ user: TARGET })).toBeNull();
    expect(confirmMatches(' cook@example.COM ', { id: TARGET, email: 'Cook@Example.com' })).toBe(true);
    expect(confirmMatches('cook@example', { id: TARGET, email: 'Cook@Example.com' })).toBe(false);
    expect(confirmMatches(TARGET, { id: TARGET, email: null })).toBe(true);
    expect(confirmMatches('', { id: TARGET, email: null })).toBe(false);
  });

  test('cancels their subscription, takes them out of their household, deletes the sign-in, then logs it without the email', async () => {
    const h = deleteHarness({
      billing: { stripe_customer_id: 'cus_1', subscription_status: 'active' },
      subs: [
        { id: 'sub_live', status: 'active' },
        { id: 'sub_old', status: 'canceled' },
      ],
    });
    const out = await h.send({ user: TARGET, confirm: 'cook@example.com', deleteStripeCustomer: true });
    expect(out).toEqual({
      status: 200,
      body: { deleted: true, subscriptions_cancelled: 1, stripe_customer_deleted: true, household_left: true, household_removed: false, members_left: 2 },
    });
    expect(h.log).toEqual(['list cus_1 all', 'cancel sub_live', 'del cus_1', `prepare ${TARGET}`, `delete ${TARGET}`]);
    expect(h.activity).toEqual([
      {
        actorId: ADMIN,
        action: 'delete_account',
        target: TARGET,
        detail: { subscriptions_cancelled: 1, stripe_customer_deleted: true, household_left: true, household_removed: false, members_left: 2 },
      },
    ]);
    expect(JSON.stringify(h.activity)).not.toMatch(/example\.com/i);
  });

  test('refuses before changing anything: signed out, not admin-confirmed, wrong email, an admin, or yourself', async () => {
    const h = deleteHarness({ billing: { stripe_customer_id: 'cus_1', subscription_status: 'active' }, subs: [{ id: 'sub_live', status: 'active' }] });
    expect((await h.send({ user: TARGET, confirm: 'cook@example.com' }, false)).status).toBe(401);
    expect(await h.send({ user: TARGET, confirm: 'someone@example.com' })).toEqual({ status: 400, body: { error: 'Type their email exactly to confirm.' } });
    expect((await h.send({ user: OTHER_ADMIN, confirm: 'boss@example.com' })).status).toBe(400);
    expect((await h.send({ user: ADMIN, confirm: 'me@example.com' })).body).toEqual({ error: 'You can’t delete your own account here.' });
    expect((await h.send({ user: '00000000-0000-4000-8000-0000000000cc', confirm: 'x' })).status).toBe(404);
    expect(h.log).toEqual([]);
  });

  test('if Stripe fails, nothing is deleted', async () => {
    const h = deleteHarness({ billing: { stripe_customer_id: 'cus_1', subscription_status: 'active' }, subs: [{ id: 'sub_live', status: 'active' }], stripeFails: true });
    const out = await h.send({ user: TARGET, confirm: 'cook@example.com' });
    expect(out.status).toBe(502);
    expect((out.body as { error: string }).error).toMatch(/No such subscription.*wasn’t deleted/);
    expect(h.log).toEqual(['list cus_1 all']);
    expect(h.accounts.has(TARGET)).toBe(true);
  });

  test('a running subscription without Stripe connected: refused, so no one is charged after their account is gone', async () => {
    const h = deleteHarness({ billing: { stripe_customer_id: 'cus_1', subscription_status: 'past_due' }, stripe: false });
    expect((await h.send({ user: TARGET, confirm: 'cook@example.com' })).status).toBe(503);
    expect(h.log).toEqual([]);
    // A subscription that already ended is fine without Stripe.
    const ended = deleteHarness({ billing: { stripe_customer_id: 'cus_1', subscription_status: 'canceled' }, stripe: false });
    expect((await ended.send({ user: TARGET, confirm: 'cook@example.com' })).status).toBe(200);
  });

  test("if their billing can't be read, nothing is deleted (they may still be paying)", async () => {
    const h = deleteHarness({
      billingRow: async () => {
        throw new Error('billing_customers 503');
      },
      subs: [{ id: 'sub_live', status: 'active' }],
    });
    const out = await h.send({ user: TARGET, confirm: 'cook@example.com' });
    expect(out).toEqual({ status: 502, body: { error: 'Couldn’t check their billing, so the account wasn’t deleted. Try again in a minute.' } });
    expect(h.log).toEqual([]);
    expect(h.accounts.has(TARGET)).toBe(true);
    expect(h.activity).toEqual([]);
  });

  test('billing never set up (no billing_customers table, before 0009): goes ahead; any other failure stops it', async () => {
    const supabase = (status: number, body: unknown) =>
      supabaseAccountsBackend('https://x.supabase.co', 'sb_secret_k', (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch);
    for (const [status, body] of [
      [404, { code: 'PGRST205', message: "Could not find the table 'public.billing_customers'" }],
      [400, { code: '42P01', message: 'relation "public.billing_customers" does not exist' }],
    ] as const) {
      const backend = supabase(status, body);
      expect(await backend.billingRow(TARGET)).toBeNull();
      const h = deleteHarness({ billingRow: backend.billingRow });
      expect((await h.send({ user: TARGET, confirm: 'cook@example.com' })).status).toBe(200);
      expect(h.log).toEqual([`prepare ${TARGET}`, `delete ${TARGET}`]);
    }
    for (const [status, body] of [
      [503, { message: 'upstream timeout' }],
      [401, { code: 'PGRST301', message: 'JWT expired' }],
    ] as const) {
      const backend = supabase(status, body);
      await expect(backend.billingRow(TARGET)).rejects.toThrow(String(status));
      const h = deleteHarness({ billingRow: backend.billingRow });
      expect((await h.send({ user: TARGET, confirm: 'cook@example.com' })).status).toBe(502);
      expect(h.log).toEqual([]);
    }
    // Found: the row comes back as it is.
    const found = supabase(200, [{ stripe_customer_id: 'cus_1', subscription_status: 'active' }]);
    expect(await found.billingRow(TARGET)).toEqual({ stripe_customer_id: 'cus_1', subscription_status: 'active' });
  });

  test('before 0019 is run: says so, and the sign-in is kept', async () => {
    const h = deleteHarness({ prepareMissing: true });
    const out = await h.send({ user: TARGET, confirm: 'cook@example.com' });
    expect(out).toEqual({ status: 503, body: { error: 'Run 0019' } });
    expect(h.accounts.has(TARGET)).toBe(true);
  });

  test('subscription states that can still charge someone', () => {
    for (const s of ['active', 'trialing', 'past_due', 'unpaid', 'incomplete', 'paused']) expect(stillRunning(s)).toBe(true);
    for (const s of ['canceled', 'incomplete_expired', null, undefined, '']) expect(stillRunning(s)).toBe(false);
  });
});

describe('what Admin says about deleting', () => {
  const base = { id: 'u1', billing: null, household: null } as Pick<UserDetail, 'billing' | 'household' | 'id'>;
  const billing = (status: string): UserDetail['billing'] => ({
    stripe_customer_id: 'cus_1',
    stripe_subscription_id: 'sub_1',
    subscription_status: status,
    cancel_at_period_end: false,
    current_period_end: null,
    updated_at: null,
  });
  const household = (others: number): UserDetail['household'] => ({
    id: 'h1',
    name: 'Home',
    created_at: '2026-01-01',
    created_it: true,
    members: [{ user_id: 'u1', email: null, display_name: 'Me', joined_at: '2026-01-01' }, ...Array.from({ length: others }, (_, i) => ({ user_id: `o${i}`, email: null, display_name: `O${i}`, joined_at: '2026-01-01' }))],
  });

  test('the confirm lists what will happen', () => {
    const plain = deleteEffects(base).join('\n');
    expect(plain).toMatch(/sign-in is deleted/);
    expect(plain).not.toMatch(/Stripe subscription/);
    const paying = deleteEffects({ ...base, billing: billing('active'), plan_status: { plan: 'family', source: 'own' } } as never).join('\n');
    expect(paying).toMatch(/Stripe subscription \(active\) is cancelled now/);
    expect(paying).toMatch(/Family plan: everyone else in it goes back to free/);
    expect(deleteEffects({ ...base, billing: billing('canceled') }).join('\n')).toMatch(/past payments stay in Stripe/);
    expect(deleteEffects({ ...base, household: household(0) }).join('\n')).toMatch(/household “Home” is deleted/);
    expect(deleteEffects({ ...base, household: household(2) }).join('\n')).toMatch(/The 2 other members keep it/);
    expect(deleteEffects({ ...base, household: household(1) }).join('\n')).toMatch(/The 1 other member keeps it/);
  });

  test('and what happened', () => {
    expect(deletedText({ deleted: true, subscriptions_cancelled: 1, stripe_customer_deleted: true, household_left: true, household_removed: false, members_left: 1 })).toBe(
      'Deleted. 1 Stripe subscription cancelled. The Stripe customer was deleted too. They left their household; 1 member still in it.',
    );
    expect(deletedText({ deleted: true, subscriptions_cancelled: 0, stripe_customer_deleted: false, household_left: true, household_removed: true, members_left: 0 })).toBe(
      'Deleted. Their household was deleted (no one else was in it).',
    );
  });

  test('the activity log in plain words', () => {
    expect(describeActivity({ action: 'tester_on', detail: {} })).toBe('Made them a tester');
    expect(describeActivity({ action: 'tester_off', detail: {} })).toBe('Took them off the testers');
    expect(describeActivity({ action: 'ai_block', detail: { note: 'spam' } })).toBe('Blocked them from AI features and YouTube search (“spam”)');
    expect(describeActivity({ action: 'ai_unblock', detail: {} })).toBe('Let them use AI features again');
    expect(describeActivity({ action: 'delete_account', detail: { subscriptions_cancelled: 1, stripe_customer_deleted: false, household_left: true } })).toBe(
      'Deleted the account (cancelled 1 Stripe subscription, took them out of their household)',
    );
    expect(describeActivity({ action: 'delete_account', detail: {} })).toBe('Deleted the account');
  });

  test('settings changes in plain words', () => {
    const setting = (key: string, old: unknown, next: unknown) => describeActivity({ action: 'setting', detail: { key, old, new: next } });
    expect(setting('feature_switches', null, { receipt_scan: 'off', food_photo: 'testers' })).toBe('Features on or off: Receipt scanning → off, Food photos → testers only');
    expect(setting('ai_models', {}, { ai_ideas: { model: 'claude-sonnet-5-5', effort: 'high' } })).toBe('AI models: AI recipe ideas → Sonnet 5.5, high effort');
    expect(setting('ai_models', { ai_ideas: { model: 'claude-sonnet-5-5', effort: 'high' } }, {})).toBe('AI models: AI recipe ideas → server default');
  });
});
