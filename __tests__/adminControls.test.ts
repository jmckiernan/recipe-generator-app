// Admin controls: the app and server read the admin's settings the same way, the AI
// pause and daily spending cap stop AI requests before anything is counted or sent,
// the trial length and invite rules come from Admin, paid time the admin gave counts as
// paid, and the Admin screens describe accounts and the activity log in plain words.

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

import { handleApi } from '../server/core';
import * as serverSettings from '../server/settings';
import { dailyRequestCap as serverCap, EST_AI_COST_PER_REQUEST_USD } from '../server/aiCost';
import { chooseTrialDays, MAX_TRIAL_DAYS } from '../server/billing';
import { PAUSED_ME, PAUSED_REDEEM, redeemReferral, referralMe, REFERRAL_RULES, type ReferralStore } from '../server/referral';
import { giftOnlyPaid, type Reader } from '../server/adminStats';
import type { Meter, Quota, QuotaKind } from '../server/limits';
import * as app from '../src/domain/adminSettings';
import { currentPlan, summarizePlan } from '../src/domain/plan';
import { describeActivity, planLine, type UserDetail, usageToday } from '../src/domain/adminUsers';

// ---------- The app and the server read settings the same way ----------

describe('settings', () => {
  const odd: unknown[] = [undefined, null, 'x', 3, -1, 1.5, 731, 730, 0, [], {}, { paused: 'yes' }, { enabled: false, bonusDays: 14 }];

  test('the same keys, defaults and ranges on both sides', () => {
    const { paidFeatures, ...rest } = serverSettings.SETTING_KEYS;
    expect(paidFeatures).toBe('paid_features');
    expect(rest).toEqual(app.ADMIN_SETTING_KEYS);
    expect(app.TRIAL_DAYS_RANGE).toEqual(serverSettings.TRIAL_DAYS_RANGE);
    expect(app.DEFAULT_REFERRAL_SETTINGS).toEqual(serverSettings.DEFAULT_REFERRAL_SETTINGS);
    expect(app.REFERRAL_RANGES).toEqual(serverSettings.REFERRAL_RANGES);
    expect(app.DEFAULT_AI_PAUSE).toEqual(serverSettings.DEFAULT_AI_PAUSE);
    expect(app.AI_PAUSE_MESSAGE_MAX).toBe(serverSettings.AI_PAUSE_MESSAGE_MAX);
    expect(app.DEFAULT_PAUSE_MESSAGE).toBe(serverSettings.DEFAULT_PAUSE_MESSAGE);
    expect(app.AI_BUDGET_RANGE).toEqual(serverSettings.AI_BUDGET_RANGE);
    expect(app.DEFAULT_BILLING_SETTINGS).toEqual(serverSettings.DEFAULT_BILLING_SETTINGS);
    expect(app.GRACE_DAYS_RANGE).toEqual(serverSettings.GRACE_DAYS_RANGE);
  });

  test('the same reading of any saved value', () => {
    for (const v of odd) {
      expect(app.parseTrialDaysSetting(v)).toEqual(serverSettings.parseTrialDaysSetting(v));
      expect(app.parseReferralSettings(v)).toEqual(serverSettings.parseReferralSettings(v));
      expect(app.parseAiPause(v)).toEqual(serverSettings.parseAiPause(v));
      expect(app.parseAiBudget(v)).toEqual(serverSettings.parseAiBudget(v));
      expect(app.parseBillingSettings(v)).toEqual(serverSettings.parseBillingSettings(v));
    }
  });

  test('trial days: a whole number in range, otherwise "use the Netlify setting"', () => {
    expect(app.parseTrialDaysSetting(14)).toBe(14);
    expect(app.parseTrialDaysSetting(0)).toBe(0);
    expect(app.parseTrialDaysSetting('netlify')).toBeNull();
    expect(app.parseTrialDaysSetting(731)).toBeNull();
    expect(app.parseTrialDaysSetting(2.5)).toBeNull();
  });

  test('invite rules keep good fields and default the rest', () => {
    expect(app.parseReferralSettings({ enabled: false, bonusDays: 14, maxAccountAgeDays: 0, maxRewardsPerYear: 3 })).toEqual({
      enabled: false,
      bonusDays: 14,
      maxAccountAgeDays: 7,
      maxRewardsPerYear: 3,
    });
    expect(serverSettings.DEFAULT_REFERRAL_SETTINGS).toEqual({ enabled: true, ...REFERRAL_RULES });
  });

  test('the pause message is trimmed and capped', () => {
    const long = 'x'.repeat(400);
    expect(app.parseAiPause({ paused: true, message: `  Back soon  `, messageEs: long })).toEqual({ paused: true, message: 'Back soon', messageEs: 'x'.repeat(300) });
  });

  test('all settings from the rows, ignoring others', () => {
    const rows = [
      { key: 'trial_days', value: 30 },
      { key: 'ai_pause', value: { paused: true } },
      { key: 'ai_daily_budget_usd', value: 25 },
      { key: 'ai_offer_min_good_matches', value: 3 },
    ];
    expect(app.parseAdminSettings(rows)).toEqual({
      trialDays: 30,
      referral: app.DEFAULT_REFERRAL_SETTINGS,
      aiPause: { paused: true, message: '', messageEs: '' },
      aiDailyBudgetUsd: 25,
      billing: app.DEFAULT_BILLING_SETTINGS,
    });
    const s = serverSettings.parseServerSettings(rows);
    expect(s.trialDays).toBe(30);
    expect(s.aiPause.paused).toBe(true);
    expect(s.aiDailyBudgetUsd).toBe(25);
    expect(serverSettings.parseServerSettings([])).toEqual(serverSettings.DEFAULT_SERVER_SETTINGS);
  });

  test('typed numbers', () => {
    expect(app.checkWhole(' 12 ', { min: 0, max: 20 })).toEqual({ ok: true, value: 12 });
    expect(app.checkWhole('21', { min: 0, max: 20 }).ok).toBe(false);
    expect(app.checkWhole('1.5', { min: 0, max: 20 }).ok).toBe(false);
    expect(app.checkWhole('', { min: 0, max: 20 }).ok).toBe(false);
  });

  test('the spending cap in requests, the same on both sides', () => {
    expect(EST_AI_COST_PER_REQUEST_USD).toBeCloseTo(0.062, 6);
    expect(serverCap(0)).toBe(0);
    expect(serverCap(1)).toBe(16);
    expect(serverCap(10)).toBe(161);
    // At least one request for any cap.
    expect(serverCap(1, 5)).toBe(1);
    for (const b of [0, 1, 5, 10, 25, 100, 12345]) expect(app.dailyRequestCap(b, EST_AI_COST_PER_REQUEST_USD)).toBe(serverCap(b));
  });
});

describe('the server reads settings once a minute', () => {
  afterEach(() => serverSettings.clearSettingsCache());

  test('one read per minute per project, defaults when it fails', async () => {
    let reads = 0;
    const f = (async () => {
      reads += 1;
      return Response.json([{ key: 'ai_pause', value: { paused: true, message: 'Maintenance' } }]);
    }) as unknown as typeof fetch;
    const read = serverSettings.settingsReader('https://a.supabase.co', 'k', f);
    expect((await read()).aiPause).toEqual({ paused: true, message: 'Maintenance', messageEs: '' });
    await read();
    expect(reads).toBe(1);

    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    const broken = serverSettings.settingsReader('https://b.supabase.co', 'k', (async () => new Response('no', { status: 500 })) as unknown as typeof fetch);
    expect(await broken()).toEqual(serverSettings.DEFAULT_SERVER_SETTINGS);
    err.mockRestore();
  });

  test('the pause message in the app language', () => {
    expect(serverSettings.pauseMessage({ paused: true, message: '', messageEs: '' }, 'en')).toBe(serverSettings.DEFAULT_PAUSE_MESSAGE);
    expect(serverSettings.pauseMessage({ paused: true, message: 'Back at 5', messageEs: '' }, 'es')).toBe('Back at 5');
    expect(serverSettings.pauseMessage({ paused: true, message: 'Back at 5', messageEs: 'Volvemos a las 5' }, 'es')).toBe('Volvemos a las 5');
  });
});

// ---------- Pausing AI and the spending cap ----------

function fakeMeter() {
  const log: string[] = [];
  const quota = (kind: QuotaKind): Quota => ({ allowed: true, plan: 'paid', kind, used: 1, limit: 200 });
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
const IDEAS = { inventory: [{ name: 'eggs' }], count: 1 };

describe('AI stops for everyone when the admin says so', () => {
  const ENV = { ...process.env };
  beforeAll(() => {
    process.env.ANTHROPIC_API_KEY = 'test';
    delete process.env.SUPABASE_URL;
  });
  afterAll(() => {
    process.env = ENV;
  });
  beforeEach(() => mockParse.mockReset());

  test('paused: 503 with the message, nothing counted or sent', async () => {
    const { meter, log } = fakeMeter();
    const out = await handleApi('recipes', IDEAS, { meter, settings: settingsWith({ aiPause: { paused: true, message: '', messageEs: '' } }) });
    expect(out.status).toBe(503);
    expect(out.body).toEqual({ error: serverSettings.DEFAULT_PAUSE_MESSAGE, aiPaused: true });
    expect(log).toEqual([]);
    expect(mockParse).not.toHaveBeenCalled();
  });

  test('paused, in Spanish: the standard Spanish words, or the admin’s', async () => {
    const paused = (messageEs: string) => settingsWith({ aiPause: { paused: true, message: '', messageEs } });
    const std = await handleApi('recipes', { ...IDEAS, lang: 'es' }, { settings: paused('') });
    expect((std.body as { error: string }).error).toMatch(/^Las funciones de IA están en una pausa corta/);
    const own = await handleApi('recipes', { ...IDEAS, lang: 'es' }, { settings: paused('Volvemos pronto') });
    expect((own.body as { error: string }).error).toBe('Volvemos pronto');
  });

  test('over the daily cap: 503 until midnight UTC', async () => {
    const { meter, log } = fakeMeter();
    const settings = settingsWith({ aiDailyBudgetUsd: 1 });
    const over = await handleApi('food-photo', { image: 'x' }, { meter, settings, aiUsedToday: async () => 16 });
    expect(over.status).toBe(503);
    expect(over.body).toEqual({ error: serverSettings.AI_BUDGET_MESSAGE, aiBudget: true });
    expect(log).toEqual([]);
    const es = await handleApi('food-photo', { image: 'x', lang: 'es' }, { settings, aiUsedToday: async () => 16 });
    expect((es.body as { error: string }).error).toMatch(/^Las funciones de IA llegaron al límite de hoy/);
  });

  test('under the cap, no cap, or the total unreadable: AI goes ahead', async () => {
    const reply = { recipes: [] };
    mockParse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: reply });
    for (const ctx of [
      { settings: settingsWith({ aiDailyBudgetUsd: 1 }), aiUsedToday: async () => 15 },
      { settings: settingsWith({ aiDailyBudgetUsd: 0 }), aiUsedToday: async () => 99_999 },
      { settings: settingsWith({ aiDailyBudgetUsd: 1 }), aiUsedToday: async () => undefined },
    ]) {
      const { meter, log } = fakeMeter();
      const out = await handleApi('recipes', IDEAS, { meter, ...ctx });
      expect(out.status).not.toBe(503);
      expect(log).toContain('take ai');
    }
  });

  test('YouTube search isn’t AI: the pause doesn’t touch it', async () => {
    const { meter } = fakeMeter();
    const out = await handleApi('youtube-search', { query: '' }, { meter, settings: settingsWith({ aiPause: { paused: true, message: '', messageEs: '' } }) });
    expect((out.body as { aiPaused?: boolean }).aiPaused).toBeUndefined();
  });
});

// ---------- Trial length and invites ----------

describe('the free trial at checkout', () => {
  test('the admin’s days win; otherwise STRIPE_TRIAL_DAYS', () => {
    expect(chooseTrialDays(14, '7')).toBe(14);
    expect(chooseTrialDays(0, '7')).toBe(0);
    expect(chooseTrialDays(null, '7')).toBe(7);
    expect(chooseTrialDays(null, undefined)).toBe(0);
    expect(chooseTrialDays(5000, undefined)).toBe(MAX_TRIAL_DAYS);
  });
});

describe('invites turned off', () => {
  const store = new Proxy({} as ReferralStore, {
    get: () => () => {
      throw new Error('the store should not be used while invites are paused');
    },
  });

  test('no invite card, and codes wait (the app keeps them for later)', async () => {
    expect(await referralMe({ store, paused: true }, { id: 'u1' })).toBe(PAUSED_ME);
    const user = { id: 'u2', createdAt: new Date().toISOString(), emailConfirmedAt: new Date().toISOString() };
    expect(await redeemReferral({ store, paused: true }, user, { code: 'abcdefghjk' })).toBe(PAUSED_REDEEM);
    expect(PAUSED_REDEEM.status).toBe(503);
  });
});

// ---------- Paid time the admin gave ----------

describe('paid time the admin gave', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const later = '2027-01-14T12:00:00Z';
  const earlier = '2026-12-01T00:00:00Z';

  test('counts as paid while it runs', () => {
    expect(currentPlan(null, null, now, later)).toBe('paid');
    expect(currentPlan({ plan: 'free', paid_until: null }, null, now, earlier)).toBe('free');
    expect(currentPlan(null, null, now)).toBe('free');
  });

  test('the Plan screen says it is a gift and offers what paying adds', () => {
    const base = { plan: null, limits: [], usage: [], billing: null, now };
    const gift = summarizePlan({ ...base, giftUntil: later });
    expect(gift.plan).toBe('paid');
    expect(gift.onGift).toBe(true);
    expect(gift.giftUntil?.toISOString()).toBe('2027-01-14T12:00:00.000Z');
    expect(gift.usage.find((u) => u.kind === 'ai')?.limit).toBe(200);
    const over = summarizePlan({ ...base, giftUntil: earlier });
    expect(over).toMatchObject({ plan: 'free', onGift: false, giftUntil: null });
    // Paying as well: the subscription is what counts.
    const paying = summarizePlan({ ...base, plan: { plan: 'paid', paid_until: null }, giftUntil: later });
    expect(paying.onGift).toBe(false);
  });

  test('Stats count people paid only by a gift', async () => {
    const g = (id: string) => ({ user_id: `00000000-0000-0000-0000-00000000000${id}` });
    const reader: Reader = {
      async rows<T>(table: string): Promise<T[]> {
        if (table === 'plan_grants') return [g('1'), g('2'), g('3'), { user_id: 'not-a-uuid' }] as T[];
        if (table === 'referral_rewards') return [g('2')] as T[];
        return [];
      },
      async count(_table, filter) {
        // Account 3 also pays.
        return filter?.includes('00000000-0000-0000-0000-000000000003') ? 1 : 0;
      },
      async signupTimes() {
        return { times: [], truncated: false };
      },
    };
    expect(await giftOnlyPaid(reader, now.toISOString(), 'plan=eq.paid')).toBe(1);
  });
});

// ---------- The Admin screens' words ----------

const detail = (over: Partial<UserDetail> = {}): UserDetail => ({
  id: 'u1',
  email: 'sam@example.com',
  created_at: '2026-11-01T00:00:00Z',
  last_sign_in_at: '2026-12-14T00:00:00Z',
  email_confirmed_at: '2026-11-01T00:00:00Z',
  is_admin: false,
  paid_reason: null,
  plan: null,
  billing: null,
  gift: null,
  invite: { code: null, bonus_until: null, weeks: 0, friends_joined: 0, invited_by: null },
  usage_today: [],
  ai_last_30_days: 0,
  last_active_day: null,
  household: null,
  activity: [],
  ...over,
});

describe('an account in plain words', () => {
  const now = new Date('2026-12-15T12:00:00Z');

  test('free, gift, invite and subscriptions', () => {
    expect(planLine(detail(), now)).toEqual({ paid: false, line: 'Free' });
    expect(planLine(detail({ paid_reason: 'gift', gift: { paid_until: '2027-01-14T00:00:00Z', note: '', updated_at: null, granted_by_email: null } }), now)).toEqual({
      paid: true,
      line: 'Paid · time you gave, until Jan 14, 2027',
    });
    expect(planLine(detail({ gift: { paid_until: '2026-12-01T00:00:00Z', note: '', updated_at: null, granted_by_email: null } }), now).line).toBe(
      'Free (time you gave ended Dec 1, 2026)',
    );
    expect(planLine(detail({ paid_reason: 'invite', invite: { ...detail().invite, bonus_until: '2026-12-20T00:00:00Z' } }), now).line).toBe(
      'Paid · free time from an invite, until Dec 20, 2026',
    );
    const billing = {
      stripe_customer_id: 'cus_1',
      stripe_subscription_id: 'sub_1',
      subscription_status: 'active',
      cancel_at_period_end: false,
      current_period_end: '2027-01-05T00:00:00Z',
      updated_at: null,
    };
    expect(planLine(detail({ paid_reason: 'plan', billing }), now).line).toBe('Paid · subscription, renews Jan 5, 2027');
    expect(planLine(detail({ paid_reason: 'plan', billing: { ...billing, cancel_at_period_end: true } }), now).line).toBe('Paid · subscription, cancelled, ends Jan 5, 2027');
    expect(planLine(detail({ paid_reason: 'plan', billing: { ...billing, subscription_status: 'trialing' } }), now).line).toBe('Paid · Stripe free trial, first payment Jan 5, 2027');
    expect(planLine(detail({ billing: { ...billing, subscription_status: 'canceled' } }), now).line).toBe('Free · subscription cancelled');
  });

  test("today's usage against the right plan's limits", () => {
    const limits = [
      { plan: 'free', kind: 'ai', daily_limit: 20 },
      { plan: 'paid', kind: 'ai', daily_limit: 200 },
      { plan: 'free', kind: 'youtube_search', daily_limit: 5 },
    ];
    const d = detail({
      usage_today: [
        { kind: 'ai', used: 3 },
        { kind: 'ai_reset', used: 20 },
      ],
    });
    expect(usageToday(d, limits)).toEqual([
      { kind: 'ai', label: 'AI requests', used: 3, reset: 20, limit: 20 },
      { kind: 'youtube_search', label: 'YouTube searches', used: 0, reset: 0, limit: 5 },
    ]);
    expect(usageToday({ ...d, paid_reason: 'gift' }, limits)[0].limit).toBe(200);
    expect(usageToday({ ...d, paid_reason: 'gift' }, limits)[1].limit).toBeNull();
  });
});

describe('the activity log in plain words', () => {
  const say = (action: string, detail: Record<string, unknown>) => describeActivity({ action, detail });

  test('settings', () => {
    expect(say('setting', { key: 'trial_days', old: null, new: 14 })).toBe('Free trial: the Netlify setting → 14 days');
    expect(say('setting', { key: 'trial_days', old: 14, new: 'netlify' })).toBe('Free trial: 14 days → the Netlify setting');
    expect(say('setting', { key: 'ai_pause', old: null, new: { paused: true } })).toBe('Paused all AI features');
    expect(say('setting', { key: 'ai_pause', old: { paused: true }, new: { paused: false } })).toBe('Turned AI features back on');
    expect(say('setting', { key: 'ai_daily_budget_usd', old: 0, new: 25 })).toBe('Daily AI spending cap: no cap → $25 a day');
    expect(say('setting', { key: 'referral_rules', old: null, new: { enabled: false, bonusDays: 14 } })).toBe('Invites: turned off, free days 7 → 14');
    expect(say('setting', { key: 'paid_features', old: null, new: { receipt_scan: 'paid' } })).toBe('Free and paid features: Receipt scanning → paid');
    expect(say('setting', { key: 'ai_offer_min_good_matches', old: 3, new: 5 })).toBe('When to offer AI ideas: 3 → 5 good matches');
  });

  test('limits, gifts and resets', () => {
    expect(say('plan_limit', { plan: 'free', kind: 'ai', old: 20, new: 10 })).toBe('Daily limit, free plan, AI requests: 20 → 10');
    expect(say('gift_paid', { days: 30, new_until: '2027-01-14T00:00:00Z', note: 'Sorry about the outage' })).toBe(
      'Gave 30 days of paid time, until Jan 14, 2027 (“Sorry about the outage”)',
    );
    expect(say('end_gift', { old_until: '2027-01-14T00:00:00Z' })).toBe('Ended the paid time you gave (it ran until Jan 14, 2027)');
    expect(say('reset_usage', { kind: null, cleared: [{ kind: 'ai', used: 20 }] })).toBe("Reset today's limits: AI requests (20 used)");
    expect(say('reset_usage', { kind: 'ai', cleared: [] })).toBe("Reset today's limits (nothing was used yet)");
    expect(say('something_new', {})).toBe('something new');
  });
});
