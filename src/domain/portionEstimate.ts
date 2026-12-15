// "Not sure? Work it out": suggest an adult portion size from height, weight, age,
// sex, activity and whether someone wants to keep, lose or gain weight. Nothing here
// is stored; the helper only picks one of the sizes in domain/household.
//
// Daily calories: Mifflin-St Jeor resting energy, times an activity factor, then
// 500 less to lose (about 1 lb / 0.5 kg a week) or 500 more to gain, never under
// 1,200. The size: smaller adult under 1,700, adult 1,700 to 2,650 (a wide middle,
// so most women and men are "Adult": a 5'4" 170 lb woman is about 2,000, a 5'10"
// 180 lb man about 2,400, a 6'0" 200 lb man 2,600), larger adult 2,650 to 3,000, very large
// adult 3,000 or more.

import type { PortionSize } from './household';

export type Sex = 'male' | 'female';
export type Activity = 'sitting' | 'light' | 'active' | 'very';
export type WeightGoal = 'lose' | 'maintain' | 'gain';

/** The usual multipliers on resting energy: desk job, light exercise 1–3 days, most days, hard daily exercise or a physical job. */
export const ACTIVITY_FACTOR: Record<Activity, number> = { sitting: 1.2, light: 1.375, active: 1.55, very: 1.725 };
export const ACTIVITIES: Activity[] = ['sitting', 'light', 'active', 'very'];

/** Calories a day to take off or add for each goal. */
export const GOAL_ADJUSTMENT: Record<WeightGoal, number> = { lose: -500, maintain: 0, gain: 500 };
export const WEIGHT_GOALS: WeightGoal[] = ['maintain', 'lose', 'gain'];

/** The lowest daily calories we'd suggest, even when losing weight. */
export const MIN_CALORIES = 1200;

export interface Body {
  heightCm: number;
  weightKg: number;
  age: number;
  /** Optional: without it, halfway between the male and female formulas. */
  sex?: Sex;
  activity: Activity;
  goal: WeightGoal;
}

// What the helper accepts. Outside these, the numbers are probably a typo.
const RANGE = { heightCm: [120, 230], weightKg: [30, 300], age: [18, 110] } as const;

/** Resting energy (Mifflin-St Jeor): 10 × kg + 6.25 × cm − 5 × age, +5 for men, −161 for women. */
export function restingCalories(b: Pick<Body, 'heightCm' | 'weightKg' | 'age' | 'sex'>): number {
  const sexTerm = b.sex === 'male' ? 5 : b.sex === 'female' ? -161 : -78;
  return 10 * b.weightKg + 6.25 * b.heightCm - 5 * b.age + sexTerm;
}

/** Calories a day for this body, activity and goal, to the nearest 50. */
export function dailyCalories(b: Body): number {
  const kcal = restingCalories(b) * ACTIVITY_FACTOR[b.activity] + GOAL_ADJUSTMENT[b.goal];
  return Math.max(MIN_CALORIES, Math.round(kcal / 50) * 50);
}

/** Where each adult size starts, in calories a day. Below the first is a smaller adult. */
export const ADULT_SIZE_FROM = { adult: 1700, large_adult: 2650, xl_adult: 3000 } as const;

/** The adult size for these daily calories (ADULT_SIZE_FROM). */
export function adultSizeForCalories(kcal: number): PortionSize {
  if (kcal < ADULT_SIZE_FROM.adult) return 'small_adult';
  if (kcal < ADULT_SIZE_FROM.large_adult) return 'adult';
  if (kcal < ADULT_SIZE_FROM.xl_adult) return 'large_adult';
  return 'xl_adult';
}

export type Suggestion =
  | { kind: 'size'; calories: number; portion: PortionSize }
  /** Not everything is filled in yet. */
  | { kind: 'incomplete' }
  /** Under 18: the adult formula doesn't apply; teen, child or small child instead. */
  | { kind: 'under18' }
  /** A height, weight or age no adult has: probably a typo. */
  | { kind: 'range' };

/** What the helper shows for what's been typed so far. */
export function suggestAdultSize(b: Partial<Body>): Suggestion {
  const { heightCm, weightKg, age, activity, goal } = b;
  if (heightCm === undefined || weightKg === undefined || age === undefined || !activity || !goal) return { kind: 'incomplete' };
  if (age >= 1 && age < RANGE.age[0]) return { kind: 'under18' };
  const inRange = (v: number, [lo, hi]: readonly [number, number]) => v >= lo && v <= hi;
  if (!inRange(heightCm, RANGE.heightCm) || !inRange(weightKg, RANGE.weightKg) || !inRange(age, RANGE.age)) return { kind: 'range' };
  const calories = dailyCalories({ heightCm, weightKg, age, sex: b.sex, activity, goal });
  return { kind: 'size', calories, portion: adultSizeForCalories(calories) };
}

/** A typed number: "5.5" or "5,5" (Spanish), spaces around it allowed. Undefined when it isn't one. */
export function parseAmount(s: string): number | undefined {
  const t = s.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(t)) return undefined;
  return Number(t);
}

/** "3,000" in English, "3000" in Spanish (as the size hints write them). */
export function formatCalories(kcal: number, lang: 'en' | 'es'): string {
  const whole = String(Math.round(kcal));
  return lang === 'es' ? whole : whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** Your "goal" setting (which recipe version you see) as the helper's starting goal. */
export function weightGoalFor(goal: 'cut' | 'maintain' | 'bulk' | undefined): WeightGoal {
  return goal === 'cut' ? 'lose' : goal === 'bulk' ? 'gain' : 'maintain';
}

/** Feet and inches to centimeters. Missing inches count as 0 ("6" ft is 6'0"). */
export const feetInchesToCm = (feet: number, inches = 0) => (feet * 12 + inches) * 2.54;
export const poundsToKg = (lb: number) => lb * 0.45359237;
