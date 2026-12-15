// The portion-size chips: adult sizes on one row (smaller to very large), kids
// on the next (teen to small child), a line on what the adult sizes mean in
// calories, and a helper that suggests a size from height and weight
// (PortionSizeHelper). Used for your own portion (YourPortion, on Taste) and for
// people without an account (HouseholdPeople).

import { PORTIONS, type PortionSize } from '../domain/household';
import type { WeightGoal } from '../domain/portionEstimate';
import { Chip, Muted, Row } from './ui';
import { PortionSizeHelper } from './PortionSizeHelper';
import { useT } from '../i18n/LanguageProvider';

export function PortionPicker({
  value,
  onChange,
  goal,
}: {
  value: PortionSize;
  onChange: (p: PortionSize) => void;
  /** The helper's starting goal (lose, maintain, gain). */
  goal?: WeightGoal;
}) {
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
      <PortionSizeHelper value={value} onChange={onChange} goal={goal} />
    </>
  );
}
