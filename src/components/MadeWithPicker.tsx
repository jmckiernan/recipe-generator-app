// "Made with": filter recipes by the appliance they use (air fryer, Ninja Creami…).
// Compact: one "Made with…" chip opens a sheet of every appliance that has recipes,
// with its count ("Ninja Creami · 15"), most first. What you pick shows as removable
// chips. Picking several means any of them. `inline` also shows the top few as chips
// right in the row (Collections). Used on Collections, Tonight and Week plan.

import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { gearLabel } from '../domain/equipment';
import type { GearCount } from '../domain/search';
import { useT } from '../i18n/LanguageProvider';
import { Button, Chip, Muted, Row, useColors } from './ui';

export function MadeWithPicker({
  value,
  onChange,
  counts,
  inline = 0,
  label,
  emptyNote,
  note,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  /** Appliances with recipes in the list being filtered, most first. */
  counts: GearCount[];
  /** How many of the top appliances to show as chips in the row. 0 = only the "Made with…" chip. */
  inline?: number;
  label?: string;
  /** Shown in the sheet when no appliance has recipes here. */
  emptyNote?: string;
  /** A line under the chips (e.g. how this works with "Only recipes I have the gear for"). */
  note?: string;
}) {
  const { t } = useT();
  const C = useColors();
  const [open, setOpen] = useState(false);
  const toggle = (id: string) => onChange(value.includes(id) ? value.filter((v) => v !== id) : [...value, id]);
  const countOf = (id: string) => counts.find((c) => c.id === id)?.count;
  const withCount = (id: string) => {
    const n = countOf(id);
    return n === undefined ? gearLabel(id) : `${gearLabel(id)} · ${n}`;
  };
  const quick = counts.filter((c) => !value.includes(c.id)).slice(0, inline);
  const more = counts.length > quick.length + value.length || inline === 0;

  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
        {label ?? t('tonight.madeWith.label')}
      </Text>
      <Row style={{ gap: 6 }}>
        {value.map((id) => (
          <Chip key={id} label={`${gearLabel(id)}  ✕`} active onPress={() => toggle(id)} />
        ))}
        {quick.map((c) => (
          <Chip key={c.id} label={withCount(c.id)} onPress={() => toggle(c.id)} />
        ))}
        {more && (
          <Chip
            label={inline > 0 ? t('tonight.madeWith.more') : value.length ? t('tonight.madeWith.addMore') : t('tonight.madeWith.open')}
            onPress={() => setOpen(true)}
          />
        )}
      </Row>
      {!!note && <Muted>{note}</Muted>}
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          style={{ flex: 1, backgroundColor: C.overlay, justifyContent: 'flex-end', alignItems: 'center' }}
          onPress={() => setOpen(false)}
          accessibilityLabel={t('common.close')}
        >
          <Pressable
            // Taps inside the sheet stay in the sheet.
            onPress={() => undefined}
            accessibilityRole="none"
            style={{
              width: '100%',
              maxWidth: 560,
              maxHeight: '80%',
              backgroundColor: C.card,
              borderTopLeftRadius: 18,
              borderTopRightRadius: 18,
              padding: 16,
              gap: 10,
            }}
          >
            <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
              <Text style={{ fontSize: 17, fontWeight: '700', color: C.text, flexShrink: 1 }}>{t('tonight.madeWith.sheetTitle')}</Text>
              <Pressable onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10}>
                <Text style={{ fontSize: 22, color: C.muted }}>×</Text>
              </Pressable>
            </Row>
            <Muted>{t('tonight.madeWith.sheetIntro')}</Muted>
            <ScrollView contentContainerStyle={{ gap: 6 }} style={{ flexGrow: 0 }}>
              {counts.length === 0 && value.length === 0 ? (
                <Muted>{emptyNote ?? t('tonight.madeWith.none')}</Muted>
              ) : (
                <Row style={{ gap: 6 }}>
                  {[...value.filter((id) => countOf(id) === undefined), ...counts.map((c) => c.id)].map((id) => (
                    <Chip
                      key={id}
                      label={value.includes(id) ? `✓ ${withCount(id)}` : withCount(id)}
                      active={value.includes(id)}
                      onPress={() => toggle(id)}
                    />
                  ))}
                </Row>
              )}
            </ScrollView>
            <Row>
              <View style={{ flex: 1 }}>
                <Button label={t('tonight.madeWith.done')} onPress={() => setOpen(false)} />
              </View>
              {value.length > 0 && (
                <View style={{ flex: 1 }}>
                  <Button label={t('tonight.madeWith.clear')} kind="secondary" onPress={() => onChange([])} />
                </View>
              )}
            </Row>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
