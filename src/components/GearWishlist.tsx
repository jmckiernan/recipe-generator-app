// "Kitchen gear" on the List tab: tools saved for later from a recipe ("☆ Save for
// later") or from My kitchen gear ("Want this"). Its own section, never in the grocery
// store groups or the grocery copy/share text. Each tool shows the recipes that wanted
// it, View on Amazon / or Walmart (US only, rel="sponsored", one disclosure line),
// "Got it ✓" (moves it to your gear) and remove. Kept on this device only.
// Nothing shows when the wishlist is empty: no badges, no nudges.

import { Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { equipmentById, gearLabel } from '../domain/equipment';
import { affiliateNote, amazonDisclosure, gearLinks, storeRegionOk } from '../domain/affiliate';
import { deviceLocale } from '../domain/units';
import { useShopLinks } from './useShopLinks';
import { useT } from '../i18n/LanguageProvider';
import { StoreLink } from './GearLinks';
import { useGearWishlist } from './useGearWishlist';
import { Card, Chip, H2, Muted, Row, useColors } from './ui';

export function GearWishlist() {
  const { t } = useT();
  const C = useColors();
  const { findRecipe } = useAppData();
  const { wishlist, gotIt, remove } = useGearWishlist();
  const shop = useShopLinks();
  if (!wishlist.length) return null;
  // Admin → Content can turn the store links off; the list itself stays.
  const stores = shop.gear && storeRegionOk(deviceLocale());

  return (
    <Card>
      <H2>{t('food.gearWishlist.title')}</H2>
      <Muted>{t('food.gearWishlist.intro')}</Muted>
      {wishlist.map((w) => {
        const tool = equipmentById(w.id);
        if (!tool) return null;
        const name = gearLabel(w.id);
        const recipes = w.recipeIds.map((id) => findRecipe(id)).filter((r): r is NonNullable<typeof r> => !!r);
        const links = gearLinks(tool, shop.ids);
        return (
          <View key={w.id} style={{ gap: 6, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.border }} testID={`gear-wish-${w.id}`}>
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, flexShrink: 1 }}>{name}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('food.gearWishlist.removeA11y', { tool: name })}
                hitSlop={8}
                onPress={() => remove(w.id)}
              >
                <Text style={{ color: C.muted, fontSize: 16 }}>✕</Text>
              </Pressable>
            </Row>
            {recipes.length > 0 && (
              <Text style={{ fontSize: 13, color: C.muted }}>
                {t('food.gearWishlist.wantedFor')}{' '}
                {recipes.map((r, i) => (
                  <Text key={r.id}>
                    <Text
                      accessibilityRole="link"
                      style={{ color: C.primary }}
                      onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.id } })}
                    >
                      {r.title}
                    </Text>
                    {i < recipes.length - 1 ? ', ' : ''}
                  </Text>
                ))}
              </Text>
            )}
            <Row style={{ gap: 10 }}>
              {stores && (
                <>
                  <StoreLink
                    url={links.amazon}
                    label={t('tonight.gear.viewOnAmazon')}
                    primary
                    a11y={t('tonight.gear.viewOnAmazonA11y', { tool: name.toLowerCase() })}
                    placement="gear_wishlist"
                    item={tool.id}
                  />
                  <StoreLink
                    url={links.walmart}
                    label={t('tonight.gear.orWalmart')}
                    a11y={t('tonight.gear.viewOnWalmartA11y', { tool: name.toLowerCase() })}
                    placement="gear_wishlist"
                    item={tool.id}
                  />
                </>
              )}
              <Chip label={t('food.gearWishlist.gotIt')} onPress={() => gotIt(w.id)} />
            </Row>
          </View>
        );
      })}
      {stores && (
        <Muted>
          {amazonDisclosure()} {affiliateNote()}
        </Muted>
      )}
    </Card>
  );
}
