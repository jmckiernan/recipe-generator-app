// Admin → Users and Admin → Activity log: the shapes the admin-only database
// functions return (supabase/migrations/0013_admin_controls.sql), and plain-English
// lines for them. Pure, so it's tested without Supabase. The Admin screen stays in
// English, so nothing here is translated.

import { DEFAULT_AI_PAUSE, parseAiPause, parseBillingSettings, parseReferralSettings, parseTrialDaysSetting } from './adminSettings';
import { FEATURE_IDS, type FeatureId, parseFeatureAccess } from './features';

// ---------- Shapes ----------

/** Why someone is paid right now (paid_reason() in 0013); null = free. */
export type PaidReason = 'plan' | 'gift' | 'invite' | null;

/** One row of admin_find_users(). */
export interface UserHit {
  id: string;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  paid_reason: PaidReason;
}

/** admin_user_detail(). */
export interface UserDetail {
  id: string;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  is_admin: boolean;
  paid_reason: PaidReason;
  plan: { plan: 'free' | 'paid'; paid_until: string | null; updated_at: string | null } | null;
  billing: {
    stripe_customer_id: string;
    stripe_subscription_id: string | null;
    subscription_status: string | null;
    cancel_at_period_end: boolean;
    current_period_end: string | null;
    updated_at: string | null;
  } | null;
  gift: { paid_until: string; note: string; updated_at: string | null; granted_by_email: string | null } | null;
  invite: {
    code: string | null;
    bonus_until: string | null;
    weeks: number;
    friends_joined: number;
    invited_by: { email: string | null; redeemed_at: string } | null;
  };
  usage_today: { kind: string; used: number }[];
  ai_last_30_days: number;
  last_active_day: string | null;
  household: {
    id: string;
    name: string;
    created_at: string;
    created_it: boolean;
    members: { user_id: string; email: string | null; display_name: string; joined_at: string }[];
  } | null;
  activity: { id: number; at: string; action: string; detail: Record<string, unknown>; actor_email: string | null }[];
}

/** One entry of admin_activity_log(). */
export interface ActivityEntry {
  id: number;
  at: string;
  action: string;
  detail: Record<string, unknown>;
  target_user: string | null;
  target_email: string | null;
  actor_id: string | null;
  actor_email: string | null;
}

// ---------- Words ----------

/** What each costly feature is, for the admin (the app shows names from the locale files). */
export const ADMIN_FEATURES: Record<FeatureId, { name: string; what: string }> = {
  ai_high_protein: {
    name: 'AI high-protein version',
    what: 'On a recipe: the AI rewrites it to reach the protein bar (30 g a serving, 25 g at breakfast) and saves it to My recipes.',
  },
  ai_ideas: { name: 'AI recipe ideas', what: 'Fresh AI ideas on Tonight (the offer, and "Ask for something specific") and on Cook with these.' },
  ai_recipe: { name: 'AI-written recipes', what: 'Add a recipe → "Write the full recipe with AI", and the same button on your own ideas.' },
  receipt_scan: { name: 'Receipt scanning', what: 'Scan a grocery receipt photo into My Food.' },
  food_photo: { name: 'Food photos', what: 'Take a photo of your fridge or pantry shelf; the AI lists the foods.' },
  item_reader: { name: 'AI item reader', what: 'Import a list → "Let AI try" on the lines it couldn\'t read.' },
  site_search: { name: 'Recipe site search', what: 'Import → "Find on your sites" (searches the recipe sites you picked).' },
  video_recipe: { name: 'Recipes from videos', what: 'Importing a YouTube or Instagram video: the AI writes the recipe out of its caption or transcript.' },
  youtube_search: { name: 'YouTube search', what: 'Videos → searching YouTube in the app (the latest from your creators stays free).' },
};

/** The kinds the server counts each day (plan_limits / usage_daily). */
export const KIND_LABELS: Record<string, string> = { ai: 'AI requests', youtube_search: 'YouTube searches' };
export const kindLabel = (kind: string) => KIND_LABELS[kind] ?? kind.replace(/_/g, ' ');

/** "Jan 20, 2027" (UTC, like the rest of the plan dates). */
export function day(iso: string | null | undefined): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '—';
  return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

const future = (iso: string | null | undefined, now: Date) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) && t > now.getTime();
};

/** Free or paid, and why, in a line: "Paid · subscription, renews Jan 5, 2027". */
export function planLine(d: Pick<UserDetail, 'paid_reason' | 'plan' | 'billing' | 'gift' | 'invite'>, now: Date): { paid: boolean; line: string } {
  const b = d.billing;
  const end = b?.current_period_end ? day(b.current_period_end) : null;
  switch (d.paid_reason) {
    case 'plan': {
      if (b?.subscription_status === 'trialing') return { paid: true, line: `Paid · Stripe free trial${end ? `, ${b.cancel_at_period_end ? 'cancelled, ends' : 'first payment'} ${end}` : ''}` };
      if (b?.subscription_status === 'past_due') return { paid: true, line: 'Paid · last payment failed; Stripe is retrying the card (a few days of grace)' };
      if (b?.subscription_status === 'active') return { paid: true, line: `Paid · subscription${end ? `, ${b.cancel_at_period_end ? 'cancelled, ends' : 'renews'} ${end}` : ''}` };
      const until = d.plan?.paid_until;
      return { paid: true, line: `Paid · set in user_plans${until ? ` until ${day(until)}` : ' with no end date'}` };
    }
    case 'gift':
      return { paid: true, line: `Paid · time you gave, until ${day(d.gift?.paid_until)}` };
    case 'invite':
      return { paid: true, line: `Paid · free time from an invite, until ${day(d.invite.bonus_until)}` };
    default: {
      if (b?.subscription_status && ['canceled', 'unpaid', 'incomplete_expired'].includes(b.subscription_status)) {
        return { paid: false, line: `Free · subscription ${b.subscription_status === 'canceled' ? 'cancelled' : b.subscription_status.replace(/_/g, ' ')}` };
      }
      const gave = d.gift && !future(d.gift.paid_until, now) ? ` (time you gave ended ${day(d.gift.paid_until)})` : '';
      return { paid: false, line: `Free${gave}` };
    }
  }
}

export interface UsageToday {
  kind: string;
  label: string;
  used: number;
  /** Used before a reset today (doesn't count against the limit). */
  reset: number;
  limit: number | null;
}

/** Today's use against their plan's limits, one line per counted kind. */
export function usageToday(d: Pick<UserDetail, 'usage_today' | 'paid_reason'>, limits: { plan: string; kind: string; daily_limit: number }[]): UsageToday[] {
  const plan = d.paid_reason ? 'paid' : 'free';
  const used = (kind: string) => d.usage_today.filter((u) => u.kind === kind).reduce((n, u) => n + u.used, 0);
  return Object.keys(KIND_LABELS).map((kind) => ({
    kind,
    label: kindLabel(kind),
    used: used(kind),
    reset: used(`${kind}_reset`),
    limit: limits.find((l) => l.plan === plan && l.kind === kind)?.daily_limit ?? null,
  }));
}

const money = (n: unknown) => (typeof n === 'number' && n > 0 ? `$${n.toLocaleString('en-US')} a day` : 'no cap');
const trialWords = (v: unknown) => {
  const n = parseTrialDaysSetting(v);
  return n === null ? 'the Netlify setting' : n === 0 ? 'no trial' : `${n} days`;
};

function describeSetting(key: string, oldV: unknown, newV: unknown): string {
  switch (key) {
    case 'paid_features': {
      const a = parseFeatureAccess(oldV);
      const b = parseFeatureAccess(newV);
      const changed = FEATURE_IDS.filter((id) => a[id] !== b[id]).map((id) => `${ADMIN_FEATURES[id].name} → ${b[id]}`);
      return `Free and paid features: ${changed.length ? changed.join(', ') : 'saved with no change'}`;
    }
    case 'ai_offer_min_good_matches':
      return `When to offer AI ideas: ${oldV ?? 'default'} → ${newV} good matches`;
    case 'trial_days':
      return `Free trial: ${trialWords(oldV)} → ${trialWords(newV)}`;
    case 'referral_rules': {
      const a = parseReferralSettings(oldV);
      const b = parseReferralSettings(newV);
      const parts: string[] = [];
      if (a.enabled !== b.enabled) parts.push(b.enabled ? 'turned on' : 'turned off');
      if (a.bonusDays !== b.bonusDays) parts.push(`free days ${a.bonusDays} → ${b.bonusDays}`);
      if (a.maxAccountAgeDays !== b.maxAccountAgeDays) parts.push(`new accounts up to ${a.maxAccountAgeDays} → ${b.maxAccountAgeDays} days old`);
      if (a.maxRewardsPerYear !== b.maxRewardsPerYear) parts.push(`yearly cap ${a.maxRewardsPerYear} → ${b.maxRewardsPerYear}`);
      return `Invites: ${parts.length ? parts.join(', ') : 'saved with no change'}`;
    }
    case 'ai_pause': {
      const a = oldV === null || oldV === undefined ? DEFAULT_AI_PAUSE : parseAiPause(oldV);
      const b = parseAiPause(newV);
      if (!a.paused && b.paused) return 'Paused all AI features';
      if (a.paused && !b.paused) return 'Turned AI features back on';
      return 'Changed the AI pause message';
    }
    case 'ai_daily_budget_usd':
      return `Daily AI spending cap: ${money(oldV)} → ${money(newV)}`;
    case 'billing_options': {
      const a = parseBillingSettings(oldV);
      const b = parseBillingSettings(newV);
      const onOff = (v: boolean) => (v ? 'on' : 'off');
      const parts: string[] = [];
      if (a.monthly !== b.monthly) parts.push(`monthly plan ${onOff(b.monthly)}`);
      if (a.yearly !== b.yearly) parts.push(`yearly plan ${onOff(b.yearly)}`);
      if (a.preferred !== b.preferred) parts.push(`picked first: ${b.preferred}`);
      if (a.promoCodes !== b.promoCodes) parts.push(`promotion codes at checkout ${onOff(b.promoCodes)}`);
      if (a.graceDays !== b.graceDays) parts.push(`grace after a failed payment ${a.graceDays} → ${b.graceDays} days`);
      return `Selling the plan: ${parts.length ? parts.join(', ') : 'saved with no change'}`;
    }
    default:
      return `Changed the setting "${key}"`;
  }
}

/** One activity log entry in plain English (who and when are shown beside it). */
export function describeActivity(e: Pick<ActivityEntry, 'action' | 'detail'>): string {
  const d = e.detail ?? {};
  switch (e.action) {
    case 'setting':
      return describeSetting(String(d.key ?? ''), d.old, d.new);
    case 'plan_limit':
      return `Daily limit, ${d.plan} plan, ${kindLabel(String(d.kind ?? ''))}: ${d.old ?? 'none'} → ${d.new}`;
    case 'gift_paid': {
      const note = typeof d.note === 'string' && d.note ? ` (“${d.note}”)` : '';
      return `Gave ${d.days} days of paid time, until ${day(d.new_until as string)}${note}`;
    }
    case 'end_gift':
      return `Ended the paid time you gave (it ran until ${day(d.old_until as string)})`;
    case 'end_invite_time':
      return `Ended free time from an invite (it ran until ${day(d.old_until as string)})`;
    case 'promo_create': {
      const limits = [
        typeof d.max_uses === 'number' ? `up to ${d.max_uses} uses` : '',
        typeof d.expires_at === 'string' ? `until ${day(d.expires_at)}` : '',
        d.first_time_only === true ? 'first-time customers only' : '',
      ].filter(Boolean);
      return `Made promotion code ${d.code}: ${d.offer ?? 'a discount'}${limits.length ? ` (${limits.join(', ')})` : ''}`;
    }
    case 'promo_on':
      return `Turned promotion code ${d.code} on`;
    case 'promo_off':
      return `Turned promotion code ${d.code} off`;
    case 'reset_usage': {
      const cleared = Array.isArray(d.cleared) ? (d.cleared as { kind: string; used: number }[]) : [];
      return cleared.length
        ? `Reset today's limits: ${cleared.map((c) => `${kindLabel(c.kind)} (${c.used} used)`).join(', ')}`
        : "Reset today's limits (nothing was used yet)";
    }
    default:
      return e.action.replace(/_/g, ' ');
  }
}
