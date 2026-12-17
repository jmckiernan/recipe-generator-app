// Admin → Users and Admin → Activity log: the shapes the admin-only database
// functions return (supabase/migrations/0016_admin_controls.sql), and plain-English
// lines for them. Pure, so it's tested without Supabase. The Admin screen stays in
// English, so nothing here is translated.

import { parseAnnouncement, parseShopLinks, parseUpgradeNote } from './content';
import {
  AI_FEATURE_IDS,
  DEFAULT_AI_PAUSE,
  modelName,
  parseAiModels,
  parseAiPause,
  parseBillingSettings,
  parseReferralSettings,
  parseTrialDaysSetting,
} from './adminSettings';
import { FEATURE_IDS, type FeatureId, parseFeatureAccess, parseFeatureSwitches, type Switch } from './features';

// ---------- Shapes ----------

/** Why someone is paid right now (paid_reason() in 0016); null = free. 'household' =
 *  someone else in their household pays for a Family plan. */
export type PaidReason = 'plan' | 'household' | 'gift' | 'invite' | null;

export type PlanName = 'free' | 'paid' | 'family';

/** plan_status() from 0014_family_plan.sql, plus who pays for a Family plan. */
export interface PlanStatus {
  plan: PlanName;
  source: 'own' | 'household' | 'gift' | 'invite' | 'none';
  /** Whose usage rows count: theirs, or the payer's on a Family plan. */
  pool: string;
  payer: string | null;
  max_people: number;
  payer_email?: string | null;
}

/** This period's use of one counted kind against their plan's allowance. */
export interface UsageNow {
  kind: string;
  period: 'day' | 'month';
  limit: number;
  used: number;
  /** Used before a reset this period (doesn't count against the limit). */
  reset?: number;
}

/** One row of admin_find_users(). */
export interface UserHit {
  id: string;
  email: string | null;
  created_at: string | null;
  last_sign_in_at: string | null;
  paid_reason: PaidReason;
  /** Which plan they're on (needs 0014 and 0016). */
  plan?: PlanName | null;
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
  /** Missing before 0016 is run with 0014 in place. */
  plan_status?: PlanStatus;
  /** This period's use (the household's shared allowance on a Family plan). */
  usage?: UsageNow[];
  plan: { plan: PlanName; paid_until: string | null; updated_at: string | null } | null;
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
  spending: {
    name: 'Spending page',
    what: 'Food report → Spending: what receipts add up to each month, waste as a share of it, meals cooked and their cost, and the prices list. No AI; receipt prices improve every estimate on any plan.',
  },
  eating_out: {
    name: 'Eating out',
    what: 'Spending → Groceries vs eating out: meals out against grocery money, month by month, and "Add a meal out". No AI. When this is free, free accounts see this part of Spending even while the rest of the page is paid.',
  },
};

/** The kinds the server counts (plan_limits / usage_daily): each day, or each month for site searches. */
export const KIND_LABELS: Record<string, string> = { ai: 'AI requests', youtube_search: 'YouTube searches', site_search: 'Recipe-site searches' };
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

const FAMILY_WORD = 'Family';

/** Free, paid or Family, and why, in a line: "Paid · subscription, renews Jan 5, 2027". */
export function planLine(
  d: Pick<UserDetail, 'paid_reason' | 'plan' | 'billing' | 'gift' | 'invite'> & Partial<Pick<UserDetail, 'plan_status'>>,
  now: Date,
): { paid: boolean; line: string } {
  const b = d.billing;
  const end = b?.current_period_end ? day(b.current_period_end) : null;
  switch (d.paid_reason) {
    case 'plan': {
      const name = d.plan_status?.plan === 'family' || d.plan?.plan === 'family' ? FAMILY_WORD : 'Paid';
      if (b?.subscription_status === 'trialing') return { paid: true, line: `${name} · Stripe free trial${end ? `, ${b.cancel_at_period_end ? 'cancelled, ends' : 'first payment'} ${end}` : ''}` };
      if (b?.subscription_status === 'past_due') return { paid: true, line: `${name} · last payment failed; Stripe is retrying the card (a few days of grace)` };
      if (b?.subscription_status === 'active') return { paid: true, line: `${name} · subscription${end ? `, ${b.cancel_at_period_end ? 'cancelled, ends' : 'renews'} ${end}` : ''}` };
      const until = d.plan?.paid_until;
      return { paid: true, line: `${name} · set in user_plans${until ? ` until ${day(until)}` : ' with no end date'}` };
    }
    case 'household': {
      const payer = d.plan_status?.payer_email;
      return { paid: true, line: `${FAMILY_WORD} · paid for by ${payer ?? 'someone else in their household'}` };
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
  /** Used before a reset this period (doesn't count against the limit). */
  reset: number;
  /** null = no limit set for their plan. */
  limit: number | null;
  /** The allowance resets each day (midnight UTC) or each month (the 1st). */
  period: 'day' | 'month';
  /** On a Family plan the household shares one allowance. */
  shared: boolean;
}

const kindOrder = (kind: string) => {
  const i = Object.keys(KIND_LABELS).indexOf(kind);
  return i < 0 ? 99 : i;
};

/**
 * Their use this period against their plan's allowances, one line per counted kind.
 * From `usage` (0016 with 0014: period-aware, and the household's shared use on a
 * Family plan) when it's there, else from today's rows and the limits table.
 */
export function usageToday(
  d: Pick<UserDetail, 'usage_today' | 'paid_reason'> & Partial<Pick<UserDetail, 'usage' | 'plan_status'>>,
  limits: { plan: string; kind: string; daily_limit: number; period?: string }[],
): UsageToday[] {
  const today = (kind: string) => d.usage_today.filter((u) => u.kind === kind).reduce((n, u) => n + u.used, 0);
  if (d.usage) {
    const shared = d.plan_status?.plan === 'family';
    const rows: UsageToday[] = d.usage.map((u) => ({
      kind: u.kind,
      label: kindLabel(u.kind),
      used: u.used,
      reset: u.reset ?? 0,
      limit: u.limit,
      period: u.period === 'month' ? 'month' : 'day',
      shared,
    }));
    // A kind with no limit set for their plan: show what they used today.
    for (const kind of Object.keys(KIND_LABELS)) {
      if (!rows.some((r) => r.kind === kind)) {
        rows.push({ kind, label: kindLabel(kind), used: today(kind), reset: today(`${kind}_reset`), limit: null, period: 'day', shared: false });
      }
    }
    return rows.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind));
  }
  const plan = d.paid_reason === 'household' ? 'family' : d.paid_reason ? 'paid' : 'free';
  // Before 0014 there are no monthly kinds, so leave out any kind nobody has a limit for.
  const kinds = Object.keys(KIND_LABELS).filter((kind) => kind !== 'site_search' || limits.some((l) => l.kind === kind));
  return kinds.map((kind) => {
    const row = limits.find((l) => l.plan === plan && l.kind === kind);
    return {
      kind,
      label: kindLabel(kind),
      // Without `usage` only today's rows are known, so a monthly count isn't shown here.
      used: row?.period === 'month' ? 0 : today(kind),
      reset: row?.period === 'month' ? 0 : today(`${kind}_reset`),
      limit: row?.daily_limit ?? null,
      period: row?.period === 'month' ? 'month' : 'day',
      shared: false,
    };
  });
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
    case 'feature_switches': {
      const a = parseFeatureSwitches(oldV);
      const b = parseFeatureSwitches(newV);
      const words: Record<Switch, string> = { on: 'on', testers: 'testers only', off: 'off' };
      const changed = FEATURE_IDS.filter((id) => a[id] !== b[id]).map((id) => `${ADMIN_FEATURES[id].name} → ${words[b[id]]}`);
      return `Features on or off: ${changed.length ? changed.join(', ') : 'saved with no change'}`;
    }
    case 'ai_models': {
      const a = parseAiModels(oldV);
      const b = parseAiModels(newV);
      const words = (p: (typeof b)[keyof typeof b]) =>
        p?.model || p?.effort ? [p.model ? modelName(p.model) : 'the server’s model', p.effort ? `${p.effort} effort` : ''].filter(Boolean).join(', ') : 'server default';
      const changed = AI_FEATURE_IDS.filter((id) => JSON.stringify(a[id] ?? null) !== JSON.stringify(b[id] ?? null)).map(
        (id) => `${ADMIN_FEATURES[id].name} → ${words(b[id])}`,
      );
      return `AI models: ${changed.length ? changed.join(', ') : 'saved with no change'}`;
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
      const all = (p: typeof a) => p.scope === 'all';
      if (!a.paused && b.paused) return all(b) ? 'Paused every online feature (maintenance)' : 'Paused all AI features';
      if (a.paused && !b.paused) return all(a) ? 'Turned online features back on' : 'Turned AI features back on';
      if (b.paused && all(a) !== all(b)) return all(b) ? 'Widened the pause to every online feature' : 'Narrowed the pause to AI features only';
      if (all(a) !== all(b)) return all(b) ? 'Set the next pause to stop every online feature' : 'Set the next pause to stop AI features only';
      return 'Changed the AI pause message';
    }
    case 'announcement': {
      const a = parseAnnouncement(oldV);
      const b = parseAnnouncement(newV);
      const quote = b.message.length > 60 ? `${b.message.slice(0, 57)}…` : b.message;
      if (b.on && !a.on) return `Showed an announcement: “${quote}”${b.until ? ` until ${day(b.until)}` : ''}`;
      if (!b.on && a.on) return 'Turned the announcement off';
      return b.on ? `Changed the announcement: “${quote}”` : 'Changed the announcement (it’s off)';
    }
    case 'upgrade_note': {
      const b = parseUpgradeNote(newV);
      return b.message ? `Upgrade card note: “${b.message}”` : 'Removed the Upgrade card note';
    }
    case 'shop_links': {
      const a = parseShopLinks(oldV);
      const b = parseShopLinks(newV);
      const names = { gear: 'gear links', proteinPowder: 'protein powder links', walmartGrocery: 'Walmart grocery links' } as const;
      const parts = (Object.keys(names) as (keyof typeof names)[]).filter((k) => a[k] !== b[k]).map((k) => `${names[k]} ${b[k] ? 'on' : 'off'}`);
      if (a.amazonTag !== b.amazonTag) parts.push(b.amazonTag ? `Amazon id ${b.amazonTag}` : 'Amazon id back to the build’s');
      if (JSON.stringify(a.walmart) !== JSON.stringify(b.walmart)) parts.push(b.walmart.publisherId ? 'new Walmart ids' : 'Walmart ids back to the build’s');
      return `Shop links: ${parts.length ? parts.join(', ') : 'saved with no change'}`;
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
      if (a.family !== b.family) parts.push(`Family plan ${onOff(b.family)}`);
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
      return `${d.period === 'month' ? 'Monthly' : 'Daily'} limit, ${d.plan} plan, ${kindLabel(String(d.kind ?? ''))}: ${d.old ?? 'none'} → ${d.new}`;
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
      const whose = d.household === true ? " the household's shared" : '';
      return cleared.length
        ? `Reset${whose} limits: ${cleared.map((c) => `${kindLabel(c.kind)} (${c.used} used)`).join(', ')}`
        : `Reset${whose} limits (nothing was used yet)`;
    }
    case 'tester_on':
      return 'Made them a tester';
    case 'tester_off':
      return 'Took them off the testers';
    case 'ai_block':
      return `Blocked them from AI features and YouTube search${typeof d.note === 'string' && d.note ? ` (“${d.note}”)` : ''}`;
    case 'ai_unblock':
      return 'Let them use AI features again';
    case 'delete_account': {
      const parts: string[] = [];
      const n = typeof d.subscriptions_cancelled === 'number' ? d.subscriptions_cancelled : 0;
      if (n) parts.push(`cancelled ${n} Stripe subscription${n === 1 ? '' : 's'}`);
      if (d.stripe_customer_deleted === true) parts.push('deleted the Stripe customer');
      if (d.household_removed === true) parts.push('deleted their household');
      else if (d.household_left === true) parts.push('took them out of their household');
      return `Deleted the account${parts.length ? ` (${parts.join(', ')})` : ''}`;
    }
    case 'bank_status': {
      const verb = d.new === 'retired' ? 'Retired' : d.old === 'draft' ? 'Published' : 'Brought back';
      const versions = Array.isArray(d.versions) && d.versions.length ? `, with ${(d.versions as string[]).join(', ')}` : '';
      return `${verb} the bank recipe “${d.title ?? d.id}”${versions}`;
    }
    case 'bank_edit': {
      const changed = Array.isArray(d.changed) ? (d.changed as string[]).join(', ') : '';
      const baby = d.baby_review_dropped === true ? '; the baby-friendly review was dropped' : '';
      return `Edited the bank recipe “${d.title ?? d.id}”${changed ? ` (${changed})` : ''}${baby}`;
    }
    case 'bank_delete': {
      const deleted = Array.isArray(d.deleted) ? (d.deleted as string[]) : [];
      return `Deleted the draft “${d.title ?? d.id}”${deleted.length > 1 ? ` and ${deleted.length - 1} draft version${deleted.length > 2 ? 's' : ''}` : ''}`;
    }
    default:
      return e.action.replace(/_/g, ' ');
  }
}
