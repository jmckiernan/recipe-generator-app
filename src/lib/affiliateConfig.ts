// Affiliate tracking ids, read once from the build's env. All optional and public
// (they end up in links anyone can see); never put real ids in code. Unset = plain,
// untagged links. One source of truth for the grocery links (components/SendToDelivery)
// and the "get the gear" links (components/GearLinks).
//
// Expo inlines EXPO_PUBLIC_* only when written out in full like this.

import type { AffiliateIds } from '../domain/affiliate';

export const AFFILIATE_IDS: AffiliateIds = {
  amazonTag: process.env.EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG,
  walmart: {
    publisherId: process.env.EXPO_PUBLIC_WALMART_AFFILIATE_ID,
    adId: process.env.EXPO_PUBLIC_WALMART_AFFILIATE_AD_ID,
    campaignId: process.env.EXPO_PUBLIC_WALMART_AFFILIATE_CAMPAIGN_ID,
  },
};
