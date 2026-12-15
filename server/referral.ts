// Invite a friend: personal invite codes, and redeeming one for a free week each.
// Used by netlify/functions/referral.mts. Storage is passed in, so tests use a fake.
//
// How it fits together:
// - POST /api/referral/me      your code (made the first time you ask) and how many friends joined.
// - POST /api/referral/redeem  { code }: the signed-in person redeems a friend's code.
//   Who is redeeming comes from their Supabase login token, never the request body.
// - Rules (REFERRAL_RULES) are checked here first, for a clear answer, and again
//   inside the database by redeem_referral() (migration 0012_referrals.sql), which
//   does the writes in one transaction so "only once" and the yearly cap hold
//   even when two requests race.
// - Free time goes in referral_rewards.bonus_until, never user_plans (the Stripe
//   webhook rewrites user_plans). use_quota() counts an active bonus as paid.
// - Until 0012 has been run, redeem answers 503, /me answers { available: false },
//   and nothing is written.

import { randomInt } from 'node:crypto';
import { supabaseHeaders } from './supabaseKey.js';

// ---------- Rules ----------

export const REFERRAL_RULES = {
  /** Free paid-plan days each person gets. */
  bonusDays: 7,
  /** The invitee's account must be at most this old. */
  maxAccountAgeDays: 7,
  /** Rewarded invites per referrer in any 365 days. Past this the friend still gets their week. */
  maxRewardsPerYear: 10,
} as const;
export type ReferralRules = { bonusDays: number; maxAccountAgeDays: number; maxRewardsPerYear: number };

const DAY_MS = 86_400_000;

// ---------- Codes ----------

/** Lower-case letters and digits without look-alikes (no 0/o, 1/l/i). */
export const CODE_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';
export const CODE_LENGTH = 10; // 31^10 ≈ 8e14: not guessable

/** A new random invite code. */
export function generateCode(length = CODE_LENGTH, rand: (max: number) => number = randomInt): string {
  let out = '';
  for (let i = 0; i < length; i++) out += CODE_ALPHABET[rand(CODE_ALPHABET.length)];
  return out;
}

/** A code as typed or pasted (any case, stray spaces), or null if it can't be one. Same shape as the database check. */
export function normalizeCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const c = raw.trim().toLowerCase();
  return /^[a-z0-9]{6,20}$/.test(c) ? c : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ---------- Deciding a redemption (pure) ----------

export type RedeemStatus =
  | 'redeemed'
  | 'already_redeemed'
  | 'used_another'
  | 'unknown_code'
  | 'own_code'
  | 'unknown_user'
  | 'account_too_old'
  | 'email_unconfirmed';

export interface RedeemFacts {
  code: string;
  inviteeId: string;
  /** From the login token. */
  createdAt?: string;
  emailConfirmedAt?: string | null;
  /** Who owns `code`, or null if no one. */
  owner: string | null;
  /** The invitee's earlier redemption, if any. */
  previous: { code: string } | null;
  /** The owner's rewarded invites in the last year. */
  rewardedLastYear: number;
  now: Date;
}

export type Decision = { ok: true; rewardReferrer: boolean } | { ok: false; status: Exclude<RedeemStatus, 'redeemed'> };

export function decideRedemption(f: RedeemFacts, rules: ReferralRules = REFERRAL_RULES): Decision {
  // Idempotent: the same code again is a no-op success; a different one is refused.
  if (f.previous) return { ok: false, status: f.previous.code === f.code ? 'already_redeemed' : 'used_another' };
  if (!f.owner) return { ok: false, status: 'unknown_code' };
  if (f.owner === f.inviteeId) return { ok: false, status: 'own_code' };
  const created = f.createdAt ? Date.parse(f.createdAt) : NaN;
  if (!Number.isFinite(created)) return { ok: false, status: 'unknown_user' };
  if (created < f.now.getTime() - rules.maxAccountAgeDays * DAY_MS) return { ok: false, status: 'account_too_old' };
  // Only when Supabase tells us (undefined = not reported); the database checks again either way.
  if (f.emailConfirmedAt === null) return { ok: false, status: 'email_unconfirmed' };
  return { ok: true, rewardReferrer: f.rewardedLastYear < rules.maxRewardsPerYear };
}

/** What the app shows, and the HTTP status, for each outcome. */
export const REDEEM_REPLIES: Record<RedeemStatus, { status: number; message: string }> = {
  redeemed: { status: 200, message: 'Invite applied. You and your friend each get a free week of the paid plan.' },
  already_redeemed: { status: 200, message: 'This invite is already applied to your account.' },
  used_another: { status: 409, message: 'You’ve already used a different invite. Each account can use one.' },
  unknown_code: { status: 404, message: 'That invite link isn’t valid. Ask your friend to send it again.' },
  own_code: { status: 400, message: 'That’s your own invite link. Send it to a friend instead.' },
  unknown_user: { status: 403, message: 'We couldn’t check your account. Sign out and in again, then reopen the link.' },
  account_too_old: { status: 403, message: 'Invites are for new accounts, made in the last week.' },
  email_unconfirmed: { status: 403, message: 'Confirm your email address first, then reopen the invite link.' },
};

// ---------- Storage ----------

/** 0012_referrals.sql hasn't been run (or Supabase isn't set up for it). */
export class ReferralsUnavailable extends Error {}

export interface ReferralStats {
  /** Friends who used your code. */
  joined: number;
  /** Of those, how many earned you a week (the cap can stop some). */
  rewarded: number;
  /** Your free paid time from invites ends then (ISO), if you have any. */
  bonusUntil: string | null;
}

export interface ReferralStore {
  codeFor(userId: string): Promise<string | null>;
  /** Saves a code for someone who has none. False if the code is already someone else's. */
  createCode(userId: string, code: string): Promise<boolean>;
  ownerOf(code: string): Promise<string | null>;
  previousFor(inviteeId: string): Promise<{ code: string } | null>;
  rewardedSince(referrerId: string, since: Date): Promise<number>;
  /** The final, atomic redeem (redeem_referral() in the database). */
  redeem(args: { inviteeId: string; code: string; rules: ReferralRules }): Promise<{ status: RedeemStatus; bonusUntil?: string | null }>;
  stats(userId: string): Promise<ReferralStats>;
}

/** PostgREST's answers for "that table or function isn't there". */
export function isMissing(status: number, code: string): boolean {
  return status === 404 || ['PGRST205', 'PGRST202', '42P01', '42883'].includes(code);
}

export function supabaseReferralStore(url: string, key: string, fetcher: typeof fetch = fetch): ReferralStore {
  const base = `${url.replace(/\/$/, '')}/rest/v1`;
  const headers = supabaseHeaders(key);
  const call = async (path: string, init: RequestInit = {}, ok: number[] = []) => {
    const res = await fetcher(`${base}/${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers as object) },
      signal: AbortSignal.timeout(6_000),
    });
    if (res.ok || ok.includes(res.status)) return res;
    const text = await res.text().catch(() => '');
    let code = '';
    try {
      code = (JSON.parse(text) as { code?: string }).code ?? '';
    } catch {
      // Not JSON.
    }
    if (isMissing(res.status, code)) throw new ReferralsUnavailable(`${path.split('?')[0]} missing`);
    const err = new Error(`Supabase ${path.split('?')[0]} ${res.status}: ${text.slice(0, 200)}`) as Error & { code?: string };
    err.code = code;
    throw err;
  };
  const one = async <T>(path: string): Promise<T | null> => ((await (await call(path)).json()) as T[])[0] ?? null;
  const count = async (table: string, filter: string) => {
    const res = await call(`${table}?select=invitee_id&${filter}`, { method: 'HEAD', headers: { prefer: 'count=exact', range: '0-0' } }, [206]);
    const total = Number(res.headers.get('content-range')?.split('/')[1]);
    return Number.isFinite(total) ? total : 0;
  };
  const id = (userId: string) => {
    if (!UUID.test(userId)) throw new Error('Not a user id');
    return userId;
  };

  return {
    async codeFor(userId) {
      return (await one<{ code: string }>(`referral_codes?select=code&user_id=eq.${id(userId)}`))?.code ?? null;
    },
    async createCode(userId, code) {
      try {
        // ignore-duplicates: if this person already has a code (a race), keep theirs.
        await call('referral_codes?on_conflict=user_id', {
          method: 'POST',
          headers: { prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify({ user_id: id(userId), code }),
        });
        return true;
      } catch (e) {
        // 23505: the code itself is taken (unique), so try another.
        if ((e as { code?: string }).code === '23505') return false;
        throw e;
      }
    },
    async ownerOf(code) {
      return (await one<{ user_id: string }>(`referral_codes?select=user_id&code=eq.${encodeURIComponent(code)}`))?.user_id ?? null;
    },
    async previousFor(inviteeId) {
      return one<{ code: string }>(`referral_redemptions?select=code&invitee_id=eq.${id(inviteeId)}`);
    },
    async rewardedSince(referrerId, since) {
      return count('referral_redemptions', `referrer_id=eq.${id(referrerId)}&referrer_rewarded=is.true&redeemed_at=gt.${encodeURIComponent(since.toISOString())}`);
    },
    async redeem({ inviteeId, code, rules }) {
      const res = await call('rpc/redeem_referral', {
        method: 'POST',
        body: JSON.stringify({
          p_invitee: id(inviteeId),
          p_code: code,
          p_bonus_days: rules.bonusDays,
          p_max_per_year: rules.maxRewardsPerYear,
          p_max_account_age_days: rules.maxAccountAgeDays,
        }),
      });
      const out = (await res.json()) as { status?: string; bonus_until?: string | null };
      const status = (out.status && out.status in REDEEM_REPLIES ? out.status : 'unknown_user') as RedeemStatus;
      return { status, bonusUntil: out.bonus_until ?? null };
    },
    async stats(userId) {
      const uid = id(userId);
      const [joined, rewarded, reward] = await Promise.all([
        count('referral_redemptions', `referrer_id=eq.${uid}`),
        count('referral_redemptions', `referrer_id=eq.${uid}&referrer_rewarded=is.true`),
        one<{ bonus_until: string }>(`referral_rewards?select=bonus_until&user_id=eq.${uid}`),
      ]);
      return { joined, rewarded, bonusUntil: reward?.bonus_until ?? null };
    },
  };
}

// ---------- Requests ----------

export interface Reply {
  status: number;
  body: Record<string, unknown>;
}

export interface ReferralDeps {
  store: ReferralStore;
  /** The admin's rules (Admin → Invites, server/settings.ts); REFERRAL_RULES until saved. */
  rules?: ReferralRules;
  /** The admin turned invites off: the card hides and new invites wait until they're back on. */
  paused?: boolean;
  now?: () => Date;
  /** For tests. */
  newCode?: () => string;
}

export interface Invitee {
  id: string;
  createdAt?: string;
  emailConfirmedAt?: string | null;
}

/** For /me: invites aren't switched on yet (no error, the card just stays hidden). */
export const NOT_YET: Reply = { status: 200, body: { available: false } };
const UNAVAILABLE: Reply = { status: 503, body: { error: 'Invites aren’t switched on yet.', unavailable: true } };
/** For /me while the admin has invites turned off: the card hides. */
export const PAUSED_ME: Reply = { status: 200, body: { available: false, paused: true } };
/**
 * Redeeming while invites are off. 503 tells the app to keep the code and try again
 * later (src/domain/referral.ts, redeemOutcome), so the friend still gets their week
 * if invites come back on within the account-age window.
 */
export const PAUSED_REDEEM: Reply = { status: 503, body: { error: 'Invites are paused right now.', unavailable: true, result: 'paused' } };

async function guard(work: () => Promise<Reply>, what: string): Promise<Reply> {
  try {
    return await work();
  } catch (e) {
    if (e instanceof ReferralsUnavailable) return UNAVAILABLE;
    console.error(`referral ${what} failed`, e);
    return { status: 500, body: { error: 'Something went wrong with invites. Try again in a minute.' } };
  }
}

/**
 * Your invite code (made now if you have none) and your counts.
 * Before 0012 this answers 200 { available: false } rather than an error, so the
 * app can hide the card (and the browser logs no failed request on every visit).
 */
export async function referralMe(deps: ReferralDeps, user: { id: string }): Promise<Reply> {
  if (deps.paused) return PAUSED_ME;
  const reply = await guard(async () => {
    const { store } = deps;
    let code = await store.codeFor(user.id);
    for (let tries = 0; !code && tries < 5; tries++) {
      const fresh = (deps.newCode ?? generateCode)();
      if (await store.createCode(user.id, fresh)) code = await store.codeFor(user.id);
    }
    if (!code) throw new Error('Could not make an invite code');
    const stats = await store.stats(user.id);
    const rules = deps.rules ?? REFERRAL_RULES;
    return { status: 200, body: { available: true, code, ...stats, bonusDays: rules.bonusDays, maxRewardsPerYear: rules.maxRewardsPerYear } };
  }, 'me');
  return reply.status === 503 ? NOT_YET : reply;
}

/** Redeem `body.code` for the signed-in invitee. */
export function redeemReferral(deps: ReferralDeps, user: Invitee, body: unknown): Promise<Reply> {
  if (deps.paused) return Promise.resolve(PAUSED_REDEEM);
  return guard(async () => {
    const code = normalizeCode(body && typeof body === 'object' ? (body as { code?: unknown }).code : undefined);
    if (!code) return { status: 400, body: { error: 'That invite link doesn’t look right.', result: 'invalid_code' } };
    const { store } = deps;
    const rules = deps.rules ?? REFERRAL_RULES;
    const now = deps.now?.() ?? new Date();

    const [previous, owner] = await Promise.all([store.previousFor(user.id), store.ownerOf(code)]);
    const rewardedLastYear = owner && !previous ? await store.rewardedSince(owner, new Date(now.getTime() - 365 * DAY_MS)) : 0;
    const decision = decideRedemption({ code, inviteeId: user.id, createdAt: user.createdAt, emailConfirmedAt: user.emailConfirmedAt, owner, previous, rewardedLastYear, now }, rules);

    const reply = (status: RedeemStatus, extra: Record<string, unknown> = {}): Reply => {
      const r = REDEEM_REPLIES[status];
      return { status: r.status, body: { result: status, ...(r.status < 400 ? { message: r.message } : { error: r.message }), ...extra } };
    };
    if (!decision.ok) return reply(decision.status);
    const done = await store.redeem({ inviteeId: user.id, code, rules });
    return reply(done.status, done.status === 'redeemed' ? { bonusUntil: done.bonusUntil ?? null } : {});
  }, 'redeem');
}
