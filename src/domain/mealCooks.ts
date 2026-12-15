// Who's cooking: each planned meal (dinner, and breakfast and lunch when the week
// plan has them) can have a cook, and the cook gets a reminder the day before.
// Pure, so it's tested without SQLite, Supabase or notifications.
//
// Assignments are keyed by meal: a dinner by its date (as before breakfast and lunch
// had cooks), a breakfast or lunch by "date:meal" (slotKey). They live on this device
// first (src/db/mealCooks.ts) and, in a household, sync through Supabase
// (src/sync/cookSync.ts): dinners in meal_plan_cooks (0011_meal_plan_cooks.sql),
// breakfasts and lunches in meal_plan_daytime_cooks (0015_meal_plan_daytime_cooks.sql).

import type { Member, Person } from './household';
import type { DayMeal } from './recipeTypes';
import { addDays } from './shelfLife';
import { joinList, t, type TKey } from '../i18n';

/**
 * Who cooks: "me" (whoever uses this device), a household member (account), or a
 * person without an account. No cook (null) = "Anyone", the default.
 */
export type CookRef = { kind: 'me' } | { kind: 'member'; id: string } | { kind: 'person'; id: string };

export interface CookAssignment {
  /** The day, YYYY-MM-DD. */
  date: string;
  /** Breakfast or lunch; missing = dinner. */
  meal?: DayMeal;
  /** null = Anyone (kept as a row so un-assigning reaches the other phones). */
  cook: CookRef | null;
  /** The cook's name when it was set, shown if they've since left the household. */
  cookName?: string;
  /** The meal planned when the cook was set (other phones may not have the same plan). */
  recipeId?: string;
  recipeTitle?: string;
  /** Local change time (or the server's, after a pull). */
  updatedAt: string;
  /** Changed here and not uploaded yet. */
  dirty: boolean;
}

/** Assignments by slotKey(date, meal). */
export type CookMap = Record<string, CookAssignment>;

/** A meal on a day. A bare date is that day's dinner. */
export type MealSlot = string | { date: string; meal?: DayMeal };

/** The map key for a meal: the date for dinner, "date:meal" for breakfast and lunch. */
export function slotKey(date: string, meal: DayMeal = 'dinner'): string {
  return meal === 'dinner' ? date : `${date}:${meal}`;
}

function slotOf(s: MealSlot): { date: string; meal: DayMeal } {
  return typeof s === 'string' ? { date: s, meal: 'dinner' } : { date: s.date, meal: s.meal ?? 'dinner' };
}

const MEAL_ORDER: Record<DayMeal, number> = { breakfast: 0, lunch: 1, dinner: 2 };

// ---------- Who can cook ----------

export interface CookOption {
  /** Stable key for the picker: "me", "member:<id>", "person:<id>". */
  key: string;
  ref: CookRef;
  /** "Me" for yourself. */
  name: string;
  initial: string;
  hasAccount: boolean;
  portion?: Person['portion'];
}

export function cookKey(ref: CookRef | null | undefined): string {
  if (!ref) return 'anyone';
  return ref.kind === 'me' ? 'me' : `${ref.kind}:${ref.id}`;
}

/** The same cook, treating "me" and my own member row as one. */
export function sameCook(a: CookRef | null | undefined, b: CookRef | null | undefined, myUserId?: string): boolean {
  return cookKey(normalize(a, myUserId)) === cookKey(normalize(b, myUserId));
}

/** My member row → "me", so it reads as you on this device. */
function normalize(ref: CookRef | null | undefined, myUserId?: string): CookRef | null {
  if (!ref) return null;
  if (ref.kind === 'member' && myUserId && ref.id === myUserId) return { kind: 'me' };
  return ref;
}

/** Is this cook whoever is signed in on this device ("me" when nobody is)? */
export function isMine(ref: CookRef | null | undefined, myUserId?: string): boolean {
  if (!ref) return false;
  if (ref.kind === 'me') return true;
  return ref.kind === 'member' && !!myUserId && ref.id === myUserId;
}

const initialOf = (name: string) => (name.trim().charAt(0) || '?').toUpperCase();

/** The picker's people: Me, the other members, then people without an account. */
export function cookOptions(members: Member[], people: Person[], myUserId?: string): CookOption[] {
  return [
    { key: 'me', ref: { kind: 'me' }, name: t('plan.cookReminder.me'), initial: t('plan.cookReminder.meInitial'), hasAccount: !!myUserId },
    ...members
      .filter((m) => m.userId !== myUserId)
      .map((m): CookOption => {
        const name = m.displayName?.trim() || t('plan.cookReminder.someone');
        return { key: `member:${m.userId}`, ref: { kind: 'member', id: m.userId }, name, initial: initialOf(name), hasAccount: true, portion: m.portion };
      }),
    ...people.map((p): CookOption => {
      const name = p.name?.trim() || t('plan.cookReminder.someone');
      return { key: `person:${p.id}`, ref: { kind: 'person', id: p.id }, name, initial: initialOf(name), hasAccount: false, portion: p.portion };
    }),
  ];
}

/**
 * Who takes turns when you tap "Rotate cooks", by cook key ("me", "member:<id>",
 * "person:<id>"). Only choices that differ from the default are kept; a missing
 * key means the default. Kept on this device (Profile.cookRotation).
 */
export type RotationPicks = Record<string, boolean>;

/** Without a choice: everyone but young children. */
export function inRotationByDefault(o: CookOption): boolean {
  return o.portion !== 'child' && o.portion !== 'small';
}

export function inRotation(o: CookOption, picks?: RotationPicks): boolean {
  return picks?.[o.key] ?? inRotationByDefault(o);
}

/** Put someone in or out of the rotation. Dropping a choice that matches the default lets it follow their portion again. */
export function pickForRotation(picks: RotationPicks | undefined, o: CookOption, on: boolean): RotationPicks {
  const next = { ...picks };
  if (on === inRotationByDefault(o)) delete next[o.key];
  else next[o.key] = on;
  return next;
}

/** Who "Rotate cooks" shares the week between: your choices, else everyone but young children. */
export function rotationCandidates(options: CookOption[], picks?: RotationPicks): CookOption[] {
  return options.filter((o) => inRotation(o, picks));
}

/** The option for a cook, or a stand-in for someone no longer in the household. */
export function optionFor(ref: CookRef | null | undefined, options: CookOption[], myUserId?: string, fallbackName?: string): CookOption | null {
  const n = normalize(ref, myUserId);
  if (!n) return null;
  const found = options.find((o) => o.key === cookKey(n));
  if (found) return found;
  const name = fallbackName?.trim() || t('plan.cookReminder.someone');
  return { key: cookKey(n), ref: n, name, initial: initialOf(name), hasAccount: n.kind !== 'person' };
}

// ---------- Changing assignments ----------

export function cookOn(map: CookMap, at: MealSlot): CookRef | null {
  const { date, meal } = slotOf(at);
  return map[slotKey(date, meal)]?.cook ?? null;
}

/** Set (or clear, with null) the cook for a meal (a bare date: that night's dinner). Returns a new map. */
export function setCook(
  map: CookMap,
  at: MealSlot,
  cook: CookRef | null,
  meta: { cookName?: string; recipeId?: string; recipeTitle?: string } = {},
  now: Date = new Date(),
): CookMap {
  const { date, meal } = slotOf(at);
  const key = slotKey(date, meal);
  const prev = map[key];
  if (!prev && !cook) return map; // already Anyone
  return {
    ...map,
    [key]: {
      date,
      ...(meal !== 'dinner' ? { meal } : {}),
      cook,
      cookName: cook ? meta.cookName : undefined,
      recipeId: meta.recipeId ?? prev?.recipeId,
      recipeTitle: meta.recipeTitle ?? prev?.recipeTitle,
      updatedAt: now.toISOString(),
      dirty: true,
    },
  };
}

export interface PlanNight {
  date: string;
  /** Breakfast or lunch; missing = dinner. */
  meal?: DayMeal;
  recipeId?: string;
  title?: string;
  /** Night (or meal) off: nothing to cook, no cook. */
  off?: boolean;
}

/**
 * Spread the week's unassigned meals fairly: each goes to whoever has cooked that meal
 * (breakfast, lunch or dinner) the fewest times so far, then the fewest meals in all
 * (counting ones already assigned), ties to whoever cooked least recently, then picker
 * order. So nobody ends up with every dinner while someone else gets the breakfasts.
 * Assigned meals are left alone.
 */
export function rotateCooks(nights: PlanNight[], map: CookMap, candidates: CookOption[], myUserId?: string, now: Date = new Date()): CookMap {
  if (!candidates.length) return map;
  const sorted = [...nights]
    .filter((n) => n.recipeId && !n.off)
    .sort((a, b) => a.date.localeCompare(b.date) || MEAL_ORDER[a.meal ?? 'dinner'] - MEAL_ORDER[b.meal ?? 'dinner']);
  const zero = () => new Map(candidates.map((c) => [c.key, 0]));
  const count = zero();
  const byMeal: Record<DayMeal, Map<string, number>> = { breakfast: zero(), lunch: zero(), dinner: zero() };
  const last = new Map(candidates.map((c) => [c.key, -1]));
  const counted = (k: string, meal: DayMeal, i: number) => {
    count.set(k, count.get(k)! + 1);
    byMeal[meal].set(k, byMeal[meal].get(k)! + 1);
    last.set(k, i);
  };
  sorted.forEach((n, i) => {
    const k = cookKey(normalize(cookOn(map, n), myUserId));
    if (count.has(k)) counted(k, n.meal ?? 'dinner', i);
  });
  let next = map;
  sorted.forEach((n, i) => {
    if (cookOn(next, n)) return;
    const meal = byMeal[n.meal ?? 'dinner'];
    const pick = [...candidates].sort(
      (a, b) =>
        meal.get(a.key)! - meal.get(b.key)! ||
        count.get(a.key)! - count.get(b.key)! ||
        last.get(a.key)! - last.get(b.key)! ||
        candidates.indexOf(a) - candidates.indexOf(b),
    )[0];
    counted(pick.key, n.meal ?? 'dinner', i);
    next = setCook(next, n, pick.ref, { cookName: pick.name, recipeId: n.recipeId, recipeTitle: n.title }, now);
  });
  return next;
}

/** Drop assignments for days more than `keepDays` ago that have nothing left to upload. */
export function pruneOld(map: CookMap, today: string, keepDays = 14): CookMap {
  const cutoff = addDays(today, -keepDays);
  const out: CookMap = {};
  for (const [key, a] of Object.entries(map)) if (a.date >= cutoff || a.dirty) out[key] = a;
  return out;
}

// ---------- Tonight ----------

const LINES: Record<DayMeal, { you: TKey; other: TKey }> = {
  breakfast: { you: 'plan.cookReminder.youBreakfast', other: 'plan.cookReminder.otherBreakfast' },
  lunch: { you: 'plan.cookReminder.youLunch', other: 'plan.cookReminder.otherLunch' },
  dinner: { you: 'plan.cookReminder.youTonight', other: 'plan.cookReminder.otherTonight' },
};

/**
 * "Breakfast: Sam is cooking Pancakes", "You're cooking Soup for lunch", "Tonight: Sam is
 * cooking Chicken tikka", "You're cooking Chicken tikka tonight", or null (no cook).
 */
export function mealLine(
  map: CookMap,
  today: string,
  meal: DayMeal,
  plannedTitle: string | undefined,
  options: CookOption[],
  myUserId?: string,
): string | null {
  const a = map[slotKey(today, meal)];
  if (!a?.cook) return null;
  const title = plannedTitle ?? a.recipeTitle;
  if (!title) return null;
  if (isMine(a.cook, myUserId)) return t(LINES[meal].you, { title });
  const who = optionFor(a.cook, options, myUserId, a.cookName)?.name ?? t('plan.cookReminder.someone');
  return t(LINES[meal].other, { who, title });
}

/** "Tonight: Sam is cooking Chicken tikka", "You're cooking Chicken tikka tonight", or null (no cook). */
export function tonightLine(
  map: CookMap,
  today: string,
  plannedTitle: string | undefined,
  options: CookOption[],
  myUserId?: string,
): string | null {
  return mealLine(map, today, 'dinner', plannedTitle, options, myUserId);
}

// ---------- Reminders the day before ----------

export interface CookReminderSettings {
  on: boolean;
  hour: number;
  minute: number;
  /**
   * Also remind about meals cooked by people without an account (usually kids):
   * they have no phone in the household to remind them, so this one does.
   */
  people: boolean;
}

/** On by default (for meals assigned to you, and to people without an account), at 6 pm the day before. */
export const DEFAULT_COOK_REMINDER: CookReminderSettings = { on: true, hour: 18, minute: 0, people: true };

export function cookReminderOf(profile: { cookReminder?: Partial<CookReminderSettings> }): CookReminderSettings {
  return { ...DEFAULT_COOK_REMINDER, ...profile.cookReminder };
}

/** Cook reminders have ids starting with this; no other notification does. */
export const COOK_REMINDER_PREFIX = 'cook-reminder-';

export interface CookReminder {
  id: string;
  /** When it goes off. */
  at: Date;
  title: string;
  body: string;
  /** The day it's about. */
  date: string;
}

export interface ReminderNight {
  date: string;
  /** Breakfast or lunch; missing = dinner. */
  meal?: DayMeal;
  title?: string;
  /** Ingredients still to buy for that meal; undefined = not known on this device. */
  missing?: number;
  off?: boolean;
}

const FOR_MEAL: Record<DayMeal, TKey> = {
  breakfast: 'plan.cookReminder.forBreakfast',
  lunch: 'plan.cookReminder.forLunch',
  dinner: 'plan.cookReminder.forDinner',
};

/**
 * The reminder for the meals one cook makes tomorrow, breakfast first. Dinner alone reads
 * as it always has ("You're cooking Chicken tikka tomorrow."); otherwise each dish says its
 * meal ("You're cooking Pancakes for breakfast and Chicken tikka for dinner tomorrow.").
 * With `who` (someone without an account) it's "Mia is cooking …". `missing` is the total
 * still to buy; undefined when this device doesn't know it.
 */
export function mealsReminderText(meals: { meal?: DayMeal; title: string }[], missing?: number, who?: string): { title: string; body: string } {
  const sorted = [...meals].sort((a, b) => MEAL_ORDER[a.meal ?? 'dinner'] - MEAL_ORDER[b.meal ?? 'dinner']);
  const only = sorted.length === 1 && (sorted[0].meal ?? 'dinner') === 'dinner';
  const title = only ? sorted[0].title : joinList(sorted.map((m) => t(FOR_MEAL[m.meal ?? 'dinner'], { title: m.title })));
  return cookReminderText(title, missing, who);
}

/** "You're cooking …", or with `who` (someone without an account) "Mia is cooking …". */
export function cookReminderText(title: string, missing?: number, who?: string): { title: string; body: string } {
  const start = who ? t('plan.cookReminder.notifyOtherStart', { who, title }) : t('plan.cookReminder.notifyStart', { title });
  return {
    title: who ? t('plan.cookReminder.notifyOtherTitle', { who }) : t('plan.cookReminder.notifyTitle'),
    body:
      missing === undefined
        ? start
        : missing > 0
          ? t('plan.cookReminder.notifyMissing', { start, count: missing })
          : t('plan.cookReminder.notifyHave', { start }),
  };
}

/**
 * Does this device remind about a meal with this cook? Yours (the person signed in
 * here, "me" when nobody is), and, with `people` on, someone without an account.
 */
export function remindsHere(ref: CookRef | null | undefined, myUserId: string | undefined, settings: Pick<CookReminderSettings, 'people'>): boolean {
  return isMine(ref, myUserId) || (settings.people && ref?.kind === 'person');
}

/**
 * The reminders this device should have: the day before each day with a meal it
 * reminds about (remindsHere), at the chosen time, if that time hasn't passed. One
 * reminder a day per cook, naming all their meals that day: yours, and one for each
 * person without an account who cooks. `options` names those people ("Mia is
 * cooking …"); without them, the name saved with the assignment is used.
 */
export function desiredCookReminders(args: {
  nights: ReminderNight[];
  map: CookMap;
  myUserId?: string;
  settings: CookReminderSettings;
  now: Date;
  options?: CookOption[];
}): CookReminder[] {
  if (!args.settings.on) return [];
  // Keyed by the reminder's id after the prefix: the date for yours, "date-<person id>" for someone else's.
  const groups = new Map<string, { date: string; who?: string; meals: { meal?: DayMeal; title: string; missing?: number }[] }>();
  const seen = new Set<string>();
  for (const n of args.nights) {
    const key = slotKey(n.date, n.meal);
    const a = args.map[key];
    if (n.off || !a || seen.has(key) || !remindsHere(a.cook, args.myUserId, args.settings)) continue;
    const title = n.title ?? a.recipeTitle;
    if (!title) continue;
    seen.add(key);
    const person = !isMine(a.cook, args.myUserId) && a.cook?.kind === 'person' ? a.cook : undefined;
    const id = person ? `${n.date}-${person.id}` : n.date;
    let g = groups.get(id);
    if (!g) {
      g = { date: n.date, who: person ? optionFor(person, args.options ?? [], args.myUserId, a.cookName)?.name : undefined, meals: [] };
      groups.set(id, g);
    }
    g.meals.push({ meal: n.meal, title, missing: n.missing });
  }
  const out: CookReminder[] = [];
  // By date, and on each day yours first (a date sorts before "date-…").
  for (const [id, g] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const at = new Date(`${g.date}T12:00:00`);
    at.setDate(at.getDate() - 1);
    at.setHours(args.settings.hour, args.settings.minute, 0, 0);
    if (at <= args.now) continue;
    const missing = g.meals.every((m) => m.missing !== undefined) ? g.meals.reduce((n, m) => n + m.missing!, 0) : undefined;
    out.push({ id: `${COOK_REMINDER_PREFIX}${id}`, at, date: g.date, ...mealsReminderText(g.meals, missing, g.who) });
  }
  return out;
}

/** A notification already scheduled, as far as the diff needs to know. */
export interface ScheduledReminder {
  id: string;
  title?: string | null;
  body?: string | null;
  /** When it goes off (ISO), as we stored it in the notification's data. */
  at?: string | null;
}

/**
 * What to cancel and what to (re)schedule so the scheduled cook reminders match
 * `desired`. Only ids with the cook prefix are ever cancelled; unchanged ones stay.
 */
export function diffCookReminders(scheduled: ScheduledReminder[], desired: CookReminder[]): { cancel: string[]; schedule: CookReminder[] } {
  const mine = scheduled.filter((s) => s.id.startsWith(COOK_REMINDER_PREFIX));
  const want = new Map(desired.map((d) => [d.id, d]));
  const cancel: string[] = [];
  const keep = new Set<string>();
  for (const s of mine) {
    const d = want.get(s.id);
    if (d && s.title === d.title && s.body === d.body && s.at === d.at.toISOString()) keep.add(s.id);
    else cancel.push(s.id);
  }
  return { cancel, schedule: desired.filter((d) => !keep.has(d.id)) };
}

// ---------- Sync (meal_plan_cooks 0011, meal_plan_daytime_cooks 0015) ----------

/**
 * A row of public.meal_plan_cooks (dinners; no meal column) or
 * public.meal_plan_daytime_cooks (breakfasts and lunches; meal says which).
 */
export interface CookWireRow {
  household_id: string;
  plan_date: string;
  /** Only in meal_plan_daytime_cooks. */
  meal?: 'breakfast' | 'lunch';
  recipe_id: string | null;
  recipe_title: string | null;
  cook_kind: 'member' | 'person' | null;
  cook_id: string | null;
  cook_name: string | null;
  deleted: boolean;
  updated_at?: string;
}

/** The server row for an assignment. "Me" becomes my member id, so it needs one (else null: wait). */
export function toWire(a: CookAssignment, householdId: string, myUserId: string | undefined): CookWireRow | null {
  let kind: CookWireRow['cook_kind'] = null;
  let id: string | null = null;
  if (a.cook?.kind === 'me') {
    if (!myUserId) return null;
    kind = 'member';
    id = myUserId;
  } else if (a.cook) {
    kind = a.cook.kind;
    id = a.cook.id;
  }
  return {
    household_id: householdId,
    plan_date: a.date,
    ...(a.meal && a.meal !== 'dinner' ? { meal: a.meal } : {}),
    recipe_id: a.recipeId ?? null,
    recipe_title: a.recipeTitle ?? null,
    cook_kind: kind,
    cook_id: id,
    cook_name: a.cook ? (a.cookName ?? null) : null,
    deleted: !a.cook,
  };
}

export function fromWire(r: CookWireRow): CookAssignment {
  const date = String(r.plan_date).slice(0, 10);
  const cook: CookRef | null = r.deleted || !r.cook_kind || !r.cook_id ? null : { kind: r.cook_kind, id: r.cook_id };
  return {
    date,
    ...(r.meal === 'breakfast' || r.meal === 'lunch' ? { meal: r.meal } : {}),
    cook,
    cookName: cook ? (r.cook_name ?? undefined) : undefined,
    recipeId: r.recipe_id ?? undefined,
    recipeTitle: r.recipe_title ?? undefined,
    updatedAt: String(r.updated_at ?? ''),
    dirty: false,
  };
}

/** Merge pulled rows: a local change not uploaded yet wins; otherwise the server's version. */
export function applyRemote(map: CookMap, rows: CookWireRow[]): { map: CookMap; changed: number } {
  let changed = 0;
  const next = { ...map };
  for (const r of rows) {
    const incoming = fromWire(r);
    const key = slotKey(incoming.date, incoming.meal);
    const mine = next[key];
    if (mine?.dirty) continue;
    if (mine && mine.updatedAt === incoming.updatedAt) continue;
    if (!mine && !incoming.cook) continue; // nothing to un-assign
    next[key] = incoming;
    changed += 1;
  }
  return { map: next, changed };
}

/** After an upload: rows that haven't changed since we read them are no longer dirty. */
export function markClean(map: CookMap, sent: { date: string; meal?: DayMeal; updatedAt: string }[]): CookMap {
  const next = { ...map };
  for (const s of sent) {
    const key = slotKey(s.date, s.meal);
    const a = next[key];
    if (a && a.dirty && a.updatedAt === s.updatedAt) next[key] = { ...a, dirty: false };
  }
  return next;
}

/**
 * The household database hasn't run 0011 (or 0015) yet: PostgREST answers 404 with PGRST205
 * ("Could not find the table … in the schema cache"), or Postgres says 42P01.
 */
export function isMissingTable(err: { code?: string | null; message?: string | null; status?: number | null } | null | undefined): boolean {
  if (!err) return false;
  if (err.code === 'PGRST205' || err.code === '42P01') return true;
  if (err.status === 404) return true;
  return /could not find the table|relation .* does not exist/i.test(err.message ?? '');
}
