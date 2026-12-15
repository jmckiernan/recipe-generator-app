// What the recipe page's Share menu sends (content from domain/shareLink.ts), and the
// site links point to. The menu itself is components/ShareMenu.

import { Platform } from 'react-native';
import type { Recipe } from '../domain/types';
import { shareContentFor, siteOrigin } from '../domain/shareLink';
import type { ShareSubject } from '../domain/shareTargets';
import { t } from '../i18n';

/** The site links point to: this site on the web (so previews link to themselves), the hosted app on phones. */
export function shareOrigin(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined' && /^https?:$/.test(window.location.protocol)) {
    return siteOrigin(window.location.origin);
  }
  return siteOrigin(process.env.EXPO_PUBLIC_SITE_URL);
}

/**
 * The recipe for the share menu: its public page link for bank recipes, otherwise
 * the recipe written out as text (it's only on this device, so there's no page).
 */
export function recipeShareSubject(recipe: Recipe, amountOf?: (ingredient: string) => string | undefined): ShareSubject {
  const c = shareContentFor(recipe, { origin: shareOrigin(), amountOf });
  return c.url
    ? { title: c.title, text: c.message, url: c.url, lead: t('account.shareText.linkTitle', { title: c.title }) }
    : { title: c.title, text: c.message };
}
