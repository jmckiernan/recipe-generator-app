// "Need a slow cooker?" at the bottom of a recipe: one quiet section, only when the
// recipe needs gear you haven't marked as owned (Taste & settings → My kitchen gear).
// One primary "View on Amazon" link and a secondary "or Walmart" per tool, with the
// disclosure always next to them. No pop-ups; shown to every plan. US stores only.
// Before you've set your gear, the common tools (sheet pan, baking dishes) count as owned.
// "☆ Save for later" puts a tool on the gear wishlist (List tab → Kitchen gear).

import { Linking, Platform, Pressable, Text, View } from 'react-native';
import type { Recipe } from '../domain/types';
import { COMMON_GEAR, equipmentById, gearLabel, missingGear, needLabel } from '../domain/equipment';
import { affiliateNote, amazonDisclosure, gearLinks, storeRegionOk } from '../domain/affiliate';
import { deviceLocale } from '../domain/units';
import { useShopLinks } from './useShopLinks';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Card, Muted } from './ui';
import { useGearWishlist } from './useGearWishlist';
import { type LinkPlacement, storeClick } from '../domain/analytics';
import { track } from '../lib/analytics';

const MAX_TOOLS = 3;

/**
 * An outside store link: a real <a rel="sponsored noopener"> on the web, the system browser on phones.
 * Each tap is counted (store_link_clicked) with where it was shown, to see which stores and
 * placements people use.
 */
export function StoreLink({
  url,
  label,
  primary,
  a11y,
  placement,
  item,
  recipeId,
}: {
  url: string;
  label: string;
  primary?: boolean;
  a11y: string;
  placement: LinkPlacement;
  /** The gear item (domain/equipment id), when the link is for one. */
  item?: string;
  recipeId?: string;
}) {
  const C = useColors();
  const box = primary ? { backgroundColor: C.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 } : undefined;
  const text = primary
    ? { color: C.onPrimary, fontWeight: '600' as const, fontSize: 14 }
    : { color: C.primary, fontWeight: '600' as const, fontSize: 14, textDecorationLine: 'underline' as const };
  const count = () => track('store_link_clicked', storeClick(url, placement, { item, recipeId }));
  if (Platform.OS === 'web') {
    return (
      <a
        href={url}
        target="_blank"
        rel="sponsored noopener"
        aria-label={a11y}
        style={{ textDecoration: 'none', display: 'inline-flex' }}
        onClick={count}
        // A middle click opens it in a new tab too.
        onAuxClick={(e) => e.button === 1 && count()}
      >
        <View style={box}>
          <Text style={text}>{label}</Text>
        </View>
      </a>
    );
  }
  return (
    <Pressable
      onPress={() => {
        count();
        Linking.openURL(url).catch(() => undefined);
      }}
      accessibilityRole="link"
      accessibilityLabel={a11y}
      hitSlop={6}
      style={box}
    >
      <Text style={text}>{label}</Text>
    </Pressable>
  );
}

export function GearLinks({
  recipe,
  owned,
  recipeId,
}: {
  recipe: Pick<Recipe, 'title' | 'steps'> & { notes?: string };
  owned: string[] | undefined;
  /** The recipe a saved tool is remembered for. */
  recipeId?: string;
}) {
  const { t, lang } = useT();
  const C = useColors();
  const wish = useGearWishlist();
  const shop = useShopLinks();
  if (!shop.gear || !storeRegionOk(deviceLocale())) return null;
  const missing = missingGear(recipe, owned ?? COMMON_GEAR).slice(0, MAX_TOOLS);
  if (!missing.length) return null;
  const one = missing.length === 1;
  return (
    <Card style={{ backgroundColor: 'transparent' }}>
      <Text style={{ fontSize: 16, fontWeight: '700', color: C.text }}>
        {one
          ? t('tonight.gear.needOne', { tool: lang === 'en' ? article(needLabel(missing[0])) : needLabel(missing[0]) })
          : t('tonight.gear.needMany')}
      </Text>
      {missing.map((need) => {
        // "Hand mixer or stand mixer": link the first choice.
        const tool = equipmentById(need.ids[0]);
        if (!tool) return null;
        const links = gearLinks(tool, shop.ids);
        const name = gearLabel(tool.id);
        return (
          <View key={need.ids.join('+')} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            {!one && <Text style={{ color: C.text, fontSize: 15, minWidth: 140 }}>{name}</Text>}
            <StoreLink
              url={links.amazon}
              label={t('tonight.gear.viewOnAmazon')}
              primary
              a11y={t('tonight.gear.viewOnAmazonA11y', { tool: name.toLowerCase() })}
              placement="recipe_gear"
              item={tool.id}
              recipeId={recipeId}
            />
            <StoreLink
              url={links.walmart}
              label={t('tonight.gear.orWalmart')}
              a11y={t('tonight.gear.viewOnWalmartA11y', { tool: name.toLowerCase() })}
              placement="recipe_gear"
              item={tool.id}
              recipeId={recipeId}
            />
            <SaveForLater saved={wish.wished(tool.id)} name={name} onPress={() => wish.toggle(tool.id, recipeId)} />
          </View>
        );
      })}
      <Muted>
        {amazonDisclosure()} {affiliateNote()}
      </Muted>
    </Card>
  );
}

/** "☆ Save for later" / "★ Saved": the tool goes on the gear wishlist (List tab). */
export function SaveForLater({ saved, name, onPress }: { saved: boolean; name: string; onPress: () => void }) {
  const { t } = useT();
  const C = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: saved }}
      accessibilityLabel={saved ? t('tonight.gear.savedA11y', { tool: name.toLowerCase() }) : t('tonight.gear.saveForLaterA11y', { tool: name.toLowerCase() })}
      hitSlop={6}
    >
      <Text style={{ color: saved ? C.primary : C.muted, fontWeight: '600', fontSize: 14 }}>
        {saved ? `★ ${t('tonight.gear.saved')}` : `☆ ${t('tonight.gear.saveForLater')}`}
      </Text>
    </Pressable>
  );
}

/** "a slow cooker", "an air fryer", "skewers". */
function article(label: string): string {
  if (/s$/.test(label) && !/press$|ss$/.test(label)) return label;
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`;
}
