// What the recipe page's Share button sends (src/app/recipe/[id].tsx).
//
// - Bank recipes have a public page, /r/<id> (netlify/functions/share.mts), that
//   opens without the app and advertises it. We share that link.
// - Everything else (your own recipes, AI ideas, built-ins) lives only on this
//   device, so there's no page to link to. We share the recipe itself as text,
//   with a link to FridgeChef. Nothing is uploaded and no database is involved.
//
// Pure functions, so they run in tests.

import type { Recipe } from './types';
import { t } from '../i18n';

/** The hosted web app, for links shared from phones. Set EXPO_PUBLIC_SITE_URL to change it. */
export const DEFAULT_SITE_URL = 'https://fridgechef-0791.netlify.app';

/** Same rule as the recipe_bank id check (supabase/migrations/0007_recipe_bank.sql). */
const BANK_ID = /^[a-z0-9][a-z0-9-]{1,79}$/;

/** "https://x.app/" → "https://x.app". Falls back to the default site for anything that isn't http(s). */
export function siteOrigin(raw?: string | null): string {
  const s = (raw ?? '').trim().replace(/\/+$/, '');
  return /^https?:\/\/[^/\s]+$/i.test(s) ? s : DEFAULT_SITE_URL;
}

export const publicRecipeUrl = (origin: string, id: string) => `${siteOrigin(origin)}/r/${encodeURIComponent(id)}`;
export const appRecipeUrl = (origin: string, id: string) => `${siteOrigin(origin)}/recipe/${encodeURIComponent(id)}`;

/** True when the recipe has a public page: it came from the shared recipe bank. */
export function hasPublicPage(r: Pick<Recipe, 'id' | 'source'>): boolean {
  return r.source === 'bank' && BANK_ID.test(r.id);
}

export interface ShareContent {
  kind: 'link' | 'text';
  title: string;
  /** Text for the share sheet. For a link, it ends with the link. */
  message: string;
  /** The link, when there is one. */
  url?: string;
}

/**
 * The recipe written out for a text message or email: title, time and servings,
 * ingredients with amounts, steps, where it came from, and a link to FridgeChef.
 * Personal notes and the AI's "why this suits you" stay private.
 */
export function recipeAsText(r: Recipe, opts: { origin: string; amountOf?: (ingredient: string) => string | undefined; inAppLink?: boolean }): string {
  const servings = r.servings ?? 2;
  const lines: string[] = [r.title, `${r.minutes} min · ${t('common.servings', { count: servings })}${r.cuisine ? ` · ${r.cuisine}` : ''}`];
  if (r.ingredients.length) {
    lines.push('', t('account.shareText.ingredients'));
    for (const i of r.ingredients) {
      const amt = i.amount ?? opts.amountOf?.(i.name);
      lines.push(`• ${amt ? `${amt} ` : ''}${i.name}${i.optional ? ` ${t('account.shareText.optional')}` : ''}`);
    }
  }
  if (r.steps.length) {
    lines.push('', r.kind === 'assembly' ? t('account.shareText.how') : t('account.shareText.steps'));
    r.steps.forEach((s, i) => lines.push(r.steps.length > 1 ? `${i + 1}. ${s}` : s));
  }
  const from = r.video?.url ?? r.sourceUrl;
  if (from) lines.push('', t('account.shareText.original', { url: from }));
  lines.push(
    '',
    opts.inAppLink
      ? t('account.shareText.openInApp', { url: appRecipeUrl(opts.origin, r.id) })
      : t('account.shareText.sharedFrom', { url: siteOrigin(opts.origin) }),
  );
  return lines.join('\n');
}

/** What to share for this recipe. */
export function shareContentFor(r: Recipe, opts: { origin: string; amountOf?: (ingredient: string) => string | undefined }): ShareContent {
  if (hasPublicPage(r)) {
    const url = publicRecipeUrl(opts.origin, r.id);
    return { kind: 'link', title: r.title, url, message: t('account.shareText.linkMessage', { title: r.title, url }) };

  }
  // Built-in recipes ship with every copy of the app, so a link into the app works for anyone.
  return { kind: 'text', title: r.title, message: recipeAsText(r, { ...opts, inAppLink: r.source === 'builtin' }) };
}
