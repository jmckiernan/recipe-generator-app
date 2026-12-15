// Open the share sheet for a recipe (content from domain/shareLink.ts).
// Phones: React Native's Share. Web: the Web Share API where the browser has it,
// otherwise copy to the clipboard.

import { Platform, Share } from 'react-native';
import type { Recipe } from '../domain/types';
import { shareContentFor, siteOrigin } from '../domain/shareLink';
import { t } from '../i18n';
import { track } from './analytics';

/** The site links point to: this site on the web (so previews link to themselves), the hosted app on phones. */
export function shareOrigin(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
    return siteOrigin(window.location.origin);
  }
  return siteOrigin(process.env.EXPO_PUBLIC_SITE_URL);
}

/** Shares the recipe. Returns a short note to show, if any ("Link copied"). */
export async function shareRecipe(recipe: Recipe, amountOf?: (ingredient: string) => string | undefined): Promise<string | undefined> {
  const c = shareContentFor(recipe, { origin: shareOrigin(), amountOf });
  if (Platform.OS !== 'web') {
    // iOS shows `url` as a link preview; Android only reads `message`, which already ends with the link.
    const r = await Share.share(Platform.OS === 'ios' && c.url ? { title: c.title, message: t('account.shareText.linkTitle', { title: c.title }), url: c.url } : { title: c.title, message: c.message });
    if (r.action !== Share.dismissedAction) track('recipe_shared', { recipe_id: recipe.id, how: 'share_sheet' });
    return undefined;
  }
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const data: ShareData = c.url ? { title: c.title, text: t('account.shareText.linkTitle', { title: c.title }), url: c.url } : { title: c.title, text: c.message };
  if (nav?.share && (!nav.canShare || nav.canShare(data))) {
    try {
      await nav.share(data);
      track('recipe_shared', { recipe_id: recipe.id, how: 'share_sheet' });
      return undefined;
    } catch (e) {
      // Closing the share sheet isn't an error.
      if (e instanceof Error && e.name === 'AbortError') return undefined;
    }
  }
  try {
    await nav?.clipboard?.writeText(c.url ?? c.message);
    if (!nav?.clipboard) throw new Error('no clipboard');
    track('recipe_shared', { recipe_id: recipe.id, how: 'copied' });
    return c.url ? t('account.shareText.linkCopied') : t('account.shareText.recipeCopied');
  } catch {
    return c.url ? t('account.shareText.copyThisLink', { url: c.url }) : t('account.shareText.cantShare');

  }
}
