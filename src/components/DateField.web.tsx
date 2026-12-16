// A calendar date picker (YYYY-MM-DD) on the web: the browser's own date input.
// Phones use DateField.tsx (one day back or forward at a time).

import { createElement } from 'react';
import { useTheme } from './useTheme';
import type { DateFieldProps } from './DateField';

export function DateField({ value, onChange, min, max, label }: DateFieldProps) {
  const { colors: C, scheme } = useTheme();
  return createElement('input', {
    type: 'date',
    value,
    min,
    max,
    'aria-label': label,
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value;
      if (/^\d{4}-\d{2}-\d{2}$/.test(v) && (!min || v >= min) && (!max || v <= max)) onChange(v);
    },
    style: {
      backgroundColor: C.inputBg,
      color: C.text,
      colorScheme: scheme,
      border: `1px solid ${C.border}`,
      borderRadius: 12,
      padding: '8px 12px',
      fontSize: 16,
      fontFamily: 'inherit',
      alignSelf: 'flex-start',
    },
  });
}
