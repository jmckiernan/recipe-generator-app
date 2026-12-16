// A date (YYYY-MM-DD) to pick: on phones, − and + move it a day at a time.
// The web uses DateField.web.tsx, the browser's own calendar picker.

import { Text } from 'react-native';
import { addDays } from '../domain/shelfLife';
import { Chip, Row, useColors } from './ui';
import { tripDay } from './useTrip';

export interface DateFieldProps {
  value: string;
  onChange: (iso: string) => void;
  /** Earliest and latest dates allowed (YYYY-MM-DD). */
  min?: string;
  max?: string;
  /** For screen readers. */
  label: string;
}

export function DateField({ value, onChange, min, max, label }: DateFieldProps) {
  const C = useColors();
  return (
    <Row style={{ alignItems: 'center' }}>
      <Chip label="‹" onPress={() => (!min || addDays(value, -1) >= min) && onChange(addDays(value, -1))} />
      <Text accessibilityLabel={label} style={{ fontSize: 16, fontWeight: '600', color: C.text, minWidth: 90, textAlign: 'center' }}>
        {tripDay(value)}
      </Text>
      <Chip label="›" onPress={() => (!max || addDays(value, 1) <= max) && onChange(addDays(value, 1))} />
    </Row>
  );
}
