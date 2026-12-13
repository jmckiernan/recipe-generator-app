// The Plan screen's numbers: which plan you're on, today's use against your
// limits, and what paid adds. Pure, so it's tested without Supabase.
// Rows come from user_plans, plan_limits and usage_daily (migration 0004) and
// billing_customers (0009).

export type PlanName = 'free' | 'paid';

export interface UserPlanRow {
  plan: PlanName;
  paid_until: string | null;
}

export interface PlanLimitRow {
  plan: PlanName;
  kind: string;
  daily_limit: number;
}

export interface UsageRow {
  kind: string;
  used: number;
}

export interface BillingRow {
  subscription_status: string | null;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
}

export interface UsageLine {
  kind: string;
  label: string;
  used: number;
  limit: number;
  /** The paid plan's limit for the same thing. */
  paidLimit: number;
}

export interface PlanSummary {
  plan: PlanName;
  /** When paid lapses, if it does. */
  paidUntil: Date | null;
  usage: UsageLine[];
  /** Has a Stripe customer, so the Customer Portal can open. */
  canManage: boolean;
  /** Short line about the subscription, e.g. "Renews Jan 5" or "Ends Jan 5". */
  billingNote?: string;
}

/** The kinds the server meters, in display order. Same numbers as the README table. */
export const KINDS: { kind: string; label: string }[] = [
  { kind: 'ai', label: 'AI requests' },
  { kind: 'youtube_search', label: 'YouTube searches' },
];

/** Shown before the limits load (or when Supabase isn't set up). */
export const DEFAULT_LIMITS: PlanLimitRow[] = [
  { plan: 'free', kind: 'youtube_search', daily_limit: 5 },
  { plan: 'paid', kind: 'youtube_search', daily_limit: 50 },
  { plan: 'free', kind: 'ai', daily_limit: 20 },
  { plan: 'paid', kind: 'ai', daily_limit: 200 },
];

/** Same rule as use_quota(): paid only while paid_until is unset or in the future. */
export function effectivePlan(row: UserPlanRow | null | undefined, now: Date): PlanName {
  if (row?.plan !== 'paid') return 'free';
  return !row.paid_until || Date.parse(row.paid_until) > now.getTime() ? 'paid' : 'free';
}

/** Today in UTC (usage resets at midnight UTC), as YYYY-MM-DD. */
export const utcDay = (now: Date): string => now.toISOString().slice(0, 10);

const shortDate = (d: Date) => d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

export function summarizePlan(args: {
  plan: UserPlanRow | null;
  limits: PlanLimitRow[];
  usage: UsageRow[];
  billing: BillingRow | null;
  now: Date;
}): PlanSummary {
  const plan = effectivePlan(args.plan, args.now);
  const limits = args.limits.length ? args.limits : DEFAULT_LIMITS;
  const limitOf = (p: PlanName, kind: string) => limits.find((l) => l.plan === p && l.kind === kind)?.daily_limit ?? 0;
  const usage = KINDS.map(({ kind, label }) => ({
    kind,
    label,
    used: args.usage.filter((u) => u.kind === kind).reduce((n, u) => n + u.used, 0),
    limit: limitOf(plan, kind),
    paidLimit: limitOf('paid', kind),
  }));
  const paidUntil = plan === 'paid' && args.plan?.paid_until ? new Date(args.plan.paid_until) : null;

  let billingNote: string | undefined;
  const b = args.billing;
  const end = b?.current_period_end ? new Date(b.current_period_end) : null;
  if (b?.subscription_status === 'past_due') billingNote = 'Your last payment didn’t go through. Update your card to keep the paid plan.';
  else if (plan === 'paid' && end && b?.cancel_at_period_end) billingNote = `Cancelled. Paid until ${shortDate(end)}.`;
  else if (plan === 'paid' && end && (b?.subscription_status === 'active' || b?.subscription_status === 'trialing')) billingNote = `Renews ${shortDate(end)}.`;

  return { plan, paidUntil, usage, canManage: Boolean(b), billingNote };
}

/** What paid adds, from the limits, e.g. "200 AI requests a day (free: 20)". */
export function paidPerks(limits: PlanLimitRow[]): string[] {
  const rows = limits.length ? limits : DEFAULT_LIMITS;
  const get = (p: PlanName, kind: string) => rows.find((l) => l.plan === p && l.kind === kind)?.daily_limit ?? 0;
  return KINDS.map(({ kind, label }) => `${get('paid', kind)} ${label} a day (free: ${get('free', kind)})`);
}

/** The message after coming back from Stripe Checkout (?checkout=success|cancelled). */
export function checkoutReturnMessage(param: string | string[] | undefined): { tone: 'ok' | 'info'; text: string } | undefined {
  const v = Array.isArray(param) ? param[0] : param;
  if (v === 'success') return { tone: 'ok', text: 'Thanks! Your payment went through. The paid plan turns on within a minute.' };
  if (v === 'cancelled') return { tone: 'info', text: 'Checkout was cancelled. You weren’t charged.' };
  return undefined;
}

/** The configured price (EXPO_PUBLIC_PAID_PLAN_PRICE, e.g. "$3.99/month"), tidied. */
export function priceLabel(raw: string | undefined): string | undefined {
  const t = raw?.trim();
  return t ? t.slice(0, 40) : undefined;
}
