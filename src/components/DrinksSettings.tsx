// Taste & settings → Drinks: off (the default) or zero-proof drinks, and on the web
// also "All drinks", which adds cocktails with alcohol after asking your age. Kept on
// this device only, in the profile. The phone app offers Off and On (zero-proof); a
// saved "all" counts as zero-proof there (effectiveDrinks in src/domain/drinks.ts).

import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { regionOf } from '../domain/drinks';
import { deviceLocale } from '../domain/units';
import type { DrinksSetting } from '../domain/types';
import { confirm } from './confirm';
import { Card, Chip, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function DrinksSettings() {
  const db = useSQLiteContext();
  const { drinksSetting, alcoholAllowed, refresh } = useAppData();
  const { t } = useT();

  async function choose(next: DrinksSetting) {
    if (next === drinksSetting) return;
    if (next === 'all') {
      // The US drinking age is 21; elsewhere, ask about the local one.
      const question = regionOf(deviceLocale()) === 'US' ? t('drinks.setting.ageUs') : t('drinks.setting.ageOther');
      if (!(await confirm(t('drinks.setting.ageTitle'), question, t('drinks.setting.ageYes'), false))) return;
    }
    const current = await getProfile(db);
    await saveProfile(db, { ...current, drinks: next === 'off' ? undefined : next });
    await refresh();
  }

  const choices: [DrinksSetting, string][] = alcoholAllowed
    ? [
        ['off', t('drinks.setting.off')],
        ['zero-proof', t('drinks.setting.zeroProof')],
        ['all', t('drinks.setting.all')],
      ]
    : [
        ['off', t('drinks.setting.off')],
        ['zero-proof', t('drinks.setting.on')],
      ];

  return (
    <Card>
      <H2>{t('drinks.setting.title')}</H2>
      <Muted>{alcoholAllowed ? t('drinks.setting.bodyWeb') : t('drinks.setting.body')}</Muted>
      <Row>
        {choices.map(([value, label]) => (
          <Chip key={value} label={label} active={drinksSetting === value} onPress={() => choose(value)} />
        ))}
      </Row>
      {alcoholAllowed && <Muted>{t('drinks.setting.phoneNote')}</Muted>}
    </Card>
  );
}
