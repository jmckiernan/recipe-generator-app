// Invite a friend: codes, the redeem rules, free-week entitlement, and how it
// behaves before migration 0012 exists. No network: Supabase is faked.

import { signedInUser } from '../server/auth';
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  decideRedemption,
  generateCode,
  isMissing,
  normalizeCode,
  NOT_YET,
  REDEEM_REPLIES,
  REFERRAL_RULES,
  type RedeemFacts,
  type RedeemStatus,
  redeemReferral,
  referralMe,
  type ReferralRules,
  type ReferralStore,
  ReferralsUnavailable,
  supabaseReferralStore,
} from '../server/referral';
import { inviteOnlyPaid, type Reader } from '../server/adminStats';
import { bonusActive, bonusLine, inviteCountsLine, inviteMessage, inviteUrl, normalizeInviteCode, redeemOutcome } from '../src/domain/referral';
import { DEFAULT_LIMITS, summarizePlan } from '../src/domain/plan';

const NOW = new Date('2026-12-13T12:00:00Z');
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY).toISOString();

const ALICE = '11111111-1111-4111-8111-111111111111'; // referrer
const BOB = '22222222-2222-4222-8222-222222222222'; // new friend
const CAROL = '33333333-3333-4333-8333-333333333333';

// ---------- Codes ----------

describe('invite codes', () => {
  test('are 10 characters from an alphabet without look-alikes', () => {
    for (let i = 0; i < 200; i++) {
      const c = generateCode();
      expect(c).toHaveLength(CODE_LENGTH);
      expect([...c].every((ch) => CODE_ALPHABET.includes(ch))).toBe(true);
      expect(normalizeCode(c)).toBe(c);
    }
    expect(CODE_ALPHABET).not.toMatch(/[01ilo]/);
  });

  test('are random enough not to repeat', () => {
    const seen = new Set(Array.from({ length: 2000 }, () => generateCode()));
    expect(seen.size).toBe(2000);
    // ~49 bits each: guessing one is hopeless.
    expect(Math.log2(CODE_ALPHABET.length) * CODE_LENGTH).toBeGreaterThan(45);
  });

  test('use the random source given', () => {
    expect(generateCode(4, () => 0)).toBe('2222');
  });

  test('normalize pasted codes and refuse anything else', () => {
    expect(normalizeCode('  AbCd2345Xy ')).toBe('abcd2345xy');
    expect(normalizeCode('ab')).toBeNull();
    expect(normalizeCode('abc-def-ghi')).toBeNull();
    expect(normalizeCode("x'; drop table")).toBeNull();
    expect(normalizeCode(42)).toBeNull();
    expect(normalizeInviteCode(['ABCDEF23'])).toBe('abcdef23');
    expect(normalizeInviteCode(undefined)).toBeNull();
  });

  test('links point at /i/<code> on the site', () => {
    expect(inviteUrl('https://fridge.example/', 'abcdef2345')).toBe('https://fridge.example/i/abcdef2345');
    expect(inviteUrl('not a url', 'abcdef2345')).toMatch(/^https:\/\/.+\/i\/abcdef2345$/);
    expect(inviteMessage('https://x.test/i/abc', 7)).toContain('a free week');
    expect(inviteMessage('https://x.test/i/abc', 7)).toMatch(/https:\/\/x\.test\/i\/abc$/);
  });
});

// ---------- The rules (pure) ----------

const facts = (over: Partial<RedeemFacts> = {}): RedeemFacts => ({
  code: 'alicecode2',
  inviteeId: BOB,
  createdAt: ago(1),
  emailConfirmedAt: ago(1),
  owner: ALICE,
  previous: null,
  rewardedLastYear: 0,
  now: NOW,
  ...over,
});

describe('decideRedemption', () => {
  test('a new, confirmed friend with a real code: both rewarded', () => {
    expect(decideRedemption(facts())).toEqual({ ok: true, rewardReferrer: true });
  });
  test('your own code is refused', () => {
    expect(decideRedemption(facts({ owner: BOB }))).toEqual({ ok: false, status: 'own_code' });
  });
  test('a code no one owns is refused', () => {
    expect(decideRedemption(facts({ owner: null }))).toEqual({ ok: false, status: 'unknown_code' });
  });
  test('the same code again is a no-op; a second, different code is refused', () => {
    expect(decideRedemption(facts({ previous: { code: 'alicecode2' } }))).toEqual({ ok: false, status: 'already_redeemed' });
    expect(decideRedemption(facts({ previous: { code: 'othercode9' } }))).toEqual({ ok: false, status: 'used_another' });
  });
  test('accounts older than 7 days are refused', () => {
    expect(decideRedemption(facts({ createdAt: ago(6.9) })).ok).toBe(true);
    expect(decideRedemption(facts({ createdAt: ago(8) }))).toEqual({ ok: false, status: 'account_too_old' });
    expect(decideRedemption(facts({ createdAt: undefined }))).toEqual({ ok: false, status: 'unknown_user' });
  });
  test('an unconfirmed email is refused (only when Supabase reports it)', () => {
    expect(decideRedemption(facts({ emailConfirmedAt: null }))).toEqual({ ok: false, status: 'email_unconfirmed' });
    expect(decideRedemption(facts({ emailConfirmedAt: undefined })).ok).toBe(true);
  });
  test('past 10 rewarded invites in a year the friend still gets a week, the referrer does not', () => {
    expect(decideRedemption(facts({ rewardedLastYear: 9 }))).toEqual({ ok: true, rewardReferrer: true });
    expect(decideRedemption(facts({ rewardedLastYear: 10 }))).toEqual({ ok: true, rewardReferrer: false });
    const strict: ReferralRules = { ...REFERRAL_RULES, maxRewardsPerYear: 2 };
    expect(decideRedemption(facts({ rewardedLastYear: 2 }), strict)).toEqual({ ok: true, rewardReferrer: false });
  });
});

// ---------- Redeeming through the request handler (fake store) ----------

interface Redemption {
  invitee: string;
  referrer: string;
  code: string;
  rewarded: boolean;
  at: number;
}

/** In memory, with the same semantics as the database's redeem_referral(). */
function fakeStore(opts: { missing?: boolean } = {}) {
  const codes = new Map<string, string>(); // user -> code
  const redemptions: Redemption[] = [];
  const bonus = new Map<string, number>();
  const calls = { redeem: 0, createCode: 0 };
  const check = () => {
    if (opts.missing) throw new ReferralsUnavailable('referral_codes missing');
  };
  const owner = (code: string) => [...codes].find(([, c]) => c === code)?.[0] ?? null;
  const store: ReferralStore = {
    async codeFor(u) {
      check();
      return codes.get(u) ?? null;
    },
    async createCode(u, c) {
      check();
      calls.createCode++;
      if (owner(c)) return false;
      if (!codes.has(u)) codes.set(u, c);
      return true;
    },
    async ownerOf(c) {
      check();
      return owner(c);
    },
    async previousFor(u) {
      check();
      const r = redemptions.find((x) => x.invitee === u);
      return r ? { code: r.code } : null;
    },
    async rewardedSince(u, since) {
      check();
      return redemptions.filter((r) => r.referrer === u && r.rewarded && r.at > since.getTime()).length;
    },
    async redeem({ inviteeId, code, rules }) {
      check();
      calls.redeem++;
      const prev = redemptions.find((x) => x.invitee === inviteeId);
      if (prev) return { status: prev.code === code ? 'already_redeemed' : 'used_another' };
      const referrer = owner(code)!;
      const rewarded = redemptions.filter((r) => r.referrer === referrer && r.rewarded && r.at > NOW.getTime() - 365 * DAY).length < rules.maxRewardsPerYear;
      redemptions.push({ invitee: inviteeId, referrer, code, rewarded, at: NOW.getTime() });
      const add = (u: string) => bonus.set(u, Math.max(bonus.get(u) ?? 0, NOW.getTime()) + rules.bonusDays * DAY);
      add(inviteeId);
      if (rewarded) add(referrer);
      return { status: 'redeemed', bonusUntil: new Date(bonus.get(inviteeId)!).toISOString() };
    },
    async stats(u) {
      check();
      const mine = redemptions.filter((r) => r.referrer === u);
      const b = bonus.get(u);
      return { joined: mine.length, rewarded: mine.filter((r) => r.rewarded).length, bonusUntil: b ? new Date(b).toISOString() : null };
    },
  };
  return { store, codes, redemptions, bonus, calls };
}

const bob = { id: BOB, createdAt: ago(1), emailConfirmedAt: ago(1) };

describe('POST /api/referral/redeem', () => {
  function setup() {
    const f = fakeStore();
    f.codes.set(ALICE, 'alicecode2');
    return { ...f, deps: { store: f.store, now: () => NOW } };
  }

  test('redeems: both people get a week, stored apart from user_plans', async () => {
    const { deps, bonus } = setup();
    const r = await redeemReferral(deps, bob, { code: 'AliceCode2' });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ result: 'redeemed', bonusUntil: new Date(NOW.getTime() + 7 * DAY).toISOString() });
    expect(bonus.get(BOB)).toBe(NOW.getTime() + 7 * DAY);
    expect(bonus.get(ALICE)).toBe(NOW.getTime() + 7 * DAY);
  });

  test('is idempotent: redeeming again gives nothing extra', async () => {
    const { deps, bonus, calls, redemptions } = setup();
    await redeemReferral(deps, bob, { code: 'alicecode2' });
    const again = await redeemReferral(deps, bob, { code: 'alicecode2' });
    expect(again.status).toBe(200);
    expect(again.body.result).toBe('already_redeemed');
    expect(calls.redeem).toBe(1);
    expect(redemptions).toHaveLength(1);
    expect(bonus.get(ALICE)).toBe(NOW.getTime() + 7 * DAY);
  });

  test('even if a race gets past the first check, the store says already redeemed', async () => {
    const { deps, store } = setup();
    await redeemReferral(deps, bob, { code: 'alicecode2' });
    // Pretend the pre-check didn't see the first redemption.
    const racing = { ...deps, store: { ...store, previousFor: async () => null } };
    const r = await redeemReferral(racing, bob, { code: 'alicecode2' });
    expect(r).toMatchObject({ status: 200, body: { result: 'already_redeemed' } });
  });

  test('refuses your own code', async () => {
    const { deps, redemptions } = setup();
    const r = await redeemReferral(deps, { id: ALICE, createdAt: ago(1), emailConfirmedAt: ago(1) }, { code: 'alicecode2' });
    expect(r.status).toBe(400);
    expect(r.body).toMatchObject({ result: 'own_code', error: REDEEM_REPLIES.own_code.message });
    expect(redemptions).toHaveLength(0);
  });

  test('refuses a second, different code', async () => {
    const { deps, codes } = setup();
    codes.set(CAROL, 'carolcode3');
    await redeemReferral(deps, bob, { code: 'alicecode2' });
    const r = await redeemReferral(deps, bob, { code: 'carolcode3' });
    expect(r).toMatchObject({ status: 409, body: { result: 'used_another' } });
  });

  test('refuses old accounts and unconfirmed emails', async () => {
    const { deps, calls } = setup();
    expect((await redeemReferral(deps, { ...bob, createdAt: ago(30) }, { code: 'alicecode2' })).body.result).toBe('account_too_old');
    expect((await redeemReferral(deps, { ...bob, emailConfirmedAt: null }, { code: 'alicecode2' })).body.result).toBe('email_unconfirmed');
    expect(calls.redeem).toBe(0);
  });

  test('refuses unknown and malformed codes', async () => {
    const { deps } = setup();
    expect(await redeemReferral(deps, bob, { code: 'nobodyscode' })).toMatchObject({ status: 404, body: { result: 'unknown_code' } });
    expect(await redeemReferral(deps, bob, { code: '../../etc' })).toMatchObject({ status: 400, body: { result: 'invalid_code' } });
    expect(await redeemReferral(deps, bob, null)).toMatchObject({ status: 400 });
  });

  test('the cap: after 10 rewarded invites a year, friends still get a week but the referrer stops earning', async () => {
    const { deps, bonus, redemptions } = setup();
    for (let i = 0; i < 12; i++) {
      const id = `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, '0')}`;
      expect((await redeemReferral(deps, { id, createdAt: ago(0.5), emailConfirmedAt: ago(0.5) }, { code: 'alicecode2' })).status).toBe(200);
      expect(bonus.get(id)).toBe(NOW.getTime() + 7 * DAY);
    }
    expect(redemptions.filter((r) => r.rewarded)).toHaveLength(10);
    // Ten stacked weeks for Alice, not twelve.
    expect(bonus.get(ALICE)).toBe(NOW.getTime() + 70 * DAY);
  });

  test('who redeems comes from the login, never the body', async () => {
    const { deps, redemptions } = setup();
    await redeemReferral(deps, bob, { code: 'alicecode2', userId: CAROL, inviteeId: CAROL });
    expect(redemptions.map((r) => r.invitee)).toEqual([BOB]);
  });

  test('before migration 0012: 503, nothing written, no error logged', async () => {
    const f = fakeStore({ missing: true });
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const r = await redeemReferral({ store: f.store, now: () => NOW }, bob, { code: 'alicecode2' });
    expect(r.status).toBe(503);
    expect(r.body).toMatchObject({ unavailable: true });
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  test('other storage failures: 500 with a friendly message', async () => {
    const f = fakeStore();
    const broken = { ...f.store, ownerOf: async () => Promise.reject(new Error('boom')) };
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const r = await redeemReferral({ store: broken }, bob, { code: 'alicecode2' });
    expect(r.status).toBe(500);
    spy.mockRestore();
  });

  test('every outcome has a status and message', () => {
    const all: RedeemStatus[] = ['redeemed', 'already_redeemed', 'used_another', 'unknown_code', 'own_code', 'unknown_user', 'account_too_old', 'email_unconfirmed'];
    for (const s of all) expect(REDEEM_REPLIES[s].message.length).toBeGreaterThan(10);
  });
});

describe('POST /api/referral/me', () => {
  test('makes a code the first time, then keeps it', async () => {
    const f = fakeStore();
    const first = await referralMe({ store: f.store, newCode: () => 'firstcode2' }, { id: ALICE });
    expect(first).toEqual({
      status: 200,
      body: { available: true, code: 'firstcode2', joined: 0, rewarded: 0, bonusUntil: null, bonusDays: 7, maxRewardsPerYear: 10 },
    });
    const again = await referralMe({ store: f.store, newCode: () => 'othercode2' }, { id: ALICE });
    expect(again.body.code).toBe('firstcode2');
    expect(f.calls.createCode).toBe(1);
  });

  test('tries another code if one is taken', async () => {
    const f = fakeStore();
    f.codes.set(CAROL, 'takencode2');
    const queue = ['takencode2', 'freshcode2'];
    const r = await referralMe({ store: f.store, newCode: () => queue.shift()! }, { id: ALICE });
    expect(r.body.code).toBe('freshcode2');
  });

  test('counts friends and earned weeks', async () => {
    const f = fakeStore();
    f.codes.set(ALICE, 'alicecode2');
    await redeemReferral({ store: f.store, now: () => NOW }, bob, { code: 'alicecode2' });
    const r = await referralMe({ store: f.store }, { id: ALICE });
    expect(r.body).toMatchObject({ joined: 1, rewarded: 1, bonusUntil: new Date(NOW.getTime() + 7 * DAY).toISOString() });
    expect(inviteCountsLine(r.body.joined as number, r.body.rewarded as number)).toBe('1 friend joined · 1 free week earned');
  });

  test('before migration 0012: 200 { available: false } (card hidden, no failed request in the browser)', async () => {
    const r = await referralMe({ store: fakeStore({ missing: true }).store }, { id: ALICE });
    expect(r).toEqual(NOT_YET);
  });
});

// ---------- The Supabase store ----------

describe('supabaseReferralStore', () => {
  function fakeFetch(handler: (path: string, init: RequestInit) => Response) {
    const calls: { path: string; init: RequestInit }[] = [];
    const f = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const path = String(input).replace('https://x.supabase.co/rest/v1/', '');
      calls.push({ path, init });
      return handler(path, init);
    }) as typeof fetch;
    return { f, calls };
  }

  test('a missing table or function means "not switched on yet"', async () => {
    const { f } = fakeFetch(() => Response.json({ code: 'PGRST205', message: "Could not find the table 'public.referral_codes'" }, { status: 404 }));
    const store = supabaseReferralStore('https://x.supabase.co', 'sb_secret_x', f);
    await expect(store.codeFor(ALICE)).rejects.toBeInstanceOf(ReferralsUnavailable);
    await expect(store.redeem({ inviteeId: BOB, code: 'alicecode2', rules: REFERRAL_RULES })).rejects.toBeInstanceOf(ReferralsUnavailable);
    expect(isMissing(404, 'PGRST202')).toBe(true);
    expect(isMissing(400, '42883')).toBe(true);
    expect(isMissing(500, '')).toBe(false);
  });

  test('redeem calls redeem_referral() with the rules, using the secret key', async () => {
    const { f, calls } = fakeFetch(() => Response.json({ status: 'redeemed', bonus_until: '2026-12-20T12:00:00Z', referrer_rewarded: true }));
    const store = supabaseReferralStore('https://x.supabase.co', 'sb_secret_x', f);
    const out = await store.redeem({ inviteeId: BOB, code: 'alicecode2', rules: REFERRAL_RULES });
    expect(out).toEqual({ status: 'redeemed', bonusUntil: '2026-12-20T12:00:00Z' });
    expect(calls[0].path).toBe('rpc/redeem_referral');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_invitee: BOB, p_code: 'alicecode2', p_bonus_days: 7, p_max_per_year: 10, p_max_account_age_days: 7 });
    expect((calls[0].init.headers as Record<string, string>).apikey).toBe('sb_secret_x');
  });

  test('a taken code (unique violation) asks for another', async () => {
    const { f } = fakeFetch(() => Response.json({ code: '23505', message: 'duplicate key' }, { status: 409 }));
    const store = supabaseReferralStore('https://x.supabase.co', 'sb_secret_x', f);
    expect(await store.createCode(ALICE, 'takencode2')).toBe(false);
  });

  test('refuses anything but a user id in queries', async () => {
    const { f, calls } = fakeFetch(() => Response.json([]));
    const store = supabaseReferralStore('https://x.supabase.co', 'sb_secret_x', f);
    await expect(store.codeFor('1&or=(true)')).rejects.toThrow('Not a user id');
    expect(calls).toHaveLength(0);
  });
});

// ---------- Entitlement: paid = user_plans OR an active free week ----------

describe('entitlement', () => {
  const base = { limits: DEFAULT_LIMITS, usage: [], billing: null, now: NOW };
  const later = new Date(NOW.getTime() + 3 * DAY).toISOString();
  const earlier = new Date(NOW.getTime() - DAY).toISOString();

  test('free + active free week = paid (on the bonus), with paid limits', () => {
    const s = summarizePlan({ ...base, plan: null, bonusUntil: later });
    expect(s.plan).toBe('paid');
    expect(s.onBonus).toBe(true);
    expect(s.bonusUntil?.toISOString()).toBe(later);
    expect(s.usage.find((u) => u.kind === 'ai')?.limit).toBe(200);
  });

  test('an expired free week is free', () => {
    const s = summarizePlan({ ...base, plan: { plan: 'free', paid_until: null }, bonusUntil: earlier });
    expect(s.plan).toBe('free');
    expect(s.onBonus).toBe(false);
    expect(s.bonusUntil).toBeNull();
  });

  test('paid through Stripe stays paid; the bonus is still recorded but not "on bonus"', () => {
    const s = summarizePlan({ ...base, plan: { plan: 'paid', paid_until: null }, bonusUntil: later });
    expect(s.plan).toBe('paid');
    expect(s.onBonus).toBe(false);
    expect(s.bonusUntil).not.toBeNull();
  });

  test('lapsed Stripe plan + active free week = paid', () => {
    expect(summarizePlan({ ...base, plan: { plan: 'paid', paid_until: earlier }, bonusUntil: later }).plan).toBe('paid');
  });

  test('missing table (no bonus value) or junk = no bonus', () => {
    expect(summarizePlan({ ...base, plan: null }).plan).toBe('free');
    expect(summarizePlan({ ...base, plan: null, bonusUntil: null }).plan).toBe('free');
    expect(summarizePlan({ ...base, plan: null, bonusUntil: 'not a date' }).plan).toBe('free');
    expect(bonusActive(undefined, NOW)).toBe(false);
  });

  test('My Plan line while the week runs', () => {
    expect(bonusLine(later, NOW)).toBe('Free week from inviting a friend: until Dec 16, 2026');
    expect(bonusLine(earlier, NOW)).toBeUndefined();
  });

  test('the database migration counts an active bonus as paid in use_quota', () => {
    const sql = require('fs').readFileSync(require('path').join(__dirname, '..', 'supabase', 'migrations', '0012_referrals.sql'), 'utf8') as string;
    expect(sql).toMatch(/create or replace function public\.use_quota[\s\S]*referral_rewards rr where rr\.user_id = p_user and rr\.bonus_until > now\(\)/);
    // Rewards never touch user_plans (the Stripe webhook rewrites it).
    expect(sql).not.toMatch(/(insert into|update)\s+public\.user_plans/i);
    expect(sql).toMatch(/create table if not exists public\.referral_rewards/);
    expect(sql).toMatch(/enable row level security/);
  });
});

describe('admin stats: free-week people count as paid, once', () => {
  function reader(tables: { rewards?: string[]; paid: string[] }): Reader {
    return {
      async rows<T>(table: string) {
        if (table !== 'referral_rewards') throw new Error('unexpected');
        if (!tables.rewards) throw Object.assign(new Error('missing'), { missing: true });
        return tables.rewards.map((user_id) => ({ user_id })) as T[];
      },
      async count(table: string, filter = '') {
        const ids = /user_id=in\.\(([^)]*)\)/.exec(filter)?.[1].split(',') ?? [];
        return ids.filter((id) => tables.paid.includes(id)).length;
      },
      async signupTimes() {
        return { times: [], truncated: false };
      },
    };
  }

  test('people on a free week who also pay are not counted twice', async () => {
    expect(await inviteOnlyPaid(reader({ rewards: [ALICE, BOB, CAROL], paid: [ALICE] }), NOW.toISOString(), 'plan=eq.paid')).toBe(2);
    expect(await inviteOnlyPaid(reader({ rewards: [], paid: [ALICE] }), NOW.toISOString(), 'plan=eq.paid')).toBe(0);
  });
});

// ---------- The app after sign-in ----------

describe('redeemOutcome (what the app does with the answer)', () => {
  test('success forgets the stored code', () => {
    expect(redeemOutcome(200, { message: 'ok' })).toEqual({ done: true, ok: true, message: 'ok' });
  });
  test('not switched on, signed out, server trouble, offline: keep the code for later', () => {
    for (const s of [503, 401, 500, 429, 0]) expect(redeemOutcome(s, null).done).toBe(false);
  });
  test('unconfirmed email: keep it; other refusals: forget it', () => {
    expect(redeemOutcome(403, { result: 'email_unconfirmed', error: 'Confirm' }).done).toBe(false);
    expect(redeemOutcome(403, { result: 'account_too_old', error: 'Old' })).toEqual({ done: true, ok: false, message: 'Old' });
    expect(redeemOutcome(400, { result: 'own_code', error: 'Own' }).done).toBe(true);
  });
  test('counts line', () => {
    expect(inviteCountsLine(0, 0)).toBe('No friends have joined yet.');
    expect(inviteCountsLine(2, 2)).toBe('2 friends joined · 2 free weeks earned');
  });
});

describe('signedInUser', () => {
  test('passes on when the account was made and whether the email is confirmed', async () => {
    const f = (async () =>
      Response.json({ id: BOB, email: 'Bob@x.test', created_at: ago(1), email_confirmed_at: null })) as unknown as typeof fetch;
    const req = new Request('https://site.test/api/referral/redeem', { headers: { authorization: 'Bearer tok' } });
    expect(await signedInUser(req, 'https://x.supabase.co', 'anon', f)).toEqual({ id: BOB, email: 'bob@x.test', createdAt: ago(1), emailConfirmedAt: null });
  });
});
