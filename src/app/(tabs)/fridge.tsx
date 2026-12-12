// "My Food": quick add + inventory grouped by food section (or by place),
// with anything expiring soon pinned to the top.

import { useState } from 'react';
import { Alert, Platform, Pressable, Share, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { parseQuickAdd } from '../../domain/quickAdd';
import { parseNote, parseNoteLine, type NoteItem } from '../../domain/noteParser';
import { GROUPS, SECTIONS, type GroupId } from '../../domain/taxonomy';
import { describeAmount, amountAfterUse } from '../../domain/inventory';
import type { InventoryItem, Location } from '../../domain/types';
import * as repo from '../../db/repo';
import { ensurePermission } from '../../notifications';
import { Button, C, Card, Chip, ExpiryBadge, H2, Input, Muted, Row } from '../../components/ui';
import { Columns, Grid, Page, SectionTitle, Segmented, useMainColumns } from '../../components/layout';
import { daysUntil } from '../../domain/shelfLife';

const LOCATIONS: Location[] = ['fridge', 'freezer', 'pantry'];
const LOC_LABEL: Record<Location, string> = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry' };
const LOC_ICON: Record<Location, string> = { fridge: '🧊', freezer: '❄️', pantry: '🥫' };
const SOON_DAYS = 3;

/** Words that mean a line has details worth reading properly (dates, opened, sizes). */
const DETAIL = /\b(best|use|sell|expir\w*|exp|packed|opened|unopened|sealed|frozen|left|oz|lbs?|ml|use soon|\d{1,2}\/\d{1,2})\b/i;

const isSoon = (i: InventoryItem) => i.useSoon || daysUntil(i.expiresAt) <= SOON_DAYS;
const groupId = (i: InventoryItem) => ((i.group && i.group in GROUPS ? i.group : 'other') as GroupId);

export default function Fridge() {
  const db = useSQLiteContext();
  const { items, refresh } = useAppData();
  const [text, setText] = useState('');
  const [loc, setLoc] = useState<Location | 'auto'>('auto');
  const [open, setOpen] = useState<number | null>(null);
  const [view, setView] = useState<'section' | 'place'>('section');
  const foodCols = useMainColumns(340, 260);

  async function add() {
    const where = loc === 'auto' ? undefined : loc;
    // Several lines, or one line with dates/sizes/"opened": read it like a kitchen list.
    let notes: NoteItem[] | null = null;
    if (text.includes('\n')) notes = parseNote(text, { defaultLocation: where });
    else if (DETAIL.test(text)) {
      const one = parseNoteLine(text, { location: where });
      notes = one ? [one] : [];
    }
    if (notes) {
      if (!notes.length) return;
      for (const n of notes) {
        await repo.addItem(db, {
          name: n.name,
          count: n.count,
          qtyLevel: n.qtyLevel,
          location: where ?? n.location,
          group: n.group,
          brand: n.brand,
          size: n.size,
          opened: n.opened,
          expiresAt: n.expiresAt,
          expiryEstimated: n.expiryEstimated,
          dateKind: n.dateKind,
          notes: n.notes,
          useSoon: n.useSoon,
        });
      }
    } else {
      const entries = parseQuickAdd(text);
      if (!entries.length) return;
      for (const e of entries) {
        await repo.addItem(db, { ...e, location: where });
      }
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
        placeholder="2 onions, milk, cream cheese best by Jan 4"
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
      <Muted>
        Add details if you know them (“unopened”, “best by 1/4”, “use soon”). Otherwise dates are estimated (~) from the type of food
        and where it&apos;s kept.
      </Muted>
      <Button label="Import a list" kind="secondary" onPress={() => router.push('/import-list')} />
      <Button label="Scan barcode or receipt" kind="secondary" onPress={() => router.push('/scan')} />
    </Card>
  );

  const row = (i: InventoryItem, showPlace: boolean) => (
    <ItemRow key={i.id} item={i} showPlace={showPlace} open={open === i.id} onToggle={() => setOpen(open === i.id ? null : i.id)} />
  );
  const soonItems = items.filter(isSoon);
  const rest = items.filter((i) => !isSoon(i));

  const blocks: { key: string; title: string; content: React.ReactNode; count: number }[] =
    view === 'place'
      ? LOCATIONS.map((l) => {
          const list = rest.filter((i) => i.location === l);
          return { key: l, title: `${LOC_ICON[l]} ${LOC_LABEL[l]}`, count: list.length, content: list.map((i) => row(i, false)) };
        }).filter((b) => b.count > 0)
      : SECTIONS.map((sec) => {
          const list = rest.filter((i) => GROUPS[groupId(i)].section === sec.id);
          const subs = [...new Set(list.map(groupId))].sort((a, b) => GROUPS[a].label.localeCompare(GROUPS[b].label));
          const content =
            subs.length > 1
              ? subs.map((g) => (
                  <View key={g} style={{ gap: 8 }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: C.muted, marginTop: 4 }}>{GROUPS[g].label}</Text>
                    {list.filter((i) => groupId(i) === g).map((i) => row(i, true))}
                  </View>
                ))
              : list.map((i) => row(i, true));
          return { key: sec.id, title: `${sec.icon} ${sec.label}`, count: list.length, content };
        }).filter((b) => b.count > 0);

  const lists = (
    <>
      {items.length === 0 && <Muted>Nothing here yet. Add what&apos;s in your fridge, or import a list.</Muted>}
      {items.length > 0 && (
        <Segmented
          options={[
            { label: 'By section', value: 'section' as const },
            { label: 'Fridge / freezer / pantry', value: 'place' as const },
          ]}
          value={view}
          onChange={setView}
        />
      )}
      {soonItems.length > 0 && (
        <View style={{ gap: 8 }}>
          <SectionTitle right={<Muted>{soonItems.length}</Muted>}>⏰ Expiring soon</SectionTitle>
          <Grid columns={Math.max(1, Math.min(2, foodCols))}>{soonItems.map((i) => row(i, true))}</Grid>
        </View>
      )}
      <Grid columns={Math.max(1, Math.min(blocks.length, foodCols))}>
        {blocks.map((b) => (
          <View key={b.key} style={{ gap: 8 }}>
            <SectionTitle right={<Muted>{b.count}</Muted>}>{b.title}</SectionTitle>
            {b.content}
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

  const soon = soonItems.length;
  return (
    <Page
      title="My food"
      subtitle={items.length ? `${items.length} item${items.length === 1 ? '' : 's'}${soon ? ` · ${soon} to use soon` : ''}` : undefined}
    >
      <Columns sideFirst sideWidth={340} side={addCard} main={lists} />
    </Page>
  );
}

function ItemRow({ item, open, onToggle, showPlace }: { item: InventoryItem; open: boolean; onToggle: () => void; showPlace: boolean }) {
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
  async function setOpened(v: boolean) {
    await repo.updateItem(db, item.id, { opened: v });
    await refresh();
  }
  async function toggleSoon() {
    await repo.updateItem(db, item.id, { useSoon: !item.useSoon });
    await refresh();
  }
  async function move(l: Location) {
    if (l === 'freezer') await repo.freezeItem(db, item);
    else await repo.updateItem(db, item.id, { location: l });
    await refresh();
  }

  const kind = item.dateKind && item.dateKind !== 'estimated' ? item.dateKind.replace('-', ' ') : '';
  const extra = [
    showPlace ? LOC_LABEL[item.location] : '',
    item.size ?? '',
    item.brand ?? '',
    item.opened === true ? 'opened' : item.opened === false ? 'sealed' : '',
    // An adjusted date (opened, or worked out from a packed-on date) isn't the printed one.
    kind ? (item.expiryEstimated ? `from ${kind} date` : `${kind} ${item.expiresAt}`) : '',
    item.useSoon ? 'use soon' : '',
    item.notes ?? '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card>
      <Pressable onPress={onToggle} accessibilityRole="button">
        <Row style={{ justifyContent: 'space-between' }}>
          <Text style={{ fontSize: 16, color: C.text, flexShrink: 1 }}>
            {item.name} <Text style={{ color: C.muted }}>· {describeAmount(item)}</Text>
          </Text>
          <ExpiryBadge expiresAt={item.expiresAt} estimated={item.expiryEstimated} dateKind={item.dateKind} />
        </Row>
        {extra ? (
          <Text style={{ fontSize: 13, color: C.muted }} numberOfLines={2}>
            {extra}
          </Text>
        ) : null}
      </Pressable>
      {open && (
        <View style={{ gap: 8, marginTop: 6 }}>
          <Row>
            <Chip label="Used half" onPress={() => use('half')} />
            <Chip label="Used it" onPress={() => use('all')} />
            <Chip label="Tossed" onPress={toss} />
          </Row>
          <Row>
            {item.opened !== true && <Chip label="Opened it" onPress={() => setOpened(true)} />}
            {item.opened === true && <Chip label="Still sealed" onPress={() => setOpened(false)} />}
            <Chip label={item.useSoon ? 'Use soon ✓' : 'Use soon'} active={item.useSoon} onPress={toggleSoon} />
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
