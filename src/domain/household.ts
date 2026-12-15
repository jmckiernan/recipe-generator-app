// Household rules that don't depend on Supabase: whose allergies count, who
// you're cooking for (members and people without an account, like kids), how
// many servings that is, and invite codes.

import { t, type TKey } from '../i18n';

/**
 * How much someone eats, as a share of an adult serving. Adults come in sizes
 * too: a petite adult eats far less than a tall, heavy one. A serving is sized
 * for an average-size woman or man (1,700 to 2,600 calories a day, about 2,200
 * in the middle); smaller adults eat under 1,700, larger 2,600 to 3,000 and very
 * large 3,000 or more, so ¾, 1¼ and 1½ servings (domain/portionEstimate).
 */
export type PortionSize = 'small_adult' | 'adult' | 'large_adult' | 'xl_adult' | 'teen' | 'child' | 'small';

export interface PortionOption {
  value: PortionSize;
  readonly label: string;
  multiplier: number;
  /** Grown-ups (by size) or kids (by age), for showing them as two rows. */
  group: 'adult' | 'kid';
}

/** `label` is read in the current language each time (a getter). */
const portion = (value: PortionSize, multiplier: number, group: PortionOption['group']): PortionOption => ({
  value,
  multiplier,
  group,
  get label() {
    return t(`account.household.portions.${value}` as TKey);
  },
});

/** Adults smallest to largest, then kids oldest to youngest. Also the order of portionSummary. */
export const PORTIONS: PortionOption[] = [
  portion('small_adult', 0.75, 'adult'),
  portion('adult', 1, 'adult'),
  portion('large_adult', 1.25, 'adult'),
  portion('xl_adult', 1.5, 'adult'),
  portion('teen', 1.25, 'kid'),
  portion('child', 0.6, 'kid'),
  portion('small', 0.4, 'kid'),
];

export function portionMultiplier(p: PortionSize | undefined): number {
  return PORTIONS.find((x) => x.value === p)?.multiplier ?? 1;
}

/**
 * The portion a household database without the adult sizes (before migration
 * 0021) accepts: any adult size is stored as a plain adult there.
 */
export function legacyPortion(p: PortionSize): 'adult' | 'teen' | 'child' | 'small' {
  return p === 'small_adult' || p === 'large_adult' || p === 'xl_adult' ? 'adult' : p;
}

export function portionLabel(p: PortionSize | undefined): string {
  return PORTIONS.find((x) => x.value === p)?.label ?? t('account.household.portions.adult');
}

export function isPortionSize(v: unknown): v is PortionSize {
  return PORTIONS.some((x) => x.value === v);
}

export interface Member {
  userId: string;
  displayName: string;
  allergies: string[];
  /** Softer than allergies: these lower a recipe's ranking. Missing before the 0010 household update. */
  dislikes?: string[];
  portion?: PortionSize;
  /** Prefers mild food: spicy recipes rank lower. */
  mild?: boolean;
}

/** Someone the household cooks for who has no account (usually a kid). Any member can edit them. */
export interface Person {
  id: string;
  name: string;
  allergies: string[];
  dislikes: string[];
  portion: PortionSize;
  mild: boolean;
}

/** Anyone you might be cooking for: a member or a person without an account. */
export interface Eater {
  id: string;
  name: string;
  allergies: string[];
  dislikes: string[];
  portion: PortionSize;
  mild: boolean;
  hasAccount: boolean;
}

/** Who you're cooking for: everyone in the house, just you, or specific people (user ids and person ids). */
export type CookingFor = 'everyone' | 'me' | string[];

/** Everyone but you: other members first, then people without an account. */
export function otherEaters(members: Member[], people: Person[], myUserId: string | undefined): Eater[] {
  return [
    ...members
      .filter((m) => m.userId !== myUserId)
      .map((m) => ({
        id: m.userId,
        name: m.displayName || t('account.household.someone'),
        allergies: m.allergies,
        dislikes: m.dislikes ?? [],
        portion: m.portion ?? 'adult',
        mild: !!m.mild,
        hasAccount: true,
      })),
    ...people.map((p) => ({ ...p, name: p.name || t('account.household.someone'), hasAccount: false })),
  ];
}

/** The people (besides you) whose needs count for this meal. */
export function chosenEaters(cookingFor: CookingFor | undefined, others: Eater[]): Eater[] {
  if (cookingFor === 'me') return [];
  if (cookingFor === 'everyone' || cookingFor === undefined) return others;
  return others.filter((e) => cookingFor.includes(e.id));
}

const clean = (list: string[]) => Array.from(new Set(list.map((a) => a.trim().toLowerCase()).filter(Boolean)));

/**
 * Allergies that suggestions must avoid: always yours, plus those of whoever
 * you're cooking for (members and people without an account). Duplicates removed, lowercase.
 */
export function effectiveAllergies(
  mine: string[],
  members: Member[],
  cookingFor: CookingFor | undefined,
  myUserId: string | undefined,
  people: Person[] = [],
): string[] {
  const chosen = chosenEaters(cookingFor, otherEaters(members, people, myUserId));
  return clean([...mine, ...chosen.flatMap((e) => e.allergies)]);
}

/** Soft preferences of the people at the table, used for ranking (never filtering). */
export interface TablePrefs {
  /** Foods someone you're cooking for doesn't like. Your own dislikes are already in your taste. */
  dislikes: { who: string; food: string }[];
  /** Who prefers mild food ("you" for yourself). */
  mild: string[];
}

export const NO_TABLE_PREFS: TablePrefs = { dislikes: [], mild: [] };

/** What a meal for you plus these people needs. */
export interface TablePlan {
  allergies: string[];
  prefs: TablePrefs;
  /** Adult-sized servings needed, e.g. 2 adults + a child = 2.6, a very large adult + a smaller one = 2.3. */
  servings: number;
  /** "2 adults, 1 child". */
  summary: string;
}

/** Everything about who's at the table: allergies (absolute), dislikes and spice (ranking), servings. */
export function planTable(
  me: { allergies: string[]; portion?: PortionSize; mild?: boolean },
  members: Member[],
  people: Person[],
  cookingFor: CookingFor | undefined,
  myUserId: string | undefined,
): TablePlan {
  const chosen = chosenEaters(cookingFor, otherEaters(members, people, myUserId));
  const dislikes: TablePrefs['dislikes'] = [];
  for (const e of chosen) {
    for (const food of clean(e.dislikes)) dislikes.push({ who: e.name, food });
  }
  const mild = [...(me.mild ? ['you'] : []), ...chosen.filter((e) => e.mild).map((e) => e.name)];
  const portions = [me.portion ?? 'adult', ...chosen.map((e) => e.portion)];
  return {
    allergies: clean([...me.allergies, ...chosen.flatMap((e) => e.allergies)]),
    prefs: { dislikes, mild },
    servings: servingsFor(portions),
    summary: portionSummary(portions),
  };
}

/** Adult-sized servings for these portions, to one decimal place. */
export function servingsFor(portions: (PortionSize | undefined)[]): number {
  return Math.round(portions.reduce((s, p) => s + portionMultiplier(p), 0) * 10) / 10;
}

/** "2 adults, 1 very large adult, 1 teen, 2 small children". */
export function portionSummary(portions: (PortionSize | undefined)[]): string {
  return PORTIONS.map((p) => {
    const n = portions.filter((x) => (x ?? 'adult') === p.value).length;
    return n ? t(`account.household.portionCounts.${p.value}` as TKey, { count: n }) : '';
  })
    .filter(Boolean)
    .join(', ');
}

/**
 * Batches of a recipe that feed everyone: 2.6 servings from a 2-serving recipe
 * is 2 batches. A small overshoot (under a fifth of a serving) still counts as one batch fewer.
 */
export function batchesFor(recipeServings: number | undefined, needed: number | undefined, max = 12): number {
  const per = recipeServings && recipeServings > 0 ? recipeServings : 2;
  if (!needed || needed <= 0) return 1;
  return Math.min(max, Math.max(1, Math.ceil((needed - 0.2) / per)));
}

/** Whole servings likely left over after everyone eats. */
export function leftoverEstimate(madeServings: number, needed: number | undefined): number {
  if (!needed || needed <= 0) return 0;
  return Math.max(0, Math.floor(madeServings - needed + 0.2));
}

/** "k7q-2mx " → "K7Q2MX". */
export function normalizeInviteCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidInviteCode(input: string): boolean {
  return /^[A-Z0-9]{6}$/.test(normalizeInviteCode(input));
}

/** "eggs, Mushrooms ,, kale" → ["eggs", "mushrooms", "kale"]. */
export function parseFoodList(input: string): string[] {
  return clean(input.split(/[,;\n]/));
}

/** Friendly label for the "Cooking for" row. Pass people to include those without an account. */
export function cookingForLabel(cookingFor: CookingFor | undefined, members: Member[], myUserId?: string, people: Person[] = []): string {
  if (cookingFor === 'me') return t('account.household.justMe');
  if (cookingFor === 'everyone' || cookingFor === undefined) return t('account.household.everyone');
  const someone = t('account.household.someone');
  const names = chosenEaters(cookingFor, otherEaters(members, people, myUserId)).map((e) =>
    e.name === someone ? t('account.household.someoneLower') : e.name,
  );
  return names.length ? t('account.household.meAnd', { names: names.join(', ') }) : t('account.household.justMe');

}
