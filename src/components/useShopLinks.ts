// The shop links as the admin set them (Admin → Content): which kinds show, and the
// affiliate ids, with the build's ids (lib/affiliateConfig.ts) where Admin left them blank.

import { useAppData } from '../state';
import { affiliateIds } from '../domain/content';
import type { AffiliateIds } from '../domain/affiliate';
import { AFFILIATE_IDS } from '../lib/affiliateConfig';

export function useShopLinks(): { ids: AffiliateIds; gear: boolean; proteinPowder: boolean; walmartGrocery: boolean } {
  const s = useAppData().appSettings.shopLinks;
  return { ids: affiliateIds(s, AFFILIATE_IDS), gear: s.gear, proteinPowder: s.proteinPowder, walmartGrocery: s.walmartGrocery };
}
