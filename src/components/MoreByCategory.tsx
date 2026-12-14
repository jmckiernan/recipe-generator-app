// A short list of foods that opens into all of them, sorted by My Food section.
// Closed: the first few, best first. Open: every one under its section
// ("🥦 Vegetables", "🧀 Dairy & eggs"), sections in the order of their best food.
// Used by Worth picking up (Tonight) and Suggestions (Shopping list).

import { Fragment, useState, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { bySection } from '../domain/taxonomy';
import { useColors } from './ui';
import { useT } from '../i18n/LanguageProvider';

export function MoreByCategory<T>({
  items,
  nameOf,
  initial,
  renderRow,
}: {
  items: T[];
  /** The food's name: it picks the section and keys the row. */
  nameOf: (item: T) => string;
  /** How many to show before "Show all by category". */
  initial: number;
  renderRow: (item: T) => ReactNode;
}) {
  const { t } = useT();
  const C = useColors();
  const [open, setOpen] = useState(false);
  const more = items.length > initial;
  const row = (item: T) => <Fragment key={nameOf(item)}>{renderRow(item)}</Fragment>;

  return (
    <>
      {open && more
        ? bySection(items, nameOf).map(({ section, items: list }) => (
            <View key={section.id} style={{ gap: 6 }}>
              <Text
                accessibilityRole="header"
                style={{ fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 6 }}
              >
                {section.icon} {section.label} ({list.length})
              </Text>
              {list.map(row)}
            </View>
          ))
        : items.slice(0, initial).map(row)}
      {more && (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          hitSlop={8}
          onPress={() => setOpen((v) => !v)}
          style={{ alignSelf: 'flex-start', marginTop: 2 }}
        >
          <Text style={{ fontSize: 14, fontWeight: '600', color: C.primary }}>
            {open ? t('common.showLess') : t('common.showAllByCategory', { count: items.length })}
          </Text>
        </Pressable>
      )}
    </>
  );
}
