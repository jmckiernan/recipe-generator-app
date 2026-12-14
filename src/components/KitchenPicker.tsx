// Every food in your kitchen, by place, to add to a search. Tap a food to add it,
// tap again to take it out. A filter box narrows a long list.

import { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import type { InventoryItem } from '../domain/types';
import { placeLabel } from '../domain/inventory';
import { hasTerm, kitchenFoods } from '../domain/searchTerms';
import { useT } from '../i18n/LanguageProvider';
import { Button, Chip, Input, Muted, Row, useColors } from './ui';

export function KitchenPicker({
  visible,
  items,
  query,
  onToggle,
  onClear,
  onClose,
}: {
  visible: boolean;
  items: InventoryItem[];
  /** The search text; foods in it show as picked. */
  query: string;
  onToggle: (name: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const C = useColors();
  const [filter, setFilter] = useState('');
  const groups = useMemo(() => kitchenFoods(items), [items]);
  const f = filter.trim().toLowerCase();
  const shown = groups
    .map((g) => ({ ...g, names: f ? g.names.filter((n) => n.toLowerCase().includes(f)) : g.names }))
    .filter((g) => g.names.length > 0);
  const picked = groups.flatMap((g) => g.names).filter((n) => hasTerm(query, n)).length;

  const close = () => {
    setFilter('');
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: C.overlay, alignItems: 'center', justifyContent: 'center', padding: 16 }}>
        <View style={{ width: '100%', maxWidth: 640, maxHeight: '92%', backgroundColor: C.card, borderRadius: 18, overflow: 'hidden' }}>
          <Row style={{ justifyContent: 'space-between', padding: 16, paddingBottom: 8, flexWrap: 'nowrap' }}>
            <Text style={{ fontSize: 18, fontWeight: '700', color: C.text, flexShrink: 1 }}>{t('library.videos.pickTitle')}</Text>
            <Pressable onPress={close} accessibilityRole="button" accessibilityLabel={t('common.close')} hitSlop={10}>
              <Text style={{ fontSize: 22, color: C.muted }}>×</Text>
            </Pressable>
          </Row>
          <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 6 }}>
            <Input value={filter} onChangeText={setFilter} placeholder={t('library.videos.pickFilter')} autoCorrect={false} />
            {query.trim() ? <Muted>{t('library.videos.pickSearching', { query: query.trim() })}</Muted> : null}
          </View>
          <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 14 }} keyboardShouldPersistTaps="handled">
            {shown.length === 0 && <Muted>{t('library.videos.pickNone')}</Muted>}
            {shown.map((g) => (
              <View key={g.place} style={{ gap: 8 }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>
                  {placeLabel(g.place)}
                </Text>
                <Row>
                  {g.names.map((n) => (
                    <Chip key={n} label={n} active={hasTerm(query, n)} onPress={() => onToggle(n)} />
                  ))}
                </Row>
              </View>
            ))}
          </ScrollView>
          <Row style={{ justifyContent: 'space-between', padding: 16, paddingTop: 8, flexWrap: 'nowrap' }}>
            <Button label={t('library.videos.pickClear')} kind="secondary" onPress={onClear} disabled={!picked} />
            <Button label={picked ? t('library.videos.pickDoneCount', { count: picked }) : t('common.done')} onPress={close} />
          </Row>
        </View>
      </View>
    </Modal>
  );
}
