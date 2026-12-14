// "Need a slow cooker?" at the bottom of a recipe: one quiet section, only when the
// recipe needs gear you haven't marked as owned (Taste & settings → My kitchen gear).
// One primary "View on Amazon" link and a secondary "or Walmart" per tool, with the
// disclosure always next to them. No pop-ups; shown to every plan. US stores only.
// Before you've set your gear, the common tools (sheet pan, baking dishes) count as owned.

import { Linking, Platform, Pressable, Text, View } from 'react-native';
import type { Recipe } from '../domain/types';
import { COMMON_GEAR, equipmentById, missingGear, needLabel } from '../domain/equipment';
import { AFFILIATE_NOTE, AMAZON_DISCLOSURE, gearLinks, storeRegionOk } from '../domain/affiliate';
import { deviceLocale } from '../domain/units';
import { AFFILIATE_IDS } from '../lib/affiliateConfig';
import { useColors, Card, Muted } from './ui';

const MAX_TOOLS = 3;

/** An outside store link: a real <a rel="sponsored noopener"> on the web, the system browser on phones. */
function StoreLink({ url, label, primary, a11y }: { url: string; label: string; primary?: boolean; a11y: string }) {
  const C = useColors();
  const box = primary ? { backgroundColor: C.primary, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 } : undefined;
  const text = primary
    ? { color: C.onPrimary, fontWeight: '600' as const, fontSize: 14 }
    : { color: C.primary, fontWeight: '600' as const, fontSize: 14, textDecorationLine: 'underline' as const };
  if (Platform.OS === 'web') {
    return (
      <a href={url} target="_blank" rel="sponsored noopener" aria-label={a11y} style={{ textDecoration: 'none', display: 'inline-flex' }}>
        <View style={box}>
          <Text style={text}>{label}</Text>
        </View>
      </a>
    );
  }
  return (
    <Pressable
      onPress={() => Linking.openURL(url).catch(() => undefined)}
      accessibilityRole="link"
      accessibilityLabel={a11y}
      hitSlop={6}
      style={box}
    >
      <Text style={text}>{label}</Text>
    </Pressable>
  );
}

export function GearLinks({ recipe, owned }: { recipe: Pick<Recipe, 'title' | 'steps'> & { notes?: string }; owned: string[] | undefined }) {
  const C = useColors();
  if (!storeRegionOk(deviceLocale())) return null;
  const missing = missingGear(recipe, owned ?? COMMON_GEAR).slice(0, MAX_TOOLS);
  if (!missing.length) return null;
  const one = missing.length === 1;
  return (
    <Card style={{ backgroundColor: 'transparent' }}>
      <Text style={{ fontSize: 16, fontWeight: '700', color: C.text }}>
        {one ? `Need ${article(needLabel(missing[0]))}?` : 'Need the gear for this?'}
      </Text>
      {missing.map((need) => {
        // "Hand mixer or stand mixer": link the first choice.
        const tool = equipmentById(need.ids[0]);
        if (!tool) return null;
        const links = gearLinks(tool, AFFILIATE_IDS);
        return (
          <View key={need.ids.join('+')} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
            {!one && <Text style={{ color: C.text, fontSize: 15, minWidth: 140 }}>{tool.label}</Text>}
            <StoreLink url={links.amazon} label="View on Amazon" primary a11y={`View ${tool.label.toLowerCase()} on Amazon`} />
            <StoreLink url={links.walmart} label="or Walmart" a11y={`View ${tool.label.toLowerCase()} on Walmart`} />
          </View>
        );
      })}
      <Muted>
        {AMAZON_DISCLOSURE} {AFFILIATE_NOTE}
      </Muted>
    </Card>
  );
}

/** "a slow cooker", "an air fryer", "skewers". */
function article(label: string): string {
  if (/s$/.test(label) && !/press$|ss$/.test(label)) return label;
  return `${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label}`;
}
