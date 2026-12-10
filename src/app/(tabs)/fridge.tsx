// "My Food": quick add + inventory grouped by location, soonest-expiring first.

import { useState } from 'react';
import { Alert, Platform, Pressable, Share, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { parseQuickAdd } from '../../domain/quickAdd';
import { describeAmount, amountAfterUse } from '../../domain/inventory';
import type { InventoryItem, Location } from '../../domain/types';
import * as repo from '../../db/repo';
import { ensurePermission } from '../../notifications';
import { Button, C, Card, Chip, ExpiryBadge, H2, Input, Muted, Row } from '../../components/ui';
import { Columns, Grid, Page, SectionTitle, Segmented, useMainColumns } from '../../components/layout';
import { daysUntil } from '../../domain/shelfLife';

const LOCATIONS: Location[] = ['fridge', 'freezer', 'pantry'];
const LOC_LABEL: Record<Location, string> = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry' };

export default function Fridge() {
  const db = useSQLiteContext();
  const { items, refresh } = useAppData();
  const [text, setText] = useState('');
  const [loc, setLoc] = useState<Location | 'auto'>('auto');
  const [open, setOpen] = useState<number | null>(null);
  const foodCols = useMainColumns(340, 230);

  async function add() {
    const entries = parseQuickAdd(text);
    if (!entries.length) return;
    for (const e of entries) {
      await repo.addItem(db, { ...e, location: loc === 'auto' ? undefined : loc });
    }
    setText('');
    await refresh();
    // Ask for notification permission the first time food is added, when it makes sense.
    ensurePermission().catch(() => {});
  }

  const addCard = (
    <Card>
      <H2>Add food</H2>
      <Input
        value={text}
        onChangeText={setText}
        placeholder="2 onions, milk, half a bag of spinach"
        returnKeyType="done"
        onSubmitEditing={add}
        multiline={false}
      />
      <Segmented
        label="Where"
        options={[
          { label: 'Auto', value: 'auto' as Location | 'auto' },
          ...LOCATIONS.map((l) => ({ label: LOC_LABEL[l], value: l as Location | 'auto' })),
        ]}
        value={loc}
        onChange={setLoc}
      />
      <Button label="Add" onPress={add} disabled={!text.trim()} />
      <Muted>Dates are estimated (~) from the type of food and where it&apos;s kept. Click an item to set the printed date.</Muted>
      <Button label="Scan barcode or receipt" kind="secondary" onPress={() => router.push('/scan')} />
    </Card>
  );

  const groups = LOCATIONS.map((l) => ({ l, group: items.filter((i) => i.location === l) })).filter((g) => g.group.length > 0);
  const lists = (
    <>
      {items.length === 0 && <Muted>Nothing here yet. Add what&apos;s in your fridge.</Muted>}
      <Grid columns={Math.max(1, Math.min(groups.length, foodCols))}>
        {groups.map(({ l, group }) => (
          <View key={l} style={{ gap: 8 }}>
            <SectionTitle right={<Muted>{group.length}</Muted>}>{LOC_LABEL[l]}</SectionTitle>
            {group.map((i) => (
              <ItemRow key={i.id} item={i} open={open === i.id} onToggle={() => setOpen(open === i.id ? null : i.id)} />
            ))}
          </View>
        ))}
      </Grid>
      {items.length > 0 && (
        <Button
          label="Share what's in my kitchen"
          kind="secondary"
          onPress={() =>
            Share.share({
              message:
                'In our kitchen:\n' +
                items.map((i) => `• ${i.name} (${describeAmount(i)}, ${LOC_LABEL[i.location].toLowerCase()}, use by ${i.expiresAt})`).join('\n'),
            })
          }
        />
      )}
    </>
  );

  const soon = items.filter((i) => daysUntil(i.expiresAt) <= 3).length;
  return (
    <Page
      title="My food"
      subtitle={items.length ? `${items.length} item${items.length === 1 ? '' : 's'}${soon ? ` · ${soon} expiring within 3 days` : ''}` : undefined}
    >
      <Columns sideFirst sideWidth={340} side={addCard} main={lists} />
    </Page>
  );
}

function ItemRow({ item, open, onToggle }: { item: InventoryItem; open: boolean; onToggle: () => void }) {
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [date, setDate] = useState(item.expiresAt);

  async function use(kind: 'half' | 'all') {
    const change = amountAfterUse(item, kind);
    await repo.applyChanges(db, [change]);
    await refresh();
  }
  async function toss() {
    const doIt = async () => {
      await repo.removeItem(db, item, 'tossed');
      await refresh();
    };
    if (Platform.OS === 'web') return doIt();
    Alert.alert(`Toss ${item.name}?`, 'This counts as wasted food in your stats.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Toss', style: 'destructive', onPress: doIt },
    ]);
  }
  async function saveDate() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    await repo.updateItem(db, item.id, { expiresAt: date });
    await refresh();
  }
  async function move(l: Location) {
    if (l === 'freezer') await repo.freezeItem(db, item);
    else await repo.updateItem(db, item.id, { location: l });
    await refresh();
  }

  return (
    <Card>
      <Pressable onPress={onToggle} accessibilityRole="button">
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 16, color: C.text, flexShrink: 1 }}>
            {item.name} <Text style={{ color: C.muted }}>· {describeAmount(item)}</Text>
          </Text>
          <ExpiryBadge expiresAt={item.expiresAt} estimated={item.expiryEstimated} />
        </Row>
      </Pressable>
      {open && (
        <View style={{ gap: 8, marginTop: 6 }}>
          <Row>
            <Chip label="Used half" onPress={() => use('half')} />
            <Chip label="Used it" onPress={() => use('all')} />
            <Chip label="Tossed" onPress={toss} />
          </Row>
          <Row>
            {LOCATIONS.filter((l) => l !== item.location).map((l) => (
              <Chip key={l} label={`Move to ${LOC_LABEL[l].toLowerCase()}`} onPress={() => move(l)} />
            ))}
          </Row>
          <Row>
            <Input value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" style={{ flex: 1 }} />
            <Chip label="Set date" onPress={saveDate} />
          </Row>
        </View>
      )}
    </Card>
  );
}
