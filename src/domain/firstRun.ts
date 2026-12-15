// First-run setup: who gets it, and the choices it offers.
// The setup screen is src/app/setup.tsx; its state lives in the settings table (db/firstRun.ts).

import { t, type TKey } from '../i18n';

/** What the app knows about this device's history, read once at start. */
export interface FirstRunSignals {
  /** 'shown' once the setup has opened by itself, 'done' or 'skipped' when it was finished. */
  state?: string;
  /** Food ever added: every row in items, including used, tossed and deleted ones. */
  items: number;
  /** A saved profile (any change on Taste & settings, Household or the setup writes one). */
  hasProfile: boolean;
  /** Anything else that means the app has been used: ratings, cooked meals, food history,
   *  shopping list, saved recipes, bookmarks, people you cook for, a week plan, a past sync. */
  otherUse: number;
  /** Signed in or in a household: their data may still be on its way from the server. */
  signedIn: boolean;
}

/**
 * Show the setup by itself only on a truly fresh start: never shown before, no food,
 * no profile, nothing else used, and not signed in. Anyone who has used the app at all
 * never sees it automatically; they can open it from Taste & settings.
 */
export function shouldOfferFirstRun(s: FirstRunSignals): boolean {
  return !s.state && s.items === 0 && !s.hasProfile && s.otherUse === 0 && !s.signedIn;
}

/** Step 1: things most kitchens keep. Your current staples are always shown too. */
export const STAPLE_CHOICES = [
  'salt',
  'pepper',
  'olive oil',
  'vegetable oil',
  'butter',
  'sugar',
  'brown sugar',
  'flour',
  'baking soda',
  'baking powder',
  'vanilla extract',
  'ground cinnamon',
  'cocoa powder',
  'garlic powder',
  'red pepper flake',
  'soy sauce',
  'vinegar',
  'rice',
  'pasta',
  'garlic',
  'onion',
  'eggs',
  'honey',
  'ketchup',
  'mustard',
  'mayo',
  'hot sauce',
  'chicken broth',
  'canned tomatoes',
  'cumin',
  'paprika',
  'oregano',
];

/**
 * Pantry baking basics. Taste & settings offers them in one tap ("Add baking basics"),
 * so cookies and muffins count as ready to make, not as five things to buy.
 */
export const BAKING_STAPLES = ['brown sugar', 'baking soda', 'baking powder', 'vanilla extract', 'ground cinnamon'];

/** Step 2: the common allergy groups the matcher expands (domain/taste ALLERGEN_GROUPS). */
export const ALLERGY_CHOICES = ['dairy', 'gluten', 'nuts', 'peanuts', 'shellfish', 'fish', 'eggs', 'soy', 'sesame'];

/** Step 2: foods people often don't want suggested. */
export const DISLIKE_CHOICES = ['mushroom', 'olives', 'cilantro', 'onion', 'spicy', 'pork', 'beef', 'seafood', 'tofu', 'eggplant'];

/** Step 3: one tap adds a common food through quick add. */
export const FOOD_CHOICES = [
  'eggs',
  'milk',
  'chicken breast',
  'ground beef',
  'bread',
  'cheese',
  'onion',
  'potatoes',
  'tomatoes',
  'spinach',
  'bell pepper',
  'tortillas',
  'rice',
  'pasta',
  'canned beans',
  'carrots',
];

/** Chips to show: the suggestions plus anything already chosen that isn't one of them. */
export function choicesWith(base: string[], chosen: string[]): string[] {
  const seen = new Set(base.map((b) => b.toLowerCase()));
  return [...base, ...chosen.filter((c) => !seen.has(c.toLowerCase()))];
}

/** Adds or removes one value (case-insensitive), keeping the order of the rest. */
export function toggleIn(list: string[], value: string): string[] {
  const v = value.trim().toLowerCase();
  if (!v) return list;
  return list.some((x) => x.toLowerCase() === v) ? list.filter((x) => x.toLowerCase() !== v) : [...list, v];
}

/** Comma-separated typing ("kiwi, Mango") → new values not already in the list. */
export function addTyped(list: string[], text: string): string[] {
  const out = [...list];
  for (const raw of text.split(',')) {
    const v = raw.trim().toLowerCase();
    if (v && !out.some((x) => x.toLowerCase() === v)) out.push(v);
  }
  return out;
}

/** The step names, in the current language. */
export const setupSteps = (): string[] => [
  t('account.setup.steps.staples'),
  t('account.setup.steps.allergies'),
  t('account.setup.steps.food'),
  t('account.setup.steps.done'),
];

/**
 * How a suggested choice reads in the current language. The value saved stays the
 * English word (it's what recipes, allergen groups and the matcher use); only the chip's
 * text changes. Anything typed by hand is shown as typed.
 */
export function choiceLabel(value: string): string {
  const key = `account.choices.${value}` as TKey;
  const label = t(key);
  return label === key ? value : label;
}
