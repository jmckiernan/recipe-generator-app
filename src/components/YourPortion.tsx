// Your own portion size and "prefers mild", on the Taste tab next to your allergies
// and dislikes. Your portion adds to the servings a meal needs; "prefers mild" ranks
// spicy recipes lower (domain/household planTable). In a household, members see
// both next to your name. People without an account have theirs on Household.

import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { getProfile, saveProfile } from '../db/repo';
import { PORTIONS, type PortionSize } from '../domain/household';
import { Card, Chip, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function YourPortion() {
  const db = useSQLiteContext();
  const { profile, refresh } = useAppData();
  const { t } = useT();

  // Merge into the latest saved profile, so quick taps in a row don't overwrite each other.
  const setMine = async (patch: { portion?: PortionSize; mild?: boolean }) => {
    const p = await getProfile(db);
    await saveProfile(db, { ...p, ...patch });
    await refresh();
  };

  return (
    <Card>
      <H2>{t('account.profile.portionTitle')}</H2>
      <Muted>{t('account.profile.portionHint')}</Muted>
      <Row>
        {PORTIONS.map((p) => (
          <Chip key={p.value} label={p.label} active={(profile.portion ?? 'adult') === p.value} onPress={() => setMine({ portion: p.value })} />
        ))}
        <Chip label={t('account.people.prefersMild')} active={!!profile.mild} onPress={() => setMine({ mild: !profile.mild })} />
      </Row>
    </Card>
  );
}
