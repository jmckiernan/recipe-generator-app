// "My Food": quick add + inventory grouped by food section (or by place),
// with anything expiring soon pinned to the top.

import { useState } from 'react';
import { Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { parseQuickAdd } from '../../domain/quickAdd';
import { findDate, parseNote, parseNoteLine, type NoteItem } from '../../domain/noteParser';
import { classify, GROUPS, SECTIONS, type GroupId } from '../../domain/taxonomy';
import { describeAmount, amountAfterUse } from '../../domain/inventory';
import type { InventoryItem, Location, QtyLevel } from '../../domain/types';
import * as repo from '../../db/repo';
import { ensurePermission } from '../../notifications';
import { FridgeIcon } from '../../components/FridgeIcon';
import { Button, C, Card, Chip, ExpiryBadge, H2, Input, Muted, Row } from '../../components/ui';
import { Columns, Masonry, Page, SectionTitle, Segmented, useMainColumns, useWide } from '../../components/layout';
import { confirm } from '../../components/confirm';
import { useVoiceAdd } from '../../components/VoiceAdd';
import { daysUntil } from '../../domain/shelfLife';

const LOCATIONS: Location[] = ['fridge', 'freezer', 'pantry'];
const LOC_LABEL: Record<Location, string> = { fridge: 'Fridge', freezer: 'Freezer', pantry: 'Pantry' };
const LOC_ICON: Record<Location, React.ReactNode> = {
  fridge: (
    <View style={{ transform: [{ translateY: 2 }] }}>
      <FridgeIcon size={20} />
    </View>
  ),
  freezer: '❄️',
  pantry: '🥫',
};
const SOON_DAYS = 3;

/** Words that mean a line has details worth reading properly (dates, opened, sizes). */
const DETAIL = /\b(best|use|sell|expir\w*|exp|packed|opened|unopened|sealed|frozen|left|oz|lbs?|ml|use soon|\d{1,2}\/\d{1,2})\b/i;

/** What the date means, in words for the list. */
const KIND_WORD: Record<string, string> = { 'best-by': 'best by', 'use-by': 'expires', 'sell-by': 'sell by', packed: 'packed' };

/** Accepts 2027-01-04, 1/4/27, "Jan 4 2027". */
function readDate(t: string): string | undefined {
  const v = t.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : findDate(v, new Date())?.date;
}

const matchesSearch = (i: InventoryItem, q: string) =>
  [i.name, i.brand ?? '', i.notes ?? '', GROUPS[groupId(i)].label, LOC_LABEL[i.location]].some((t) => t.toLowerCase().includes(q));

const isSoon = (i: InventoryItem) => i.useSoon || daysUntil(i.expiresAt) <= SOON_DAYS;
const groupId = (i: InventoryItem) => ((i.group && i.group in GROUPS ? i.group : 'other') as GroupId);

export default function Fridge() {
  const db = useSQLiteContext();
  const { items, refresh } = useAppData();
  const [text, setText] = useState('');
  const voice = useVoiceAdd();
  const [loc, setLoc] = useState<Location | 'auto'>('auto');
  const [open, setOpen] = useState<number | null>(null);
  const [view, setView] = useState<'section' | 'place'>('section');
  const [selecting, setSelecting] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const foodCols = useMainColumns(340, 260);
  const wide = useWide();

  const togglePick = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const pickAll = (list: InventoryItem[]) =>
    setPicked((p) => {
      const n = new Set(p);
      const all = list.every((i) => n.has(i.id));
      for (const i of list) {
        if (all) n.delete(i.id);
        else n.add(i.id);
      }
      return n;
    });
  function stopSelecting() {
    setSelecting(false);
    setPicked(new Set());
  }
  const chosen = items.filter((i) => picked.has(i.id));
  const plural = (n: number) => `${n} item${n === 1 ? '' : 's'}`;

  async function bulk(action: 'used' | 'tossed' | 'soon' | 'opened' | 'delete') {
    if (!chosen.length) return;
    if (action === 'tossed' && !(await confirm(`Toss ${plural(chosen.length)}?`, 'They count as wasted food in your report.', 'Toss'))) return;
    if (action === 'delete' && !(await confirm(`Delete ${plural(chosen.length)}?`, 'Removes them without counting them as used or tossed.', 'Delete')))
      return;
    if (action === 'used' || action === 'tossed') {
      for (const i of chosen) await repo.removeItem(db, i, action);
    } else if (action === 'delete') {
      await repo.deleteItems(db, chosen.map((i) => i.id));
    } else if (action === 'soon') {
      const on = !chosen.every((i) => i.useSoon);
      for (const i of chosen) await repo.updateItem(db, i.id, { useSoon: on });
    } else {
      for (const i of chosen) await repo.openItem(db, i);
    }
    await refresh();
    if (action !== 'soon' && action !== 'opened') stopSelecting();
  }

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
      <Row style={{ flexWrap: 'nowrap' }}>
        <Input
          value={text}
          onChangeText={setText}
          placeholder="2 onions, milk, cream cheese best by Jan 4"
          returnKeyType="done"
          onSubmitEditing={add}
          multiline={false}
          style={{ flex: 1, minWidth: 0 }}
        />
        {voice.button}
      </Row>
      {voice.panel}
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
      <Button label="Scan barcode, receipt or photo of food" kind="secondary" onPress={() => router.push('/scan')} />
    </Card>
  );

  const row = (i: InventoryItem, showPlace: boolean) => (
    <ItemRow
      key={`${i.id}-${i.expiresAt}`}
      item={i}
      showPlace={showPlace}
      open={!selecting && open === i.id}
      selecting={selecting}
      picked={picked.has(i.id)}
      onToggle={() => (selecting ? togglePick(i.id) : setOpen(open === i.id ? null : i.id))}
    />
  );
  const header = (title: React.ReactNode, list: InventoryItem[]) => (
    <SectionTitle
      right={
        selecting ? (
          <Pressable onPress={() => pickAll(list)} accessibilityRole="button" hitSlop={8}>
            <Text style={{ color: C.primary, fontWeight: '600', fontSize: 14 }}>
              {list.every((i) => picked.has(i.id)) ? 'Clear' : `Select ${list.length}`}
            </Text>
          </Pressable>
        ) : (
          <Muted>{list.length}</Muted>
        )
      }
    >
      {title}
    </SectionTitle>
  );
  const q = query.trim().toLowerCase();
  const shown = q ? items.filter((i) => matchesSearch(i, q)) : items;
  const soonItems = shown.filter(isSoon);
  const rest = shown.filter((i) => !isSoon(i));

  const blocks: { key: string; title: React.ReactNode; content: React.ReactNode; count: number; list: InventoryItem[]; subs: number }[] =
    view === 'place'
      ? LOCATIONS.map((l) => {
          const list = rest.filter((i) => i.location === l);
          return { key: l, title: (
              <>
                {LOC_ICON[l]} {LOC_LABEL[l]}
              </>
            ), count: list.length, list, subs: 0, content: list.map((i) => row(i, false)) };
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
          return { key: sec.id, title: `${sec.icon} ${sec.label}`, count: list.length, list, subs: subs.length > 1 ? subs.length : 0, content };
        }).filter((b) => b.count > 0);

  const lists = (
    <>
      {items.length === 0 && <Muted>Nothing here yet. Add what&apos;s in your fridge, or import a list.</Muted>}
      {items.length > 0 && (
        <View style={{ justifyContent: 'center' }}>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder="🔍  Search your food"
            accessibilityLabel="Search your food"
            autoCorrect={false}
            style={{ paddingRight: 40 }}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              hitSlop={10}
              style={{ position: 'absolute', right: 12 }}
            >
              <Text style={{ fontSize: 20, color: C.muted }}>×</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      {q && shown.length === 0 && <Muted>Nothing matches “{query.trim()}”.</Muted>}
      {items.length > 0 && (
        <Row style={{ justifyContent: 'space-between' }}>
          <Segmented
            options={[
              { label: 'By category', value: 'section' as const },
              { label: 'Fridge / freezer / pantry', value: 'place' as const },
            ]}
            value={view}
            onChange={setView}
          />
          <Chip label={selecting ? 'Cancel' : 'Select'} active={selecting} onPress={() => (selecting ? stopSelecting() : setSelecting(true))} />
        </Row>
      )}
      {soonItems.length > 0 && (
        <View style={{ gap: 8 }}>
          {header('⏰ Expiring soon', soonItems)}
          <Masonry
            columns={Math.max(1, Math.min(2, foodCols))}
            gap={12}
            blocks={soonItems.map((i) => ({ key: String(i.id), weight: 1, node: row(i, true) }))}
          />
        </View>
      )}
      <Masonry
        columns={Math.max(1, Math.min(blocks.length, foodCols))}
        gap={20}
        blocks={blocks.map((b) => ({
          key: b.key,
          weight: b.count + 1.5 + b.subs * 0.4,
          node: (
            <View style={{ gap: 8 }}>
              {header(b.title, b.list)}
              {b.content}
            </View>
          ),
        }))}
      />
      {selecting && <View style={{ height: wide ? 90 : 150 }} />}
      {!wide && !selecting && <Button label="Food report" kind="secondary" onPress={() => router.push('/report')} />}
      {items.length > 0 && !selecting && (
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
  const n = chosen.length;
  return (
    <View style={{ flex: 1 }}>
      <Page
        title="My food"
        subtitle={items.length ? `${plural(items.length)}${soon ? ` · ${soon} to use soon` : ''}` : undefined}
        actions={<Button label="Food report" kind="secondary" onPress={() => router.push('/report')} />}
      >
        <Columns sideFirst sideWidth={340} side={addCard} main={lists} />
      </Page>
      {selecting && (
        <View style={[f.bar, wide && f.barWide]}>
          <Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }}>{n ? `${plural(n)} selected` : 'Tap foods to select them'}</Text>
          <Row>
            <Chip
              label="🍳 Cook with these"
              active={n > 0}
              onPress={() => n && router.push({ pathname: '/cook-with', params: { ids: chosen.map((i) => i.id).join(',') } })}
            />
            <Chip label="Used" onPress={() => bulk('used')} />
            <Chip label="Tossed" onPress={() => bulk('tossed')} />
            <Chip label={n && chosen.every((i) => i.useSoon) ? 'Not soon' : 'Use soon'} onPress={() => bulk('soon')} />
            <Chip label="Opened" onPress={() => bulk('opened')} />
            <Chip label="Delete" onPress={() => bulk('delete')} />
          </Row>
        </View>
      )}
    </View>
  );
}

const f = StyleSheet.create({
  bar: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    backgroundColor: C.card,
    borderRadius: 16,
    padding: 12,
    gap: 8,
    borderWidth: 1,
    borderColor: C.border,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  barWide: { left: 40, right: 40, bottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
});

function ItemRow({
  item,
  open,
  onToggle,
  showPlace,
  selecting,
  picked,
}: {
  item: InventoryItem;
  open: boolean;
  onToggle: () => void;
  showPlace: boolean;
  selecting: boolean;
  picked: boolean;
}) {
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [date, setDate] = useState(item.expiresAt);
  const [kindPick, setKindPick] = useState<'best-by' | 'use-by'>(item.dateKind === 'use-by' ? 'use-by' : 'best-by');
  const [editing, setEditing] = useState(false);

  async function use(kind: 'half' | 'all') {
    const change = amountAfterUse(item, kind);
    await repo.applyChanges(db, [change]);
    await refresh();
  }
  async function toss() {
    await repo.removeItem(db, item, 'tossed');
    await refresh();
  }
  async function del() {
    if (!(await confirm(`Delete ${item.name}?`, 'Removes it without counting it as used or tossed.', 'Delete'))) return;
    await repo.deleteItems(db, [item.id]);
    await refresh();
  }
  async function saveDate() {
    const d = readDate(date);
    if (!d) return;
    setDate(d);
    await repo.updateItem(db, item.id, { expiresAt: d, dateKind: kindPick });
    await refresh();
  }
  async function setOpened(v: boolean) {
    if (v) await repo.openItem(db, item);
    else await repo.updateItem(db, item.id, { opened: false });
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

  const kind = item.dateKind && item.dateKind !== 'estimated' ? KIND_WORD[item.dateKind] ?? '' : '';
  const extra = [
    showPlace ? LOC_LABEL[item.location] : '',
    item.size ?? '',
    item.brand ?? '',
    item.opened === true ? 'opened' : item.opened === false ? 'sealed' : '',
    // An adjusted date (opened, or worked out from a packed-on date) isn't the printed one.
    kind ? (item.expiryEstimated ? `from ${kind === 'expires' ? 'expiration' : kind} date` : `${kind} ${item.expiresAt}`) : '',
    item.useSoon ? 'use soon' : '',
    item.notes ?? '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card style={picked ? { borderColor: C.primary, borderWidth: 2, backgroundColor: C.primarySoft } : undefined}>
      <Pressable
        onPress={onToggle}
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        accessibilityState={selecting ? { checked: picked } : undefined}
      >
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          {selecting && (
            <View style={[f2.box, picked && f2.boxOn]}>{picked ? <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>✓</Text> : null}</View>
          )}
          <Text style={{ fontSize: 16, color: C.text, flexShrink: 1, flex: 1 }}>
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
      {open && editing && <EditItem item={item} onDone={() => setEditing(false)} />}
      {open && !editing && (
        <View style={{ gap: 8, marginTop: 6 }}>
          <Row>
            <Chip label="✏️ Edit" onPress={() => setEditing(true)} />
            <Chip label="Used half" onPress={() => use('half')} />
            <Chip label="Used it" onPress={() => use('all')} />
            <Chip label="Tossed" onPress={toss} />
            <Chip label="Delete" onPress={del} />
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
            <Segmented
              options={[
                { label: 'Best by', value: 'best-by' as const },
                { label: 'Expires', value: 'use-by' as const },
              ]}
              value={kindPick}
              onChange={setKindPick}
            />
            <Input value={date} onChangeText={setDate} onSubmitEditing={saveDate} placeholder="Jan 4 2027" style={{ flex: 1, minWidth: 120 }} />
            <Chip label="Set date" onPress={saveDate} />
          </Row>
        </View>
      )}
    </Card>
  );
}

const f2 = StyleSheet.create({
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.primary, borderColor: C.primary },
});

/** Change anything about an item. */
function EditItem({ item, onDone }: { item: InventoryItem; onDone: () => void }) {
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [name, setName] = useState(item.name);
  const [count, setCount] = useState(String(item.count));
  const [level, setLevel] = useState<QtyLevel>(item.qtyLevel);
  const [group, setGroup] = useState<GroupId>(groupId(item));
  const [groupTouched, setGroupTouched] = useState(false);
  const [pickGroup, setPickGroup] = useState(false);
  const [place, setPlace] = useState<Location>(item.location);
  const [opened, setOpened] = useState<'opened' | 'sealed' | 'unknown'>(item.opened === true ? 'opened' : item.opened === false ? 'sealed' : 'unknown');
  const [date, setDate] = useState(item.expiresAt);
  const [kind, setKind] = useState<'best-by' | 'use-by'>(item.dateKind === 'use-by' ? 'use-by' : 'best-by');
  const [brand, setBrand] = useState(item.brand ?? '');
  const [size, setSize] = useState(item.size ?? '');
  const [notes, setNotes] = useState(item.notes ?? '');
  const [error, setError] = useState('');

  async function save() {
    const n = name.trim().toLowerCase();
    if (!n) return setError('Give it a name.');
    const d = readDate(date);
    if (!d) return setError('That date didn\'t make sense. Try “Jan 4 2027”.');
    const g = groupTouched ? group : n !== item.name ? classify(n) : group;
    const dateChanged = d !== item.expiresAt || (item.dateKind ?? 'estimated') !== kind;
    await repo.updateItem(db, item.id, {
      name: n,
      count: Math.max(1, Math.round(Number(count)) || 1),
      qtyLevel: level,
      group: g,
      location: place,
      opened: opened === 'unknown' ? null : opened === 'opened',
      brand: brand.trim(),
      size: size.trim(),
      notes: notes.trim(),
      ...(dateChanged ? { expiresAt: d, dateKind: kind } : {}),
    });
    await refresh();
    onDone();
  }

  return (
    <View style={{ gap: 10, marginTop: 8 }}>
      <Field label="Name">
        <Input value={name} onChangeText={setName} />
      </Field>
      <Row style={{ alignItems: 'flex-end' }}>
        <Field label="How many">
          <Input value={count} onChangeText={setCount} keyboardType="number-pad" style={{ width: 70 }} />
        </Field>
        <Segmented
          label="Last one"
          options={[
            { label: 'Full', value: 'full' as QtyLevel },
            { label: 'Half', value: 'half' as QtyLevel },
            { label: 'A little', value: 'little' as QtyLevel },
          ]}
          value={level}
          onChange={setLevel}
        />
      </Row>
      <Field label="Category">
        <Pressable
          onPress={() => setPickGroup(!pickGroup)}
          accessibilityRole="button"
          style={{ borderWidth: 1, borderColor: C.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}
        >
          <Text style={{ color: C.text }}>
            {GROUPS[group].label} · {SECTIONS.find((x) => x.id === GROUPS[group].section)?.label} {pickGroup ? '▴' : '▾'}
          </Text>
        </Pressable>
        {pickGroup && (
          <View style={{ gap: 8, marginTop: 6 }}>
            {SECTIONS.map((sec) => {
              const gs = (Object.keys(GROUPS) as GroupId[]).filter((id) => GROUPS[id].section === sec.id);
              if (!gs.length) return null;
              return (
                <View key={sec.id} style={{ gap: 4 }}>
                  <Text style={{ fontSize: 12, color: C.muted, fontWeight: '600' }}>
                    {sec.icon} {sec.label}
                  </Text>
                  <Row>
                    {gs.map((id) => (
                      <Chip
                        key={id}
                        label={GROUPS[id].label}
                        active={id === group}
                        onPress={() => {
                          setGroup(id);
                          setGroupTouched(true);
                          setPickGroup(false);
                        }}
                      />
                    ))}
                  </Row>
                </View>
              );
            })}
          </View>
        )}
      </Field>
      <Segmented label="Where" options={LOCATIONS.map((l) => ({ label: LOC_LABEL[l], value: l }))} value={place} onChange={setPlace} />
      <Segmented
        label="Opened?"
        options={[
          { label: 'Sealed', value: 'sealed' as const },
          { label: 'Opened', value: 'opened' as const },
          { label: 'Not sure', value: 'unknown' as const },
        ]}
        value={opened}
        onChange={setOpened}
      />
      <Row style={{ alignItems: 'flex-end' }}>
        <Segmented
          label="Date"
          options={[
            { label: 'Best by', value: 'best-by' as const },
            { label: 'Expires', value: 'use-by' as const },
          ]}
          value={kind}
          onChange={setKind}
        />
        <Input value={date} onChangeText={setDate} placeholder="Jan 4 2027" style={{ flex: 1, minWidth: 120 }} />
      </Row>
      <Row>
        <Field label="Brand" flex>
          <Input value={brand} onChangeText={setBrand} placeholder="optional" />
        </Field>
        <Field label="Size" flex>
          <Input value={size} onChangeText={setSize} placeholder="e.g. 8 oz" />
        </Field>
      </Row>
      <Field label="Notes">
        <Input value={notes} onChangeText={setNotes} placeholder="optional" />
      </Field>
      {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      <Row>
        <Button label="Save" onPress={save} />
        <Button label="Cancel" kind="secondary" onPress={onDone} />
      </Row>
    </View>
  );
}

function Field({ label, children, flex }: { label: string; children: React.ReactNode; flex?: boolean }) {
  return (
    <View style={{ gap: 6, ...(flex ? { flex: 1, minWidth: 140 } : null) }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Text>
      {children}
    </View>
  );
}
