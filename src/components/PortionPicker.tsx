// The portion-size chips: adult sizes on one row (smaller to very large), kids
// on the next (teen to small child), and a line on what the adult sizes mean in
// calories. Used for your own portion (YourPortion, on Taste) and for people
// without an account (HouseholdPeople).

import { PORTIONS, type PortionSize } from '../domain/household';
import { Chip, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function PortionPicker({ value, onChange }: { value: PortionSize; onChange: (p: PortionSize) => void }) {
  const { t } = useT();
  const row = (group: 'adult' | 'kid') => (
    <Row>
      {PORTIONS.filter((p) => p.group === group).map((p) => (
        <Chip key={p.value} label={p.label} active={value === p.value} onPress={() => onChange(p.value)} />
      ))}
    </Row>
  );
  return (
    <>
      {row('adult')}
      {row('kid')}
      <Muted>{t('account.profile.portionSizesHint')}</Muted>
    </>
  );
}
