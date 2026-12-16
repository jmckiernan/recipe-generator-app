// The feature guide on the Admin screen (src/app/admin/guide.tsx): every feature in the
// app, where to find it, how it works, and how to check it yourself.
// Keep it in step with the app: __tests__/featureGuide.test.ts fails when a
// screen isn't in the guide or a link points to a screen that doesn't exist.
//
// This file holds the order of the guide and each feature's link. The words, in
// English and Spanish, live in src/i18n/locales/guide.ts under groups.<id> and
// features.<id>; featureGuide() puts them together in the active language.

import type { Href } from 'expo-router';
import { DICTIONARIES, getLanguage, interpolate, type Lang } from '../i18n';
import type { en as GuideText } from '../i18n/locales/guide';

export interface Feature {
  id: string;
  name: string;
  /** Where to find it, in the words the app uses. */
  where: string;
  /** Opens the screen it's on. */
  href?: Href;
  /** How it works. */
  how: string[];
  /** Steps to check it works. */
  check: string[];
  /** Setup it depends on, when it doesn't work out of the box. */
  needs?: string;
}

export interface FeatureGroup {
  id: string;
  title: string;
  blurb: string;
  features: Feature[];
}

type GroupId = keyof typeof GuideText.groups;
type FeatureId = keyof typeof GuideText.features;
/** One feature's text in guide.ts. */
interface FeatureText {
  name: string;
  where: string;
  how: Record<string, string>;
  check: Record<string, string>;
  needs?: string;
}

/** The guide's groups and features, in order. Text comes from guide.ts. */
const GUIDE: { id: GroupId; features: { id: FeatureId; href?: Href }[] }[] = [
  {
    id: 'admin',
    features: [
      { id: 'ai-offer', href: '/admin/ai' },
      { id: 'paid-features', href: '/admin/features' },
      { id: 'admin-switches', href: '/admin/features' },
      { id: 'who-is-admin', href: '/profile' },
      { id: 'owner-stats', href: '/admin' },
      { id: 'admin-people', href: '/admin/users' },
      { id: 'admin-access', href: '/admin/users' },
      { id: 'admin-delete', href: '/admin/users' },
      { id: 'admin-revenue', href: '/admin/revenue' },
      { id: 'admin-billing', href: '/admin/billing' },
      { id: 'admin-limits', href: '/admin/plans' },
      { id: 'admin-invites', href: '/admin/invites' },
      { id: 'admin-ai-switch', href: '/admin/ai' },
      { id: 'admin-models', href: '/admin/ai' },
      { id: 'admin-content', href: '/admin/content' },
      { id: 'admin-bank', href: '/admin/bank' },
      { id: 'admin-activity', href: '/admin/activity' },
    ],
  },
  {
    id: 'food',
    features: [
      { id: 'quick-add', href: '/fridge' },
      { id: 'expiry', href: '/fridge' },
      { id: 'item-actions', href: '/fridge' },
      { id: 'views', href: '/fridge' },
      { id: 'cook-with', href: '/cook-with' },
      { id: 'import-list', href: '/import-list' },
      { id: 'scan-barcode', href: '/scan' },
      { id: 'scan-receipt', href: '/scan' },
      { id: 'online-order', href: '/scan' },
      { id: 'photo-of-food', href: '/scan' },
      { id: 'voice-add', href: '/fridge' },
      { id: 'leftovers', href: '/' },
      { id: 'leftover-remix', href: '/' },
      { id: 'share-kitchen', href: '/fridge' },
    ],
  },
  {
    id: 'tonight',
    features: [
      { id: 'suggestions', href: '/' },
      { id: 'filters', href: '/' },
      { id: 'ai-ideas', href: '/' },
      { id: 'use-soon', href: '/' },
      { id: 'seasonal-picks', href: '/' },
      { id: 'worth-picking-up', href: '/' },
      { id: 'you-might-like', href: '/' },
      { id: 'cooking-for', href: '/' },
      { id: 'people-profiles', href: '/household' },
      { id: 'tonight-extras', href: '/' },
      { id: 'money-saved', href: '/' },
      { id: 'budget-mode', href: '/profile' },
    ],
  },
  {
    id: 'recipes',
    features: [
      { id: 'recipe-page' },
      { id: 'i-made-this' },
      { id: 'cook-mode' },
      { id: 'units-scaling', href: '/profile' },
      { id: 'dark-mode', href: '/profile' },
      { id: 'high-protein', href: '/profile' },
      { id: 'baby-friendly', href: '/collections' },
      { id: 'ingredient-swaps' },
      { id: 'my-recipes', href: '/recipes' },
      { id: 'collections', href: '/collections' },
      { id: 'recipe-search', href: '/collections' },
      { id: 'simple-meals', href: '/simple-meals' },
      { id: 'add-recipe', href: '/new-recipe' },
      { id: 'recipe-bank' },
      { id: 'share-recipe' },
      { id: 'copycats', href: '/profile' },
      { id: 'drinks', href: '/drinks' },
    ],
  },
  {
    id: 'planning',
    features: [
      { id: 'week-plan', href: '/plan' },
      { id: 'meal-prep', href: '/meal-prep' },
      { id: 'trip', href: '/trip' },
    ],
  },
  {
    id: 'shopping',
    features: [
      { id: 'shopping-list', href: '/list' },
      { id: 'restock', href: '/list' },
      { id: 'send-to-delivery' },
      { id: 'kitchen-gear', href: '/profile' },
      { id: 'gear-wishlist', href: '/list' },
      { id: 'kitchen-basics', href: '/kitchen-basics' },
      { id: 'store-meals', href: '/store-meals' },
    ],
  },
  {
    id: 'finding',
    features: [
      { id: 'import-link', href: '/import' },
      { id: 'search-sites', href: '/import' },
      { id: 'videos', href: '/videos' },
      { id: 'instagram', href: '/videos' },
      { id: 'limits', href: '/videos' },
    ],
  },
  {
    id: 'taste',
    features: [
      { id: 'taste-lists', href: '/profile' },
      { id: 'favorites', href: '/profile' },
      { id: 'goal', href: '/profile' },
      { id: 'reminders', href: '/profile' },
      { id: 'plan-reminder', href: '/profile' },
      { id: 'whos-cooking', href: '/plan' },
    ],
  },
  {
    id: 'household',
    features: [
      { id: 'sign-in', href: '/household' },
      { id: 'households', href: '/household' },
      { id: 'sharing', href: '/household' },
      { id: 'offline', href: '/household' },
      { id: 'paid-plan', href: '/my-plan' },
      { id: 'invite-friend', href: '/my-plan' },
    ],
  },
  {
    id: 'report',
    features: [
      { id: 'food-report', href: '/report' },
      { id: 'spending', href: '/spending' },
    ],
  },
  {
    id: 'app',
    features: [
      { id: 'first-run', href: '/setup' },
      { id: 'web' },
      { id: 'spanish', href: '/profile' },
    ],
  },
];

/** The whole guide in the active language (or `lang`). */
export function featureGuide(lang: Lang = getLanguage()): FeatureGroup[] {
  const text = DICTIONARIES[lang].guide;
  return GUIDE.map((g) => ({
    id: g.id,
    title: text.groups[g.id].title,
    blurb: text.groups[g.id].blurb,
    features: g.features.map(({ id, href }) => {
      const f: FeatureText = text.features[id];
      const feature: Feature = { id, name: f.name, where: f.where, how: Object.values(f.how), check: Object.values(f.check) };
      if (href) feature.href = href;
      if (f.needs) feature.needs = interpolate(f.needs, text.shared);
      return feature;
    }),
  }));
}

/** The guide in English, for tests and tools. The app uses featureGuide(). */
export const FEATURE_GUIDE: FeatureGroup[] = featureGuide('en');

/** Lowercase, without accents, so "cancion" finds "canción". */
const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/** Features whose name, where, how, or needs mention every word in `query`. */
export function searchFeatures(groups: FeatureGroup[], query: string): FeatureGroup[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  return groups
    .map((g) => ({
      ...g,
      features: g.features.filter((f) => {
        const text = fold([g.title, f.name, f.where, f.needs ?? '', ...f.how, ...f.check].join(' '));
        return words.every((w) => text.includes(w));
      }),
    }))
    .filter((g) => g.features.length > 0);
}
