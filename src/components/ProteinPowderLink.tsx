// "Protein powder options on Amazon" under protein powder in a recipe's ingredients: a
// search for that powder, with the Amazon disclosure right below it. Never a powder you're
// allergic to: plant protein powder instead, or no link (domain/affiliate). US stores
// only, like the gear links.

import { Text, View } from 'react-native';
import { amazonDisclosure, proteinPowderLink, storeRegionOk } from '../domain/affiliate';
import { deviceLocale } from '../domain/units';
import { useShopLinks } from './useShopLinks';
import { useT } from '../i18n/LanguageProvider';
import { useColors } from './ui';
import { StoreLink } from './GearLinks';

export function ProteinPowderLink({ name, allergies, recipeId }: { name: string; allergies: string[]; recipeId?: string }) {
  const { t } = useT();
  const C = useColors();
  const shop = useShopLinks();
  if (!shop.proteinPowder || !storeRegionOk(deviceLocale())) return null;
  const link = proteinPowderLink(name, allergies, shop.ids.amazonTag);
  if (!link) return null;
  const label = link.plant ? t('tonight.gear.plantProteinPowderOptions') : t('tonight.gear.proteinPowderOptions');
  return (
    <View style={{ paddingLeft: 18, gap: 2, alignItems: 'flex-start' }}>
      <StoreLink url={link.url} label={label} a11y={label} placement="protein_powder" recipeId={recipeId} />
      <Text style={{ fontSize: 12, color: C.muted }}>{amazonDisclosure()}</Text>
    </View>
  );
}
