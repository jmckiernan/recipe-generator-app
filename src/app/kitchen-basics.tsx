// Kitchen basics: the everyday things every kitchen needs (domain/kitchenBasics), grouped,
// with one hand-picked product each. For someone setting up a first kitchen, or buying a
// gift. Each item: View on Amazon / or Walmart (US only, rel="sponsored", one disclosure
// line, hidden when Admin → Content turns gear links off) and "☆ Save for later" (List tab → Kitchen gear). Special tools you've ticked in
// My kitchen gear (once it's set) show "✓ In your gear". Opened from Taste → My kitchen gear.

import { Text, View } from 'react-native';
import { useAppData } from '../state';
import { gearLabel } from '../domain/equipment';
import { ALL_AT_ONCE, kitchenBasicsGroups, type BasicsGroupId } from '../domain/kitchenBasics';
import { affiliateNote, amazonDisclosure, gearLinks, storeRegionOk } from '../domain/affiliate';
import { deviceLocale } from '../domain/units';
import { useT } from '../i18n/LanguageProvider';
import type { TKey } from '../i18n';
import { SaveForLater, StoreLink } from '../components/GearLinks';
import { useGearWishlist } from '../components/useGearWishlist';
import { useShopLinks } from '../components/useShopLinks';
import { Masonry, Page, useGridColumns, useWide } from '../components/layout';
import { Card, H2, Muted, Row, useColors } from '../components/ui';

const NOTES: Partial<Record<BasicsGroupId, TKey>> = {
  cookware: 'tonight.basics.cookwareNote',
  knives: 'tonight.basics.knivesNote',
};

export default function KitchenBasics() {
  const { t } = useT();
  const C = useColors();
  const { profile } = useAppData();
  const wish = useGearWishlist();
  const cols = useGridColumns(1, 2);
  const wide = useWide();
  // Admin → Content can switch gear links off and set the affiliate ids.
  const shop = useShopLinks();
  const stores = shop.gear && storeRegionOk(deviceLocale());
  // Only gear you've actually set: before that, nothing shows as yours.
  const owned = new Set(profile.gear ?? []);
  const groups = kitchenBasicsGroups();

  return (
    <Page title={t('tonight.basics.title')} subtitle={t('tonight.basics.subtitle')}>
      {!wide && <Muted>{t('tonight.basics.subtitle')}</Muted>}
      <Masonry
        columns={cols}
        blocks={groups.map((g) => ({
          key: g.id,
          weight: g.tools.length + 2,
          node: (
            <Card>
              <H2>{t(`tonight.basics.groups.${g.id}` as TKey)}</H2>
              {NOTES[g.id] && <Muted>{t(NOTES[g.id]!)}</Muted>}
              {g.tools.map((tool) => {
                const name = gearLabel(tool.id);
                const links = gearLinks(tool, shop.ids);
                const have = !tool.basic && owned.has(tool.id);
                return (
                  <View
                    key={tool.id}
                    testID={`kitchen-basic-${tool.id}`}
                    style={{ gap: 6, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.border }}
                  >
                    <Row style={{ alignItems: 'center', gap: 8 }}>
                      <Text style={{ fontSize: 16, fontWeight: '600', color: C.text, flexShrink: 1 }}>{name}</Text>
                      {ALL_AT_ONCE.has(tool.id) && (
                        <Text style={{ fontSize: 12, fontWeight: '600', color: C.primary }}>{t('tonight.basics.allAtOnce')}</Text>
                      )}
                      {have && <Text style={{ fontSize: 12, color: C.muted }}>{t('tonight.basics.inYourGear')}</Text>}
                    </Row>
                    <Row style={{ alignItems: 'center', gap: 10 }}>
                      {stores && (
                        <>
                          <StoreLink
                            url={links.amazon}
                            placement="kitchen_basics"
                            item={tool.id}
                            label={t('tonight.gear.viewOnAmazon')}
                            primary
                            a11y={t('tonight.gear.viewOnAmazonA11y', { tool: name.toLowerCase() })}
                          />
                          <StoreLink
                            url={links.walmart}
                            placement="kitchen_basics"
                            item={tool.id}
                            label={t('tonight.gear.orWalmart')}
                            a11y={t('tonight.gear.viewOnWalmartA11y', { tool: name.toLowerCase() })}
                          />
                        </>
                      )}
                      {!have && <SaveForLater saved={wish.wished(tool.id)} name={name} onPress={() => wish.toggle(tool.id)} />}
                    </Row>
                  </View>
                );
              })}
            </Card>
          ),
        }))}
      />
      {stores && (
        <Muted>
          {amazonDisclosure()} {affiliateNote()}
        </Muted>
      )}
    </Page>
  );
}
