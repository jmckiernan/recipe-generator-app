// "My Food": quick add + inventory grouped by food section (or by place),
// with anything expiring soon pinned to the top.

import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { Link, router } from 'expo-router';
import { useSQLiteContext } from '../../db/context';
import { useAppData } from '../../state';
import { findDate } from '../../domain/noteParser';
import { addFoodText } from '../../lib/addFoodText';
import { TYPED_MAX } from '../../domain/typedAmount';
import { classify, GROUPS, SECTIONS, type GroupId } from '../../domain/taxonomy';
import { describeAmount, describeTotal, amountAfterUse, foodEntries, isUseSoon, placeLabel, placeWord, type FoodEntry } from '../../domain/inventory';
import type { InventoryItem, Location, QtyLevel } from '../../domain/types';
import * as repo from '../../db/repo';
import { deletePurchase } from '../../db/prices';
import { reasonLabel, TOSS_REASONS, type TossReason } from '../../domain/insights';
import { ensurePermission } from '../../notifications';
import { FridgeIcon } from '../../components/FridgeIcon';
import { Button, useColors, Card, Chip, ExpiryBadge, H2, Input, Muted, Row } from '../../components/ui';
import { Columns, Masonry, Page, SectionTitle, Segmented, useMainColumns, useWide } from '../../components/layout';
import { AnnouncementBanner } from '../../components/AnnouncementBanner';
import { confirm } from '../../components/confirm';
import { ShareMenu } from '../../components/ShareMenu';
import { useVoiceAdd } from '../../components/VoiceAdd';
import { useT } from '../../i18n/LanguageProvider';
import { localeTag, t as tr } from '../../i18n';
import { makeStyles } from '../../components/useTheme';

const LOCATIONS: Location[] = ['fridge', 'freezer', 'pantry'];
const LOC_ICON: Record<Location, React.ReactNode> = {
  fridge: (
    <View style={{ transform: [{ translateY: 2 }] }}>
      <FridgeIcon size={20} />
    </View>
  ),
  freezer: '❄️',
  pantry: '🥫',
};

/** What the date means, in words for the list: dateKind → key in food.printed / food.fromDate. */
const KIND_KEY: Record<string, 'bestBy' | 'useBy' | 'sellBy' | 'packed'> = { 'best-by': 'bestBy', 'use-by': 'useBy', 'sell-by': 'sellBy', packed: 'packed' };

/** Accepts 2027-01-04, 1/4/27, "Jan 4 2027". */
function readDate(t: string): string | undefined {
  const v = t.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : findDate(v, new Date())?.date;
}

const matchesSearch = (i: InventoryItem, q: string) =>
  [i.name, i.brand ?? '', i.notes ?? '', GROUPS[groupId(i)].label, placeLabel(i.location)].some((s) => s.toLowerCase().includes(q));

const isSoon = (e: FoodEntry) => e.items.some((i) => isUseSoon(i));

/** "Bought Dec 13" off a receipt; "Added Dec 13" for the rest, which you may have had for a while. */
function sinceLabel(i: InventoryItem): string {
  const d = new Date(`${i.purchasedAt.slice(0, 10)}T12:00:00`);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  const date = d.toLocaleDateString(localeTag(), { month: 'short', day: 'numeric', ...(thisYear ? {} : { year: 'numeric' }) });
  return tr(i.priceId ? 'food.fridge.boughtOn' : 'food.fridge.addedOn', { date });
}
const groupId = (i: InventoryItem) => ((i.group && i.group in GROUPS ? i.group : 'other') as GroupId);

export default function Fridge() {
  const { t } = useT();
  const f = useFridgeStyles();
  const C = useColors();
  const db = useSQLiteContext();
  const { items, photoUndo, refresh } = useAppData();
  const [text, setText] = useState('');
  const voice = useVoiceAdd();
  const [loc, setLoc] = useState<Location | 'auto'>('auto');
  const [open, setOpen] = useState<number | null>(null);
  /** The food whose purchases are showing. */
  const [openFood, setOpenFood] = useState<string | null>(null);
  const [view, setView] = useState<'section' | 'place'>('section');
  const [selecting, setSelecting] = useState(false);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [shareOpen, setShareOpen] = useState(false);
  // After Tossed: an optional "what happened?" for the Food report. Answering or skipping closes it.
  const [tossed, setTossed] = useState<{ uids: string[]; name?: string; count: number; answered?: boolean } | null>(null);
  useEffect(() => {
    if (!tossed?.answered) return;
    const timer = setTimeout(() => setTossed(null), 2500);
    return () => clearTimeout(timer);
  }, [tossed]);
  async function answerTossed(reason: TossReason) {
    if (!tossed) return;
    await repo.setTossReason(db, tossed.uids, reason);
    setTossed({ ...tossed, answered: true });
  }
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
  const plural = (n: number) => t('common.items', { count: n });

  async function bulk(action: 'used' | 'tossed' | 'soon' | 'opened' | 'delete') {
    if (!chosen.length) return;
    if (action === 'tossed' && !(await confirm(t('food.fridge.tossTitle', { items: plural(chosen.length) }), t('food.fridge.tossBody'), t('food.fridge.toss')))) return;
    if (action === 'delete' && !(await confirm(t('food.fridge.deleteTitle', { items: plural(chosen.length) }), t('food.fridge.deleteBody'), t('common.delete'))))
      return;
    if (action === 'used' || action === 'tossed') {
      const uids: string[] = [];
      for (const i of chosen) uids.push(await repo.removeItem(db, i, action));
      if (action === 'tossed') setTossed({ uids, count: chosen.length, name: chosen.length === 1 ? chosen[0].name : undefined });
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

  // One add at a time, and the box empties at once: a double tap must not save the food twice.
  // The Add button stays busy until the food shows in the list (saving can wait a moment
  // while the first launch saves recipes).
  const adding = useRef(false);
  const [saving, setSaving] = useState(false);
  // Share opens Already Dinner's own share menu (components/ShareMenu), the same one recipes use.
  const kitchenText = () =>
    [t('food.fridge.shareHeader'), ...items.map((i) => t('food.fridge.shareLine', { name: i.name, amount: describeAmount(i), place: placeWord(i.location), date: i.expiresAt }))].join('\n');

  async function add() {
    const typed = text;
    if (adding.current || !typed.trim()) return;
    adding.current = true;
    setText('');
    setSaving(true);
    let added: unknown[] = [];
    try {
      added = await addFoodText(db, typed, loc === 'auto' ? undefined : loc);
      if (added.length) await refresh();
    } finally {
      adding.current = false;
      setSaving(false);
      // Nothing read (or saving failed): give the text back to fix.
      if (!added.length) setText(typed);
    }
    // Ask for notification permission the first time food is added, when it makes sense.
    if (added.length) ensurePermission().catch(() => {});
  }

  const addCard = (
    <Card>
      <H2>{t('food.fridge.addFood')}</H2>
      <Row style={{ flexWrap: 'nowrap' }}>
        <Input
          value={text}
          onChangeText={setText}
          placeholder={t('food.fridge.addPlaceholder')}
          returnKeyType="done"
          onSubmitEditing={add}
          // Several lines, so a pasted list keeps one food per line; Enter still adds
          // (Shift+Enter starts a new line on the web).
          multiline
          blurOnSubmit
          numberOfLines={Platform.OS === 'web' ? 1 : undefined}
          maxLength={TYPED_MAX}
          style={{ flex: 1, minWidth: 0, maxHeight: 120 }}
        />
        {voice.button}
      </Row>
      {voice.panel}
      <Segmented
        label={t('food.fridge.where')}
        options={[
          { label: t('food.fridge.auto'), value: 'auto' as Location | 'auto' },
          ...LOCATIONS.map((l) => ({ label: placeLabel(l), value: l as Location | 'auto' })),
        ]}
        value={loc}
        onChange={setLoc}
      />
      <Button label={t('common.add')} onPress={add} disabled={!text.trim()} busy={saving} />
      <Muted>{t('food.fridge.addHint')}</Muted>
      <Button label={t('food.fridge.importList')} kind="secondary" onPress={() => router.push('/import-list')} />
      <Button label={t('food.fridge.scan')} kind="secondary" onPress={() => router.push('/scan')} />
    </Card>
  );

  const row = (e: FoodEntry, showPlace: boolean) =>
    e.items.length === 1 ? (
      itemRow(e.items[0], showPlace)
    ) : (
      <FoodRow key={e.key} entry={e} showPlace={showPlace} open={openFood === e.key} onToggle={() => setOpenFood(openFood === e.key ? null : e.key)}>
        {e.items.map((i) => itemRow(i, false, true))}
      </FoodRow>
    );
  const itemRow = (i: InventoryItem, showPlace: boolean, purchase = false) => (
    <ItemRow
      key={`${i.id}-${i.expiresAt}`}
      item={i}
      showPlace={showPlace}
      purchase={purchase}
      open={!selecting && open === i.id}
      selecting={selecting}
      picked={picked.has(i.id)}
      onToggle={() => (selecting ? togglePick(i.id) : setOpen(open === i.id ? null : i.id))}
      onTossed={(uid) => setTossed({ uids: [uid], count: 1, name: i.name })}
    />
  );
  const header = (title: React.ReactNode, entries: FoodEntry[]) => {
    const list = entries.flatMap((e) => e.items);
    return (
      <SectionTitle
        right={
          selecting ? (
            <Pressable onPress={() => pickAll(list)} accessibilityRole="button" hitSlop={8}>
              <Text style={{ color: C.primary, fontWeight: '600', fontSize: 14 }}>
                {list.every((i) => picked.has(i.id)) ? t('common.clear') : t('food.fridge.selectN', { count: list.length })}
              </Text>
            </Pressable>
          ) : (
            <Muted>{entries.length}</Muted>
          )
        }
      >
        {title}
      </SectionTitle>
    );
  };
  const q = query.trim().toLowerCase();
  // Selecting picks single purchases (toss last week's, keep today's), so each has its own row then.
  const foods = selecting ? items.map((i) => ({ key: String(i.id), name: i.name, items: [i] })) : foodEntries(items);
  const shown = q ? foods.filter((e) => e.items.some((i) => matchesSearch(i, q))) : foods;
  const soonItems = shown.filter(isSoon);
  const rest = shown.filter((e) => !isSoon(e));
  const entryGroup = (e: FoodEntry) => groupId(e.items[0]);

  const blocks: { key: string; title: React.ReactNode; content: React.ReactNode; count: number; list: FoodEntry[]; subs: number }[] =
    view === 'place'
      ? LOCATIONS.map((l) => {
          const list = rest.filter((e) => e.items[0].location === l);
          return { key: l, title: (
              <>
                {LOC_ICON[l]} {placeLabel(l)}
              </>
            ), count: list.length, list, subs: 0, content: list.map((i) => row(i, false)) };
        }).filter((b) => b.count > 0)
      : SECTIONS.map((sec) => {
          const list = rest.filter((e) => GROUPS[entryGroup(e)].section === sec.id);
          const subs = [...new Set(list.map(entryGroup))].sort((a, b) => GROUPS[a].label.localeCompare(GROUPS[b].label));
          const content =
            subs.length > 1
              ? subs.map((g) => (
                  <View key={g} style={{ gap: 8 }}>
                    <Text style={{ fontSize: 13, fontWeight: '600', color: C.muted, marginTop: 4 }}>{GROUPS[g].label}</Text>
                    {list.filter((e) => entryGroup(e) === g).map((e) => row(e, true))}
                  </View>
                ))
              : list.map((i) => row(i, true));
          return { key: sec.id, title: `${sec.icon} ${sec.label}`, count: list.length, list, subs: subs.length > 1 ? subs.length : 0, content };
        }).filter((b) => b.count > 0);

  async function closePhotoUndo(undo: boolean) {
    await (undo ? repo.undoPhotoFood(db) : repo.forgetPhotoUndo(db));
    await refresh();
  }
  const lists = (
    <>
      {photoUndo && !selecting && (
        <Card>
          <View accessibilityLiveRegion="polite" style={{ gap: 4 }}>
            <Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }}>
              {photoUndo.replaced.length
                ? t('food.photo.undoReplaced', { places: photoUndo.replaced.map(placeWord).join(', ') })
                : t('food.photo.undoCombined')}
            </Text>
            <Muted>
              {[
                t('food.photo.undoFoods', { count: photoUndo.foods }),
                ...(photoUndo.removed ? [t('food.photo.undoRemoved', { count: photoUndo.removed })] : []),
              ].join(' · ')}
            </Muted>
            <Muted>{t('food.photo.undoHint')}</Muted>
          </View>
          <Row>
            <Chip label={t('food.photo.undo')} active onPress={() => void closePhotoUndo(true)} />
            <Chip label={t('food.photo.undoKeep')} onPress={() => void closePhotoUndo(false)} />
          </Row>
        </Card>
      )}
      {items.length === 0 && <Muted>{t('food.fridge.empty')}</Muted>}
      {items.length > 0 && (
        <View style={{ justifyContent: 'center' }}>
          <Input
            value={query}
            onChangeText={setQuery}
            placeholder={t('food.fridge.searchPlaceholder')}
            accessibilityLabel={t('food.fridge.searchLabel')}
            autoCorrect={false}
            style={{ paddingRight: 40 }}
          />
          {query ? (
            <Pressable
              onPress={() => setQuery('')}
              accessibilityRole="button"
              accessibilityLabel={t('food.fridge.clearSearch')}
              hitSlop={10}
              style={{ position: 'absolute', right: 12 }}
            >
              <Text style={{ fontSize: 20, color: C.muted }}>×</Text>
            </Pressable>
          ) : null}
        </View>
      )}
      {q && shown.length === 0 && <Muted>{t('food.fridge.noMatch', { query: query.trim() })}</Muted>}
      {items.length > 0 && (
        <Row style={{ justifyContent: 'space-between' }}>
          <Segmented
            options={[
              { label: t('food.fridge.byCategory'), value: 'section' as const },
              { label: t('food.fridge.byPlace'), value: 'place' as const },
            ]}
            value={view}
            onChange={setView}
          />
          <Chip label={selecting ? t('common.cancel') : t('food.fridge.select')} active={selecting} onPress={() => (selecting ? stopSelecting() : setSelecting(true))} />
        </Row>
      )}
      {items.length > 0 && (
        <Link href="/trip" accessibilityRole="link" style={{ color: C.primary, fontWeight: '600' }}>
          {t('trip.fridgeLink')}
        </Link>
      )}
      {soonItems.length > 0 && (
        <View style={{ gap: 8 }}>
          {header(t('food.fridge.expiringSoon'), soonItems)}
          <Masonry
            columns={Math.max(1, Math.min(2, foodCols))}
            gap={12}
            blocks={soonItems.map((e) => ({ key: e.items.length > 1 ? e.key : String(e.items[0].id), weight: 1, node: row(e, true) }))}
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
      {(selecting || tossed) && <View style={{ height: wide ? 90 : 150 }} />}
      {!wide && !selecting && <Button label={t('food.fridge.report')} kind="secondary" onPress={() => router.push('/report')} />}
      {items.length > 0 && !selecting && <Button label={t('food.fridge.share')} kind="secondary" onPress={() => setShareOpen(true)} />}
      {shareOpen && (
        <ShareMenu
          open
          onClose={() => setShareOpen(false)}
          heading={t('account.shareMenu.kitchenTitle')}
          subject={{ title: t('account.shareMenu.kitchenSubject'), text: kitchenText() }}
        />
      )}
    </>
  );

  const soon = soonItems.length;
  const n = chosen.length;
  return (
    <View style={{ flex: 1 }}>
      <Page
        title={t('food.fridge.title')}
        subtitle={items.length ? `${plural(foods.length)}${soon ? ` · ${t('food.fridge.toUseSoon', { count: soon })}` : ''}` : undefined}
        actions={<Button label={t('food.fridge.report')} kind="secondary" onPress={() => router.push('/report')} />}
      >
        <AnnouncementBanner />
        <Columns sideFirst sideWidth={340} side={addCard} main={lists} />
      </Page>
      {selecting && (
        <View style={[f.bar, wide && f.barWide]}>
          <Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }}>{n ? t('food.fridge.selected', { count: n }) : t('food.fridge.tapToSelect')}</Text>
          <Row>
            <Chip
              label={t('food.fridge.cookWithThese')}
              active={n > 0}
              onPress={() => n && router.push({ pathname: '/cook-with', params: { ids: chosen.map((i) => i.id).join(',') } })}
            />
            <Chip label={t('food.fridge.bulkUsed')} onPress={() => bulk('used')} />
            <Chip label={t('food.fridge.bulkTossed')} onPress={() => bulk('tossed')} />
            <Chip label={n && chosen.every((i) => i.useSoon) ? t('food.fridge.notSoon') : t('food.fridge.useSoon')} onPress={() => bulk('soon')} />
            <Chip label={t('food.fridge.bulkOpened')} onPress={() => bulk('opened')} />
            <Chip label={t('common.delete')} onPress={() => bulk('delete')} />
          </Row>
        </View>
      )}
      {tossed && !selecting && (
        <View style={[f.bar, wide && f.barWide]} accessibilityLiveRegion="polite">
          {tossed.answered ? (
            <Text style={{ color: C.text, fontWeight: '600', fontSize: 15 }}>{t('food.fridge.tossedWhyThanks')}</Text>
          ) : (
            <>
              <View style={{ gap: 2, flexShrink: 1 }}>
                <Text style={{ color: C.text, fontWeight: '700', fontSize: 15 }}>
                  {tossed.name ? t('food.fridge.tossedWhyOne', { name: tossed.name }) : t('food.fridge.tossedWhyMany', { count: tossed.count })}
                </Text>
                <Muted>{t('food.fridge.tossedWhyHint')}</Muted>
              </View>
              <Row>
                {TOSS_REASONS.map((r) => (
                  <Chip key={r} label={reasonLabel(r)} onPress={() => void answerTossed(r)} />
                ))}
                <Chip label={t('food.fridge.tossedWhyClose')} onPress={() => setTossed(null)} />
              </Row>
            </>
          )}
        </View>
      )}
    </View>
  );
}

const useFridgeStyles = makeStyles((C) => ({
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
    shadowColor: C.shadow,
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  barWide: { left: 40, right: 40, bottom: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' },
}));

/** A food bought more than once: the total, then each purchase when it's open. */
function FoodRow({ entry, open, onToggle, showPlace, children }: { entry: FoodEntry; open: boolean; onToggle: () => void; showPlace: boolean; children: React.ReactNode }) {
  const { t } = useT();
  const C = useColors();
  // The purchase to use first.
  const first = entry.items.reduce((a, b) => (b.expiresAt < a.expiresAt ? b : a));
  const soon = entry.items.filter((i) => isUseSoon(i)).reduce((n, i) => n + i.count, 0);
  const extra = [
    showPlace ? placeLabel(first.location) : '',
    t('food.fridge.purchases', { count: entry.items.length }),
    soon ? t('food.fridge.toUseSoon', { count: soon }) : '',
  ];
  return (
    <Card>
      <Pressable onPress={onToggle} accessibilityRole="button" aria-expanded={open}>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ fontSize: 16, color: C.text, flexShrink: 1, flex: 1 }}>
            {entry.name} <Text style={{ color: C.muted }}>· {describeTotal(entry.items)}</Text>
          </Text>
          <ExpiryBadge expiresAt={first.expiresAt} estimated={first.expiryEstimated} dateKind={first.dateKind} />
        </Row>
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <Text style={{ fontSize: 13, color: C.muted, flexShrink: 1 }}>{extra.filter(Boolean).join(' · ')}</Text>
          <Text aria-hidden style={{ color: C.muted }}>
            {open ? '▴' : '▾'}
          </Text>
        </Row>
      </Pressable>
      {open && <View style={{ gap: 8, marginTop: 6 }}>{children}</View>}
    </Card>
  );
}

function ItemRow({
  item,
  open,
  onToggle,
  showPlace,
  purchase,
  selecting,
  picked,
  onTossed,
}: {
  item: InventoryItem;
  open: boolean;
  onToggle: () => void;
  showPlace: boolean;
  /** One purchase inside its food's entry: named by its day, as the entry has the food's name. */
  purchase: boolean;
  selecting: boolean;
  picked: boolean;
  /** Tossed: the log entry, for the optional "what happened?". */
  onTossed: (uid: string) => void;
}) {
  const { t } = useT();
  const f2 = useEditStyles();
  const C = useColors();
  const db = useSQLiteContext();
  const { refresh, purchases } = useAppData();
  // Came off a receipt and its price is still on Spending: it can go with it, for a receipt
  // that wasn't groceries (a meal out scanned as groceries).
  const pricedFrom = item.priceId ? purchases.find((p) => p.uid === item.priceId) : undefined;
  const [date, setDate] = useState(item.expiresAt);
  const [kindPick, setKindPick] = useState<'best-by' | 'use-by'>(item.dateKind === 'use-by' ? 'use-by' : 'best-by');
  const [editing, setEditing] = useState(false);

  async function use(kind: 'half' | 'all') {
    const change = amountAfterUse(item, kind);
    await repo.applyChanges(db, [change]);
    await refresh();
  }
  async function toss() {
    const uid = await repo.removeItem(db, item, 'tossed');
    onTossed(uid);
    await refresh();
  }
  async function del() {
    if (!(await confirm(t('food.fridge.deleteOneTitle', { name: item.name }), t('food.fridge.deleteOneBody'), t('common.delete')))) return;
    await repo.deleteItems(db, [item.id]);
    await refresh();
  }
  async function notGroceries() {
    if (!pricedFrom) return;
    if (!(await confirm(t('food.fridge.notGroceriesTitle', { name: item.name }), t('food.fridge.notGroceriesBody'), t('common.delete')))) return;
    await repo.deleteItems(db, [item.id]);
    await deletePurchase(db, pricedFrom.uid);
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

  const kind = item.dateKind && item.dateKind !== 'estimated' ? KIND_KEY[item.dateKind] : undefined;
  const extra = [
    showPlace ? placeLabel(item.location) : '',
    // Off a receipt we know the day it was bought; otherwise it's the day it was added, shown with its buttons.
    !purchase && (item.priceId || selecting) ? sinceLabel(item) : '',
    item.size ?? '',
    item.brand ?? '',
    item.opened === true ? t('food.state.opened') : item.opened === false ? t('food.state.sealed') : '',
    // An adjusted date (opened, or worked out from a packed-on date) isn't the printed one.
    kind ? (item.expiryEstimated ? t(`food.fromDate.${kind}` as const) : t(`food.printed.${kind}` as const, { date: item.expiresAt })) : '',
    item.useSoon ? t('food.state.useSoon') : '',
    item.notes ?? '',
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card style={picked ? { borderColor: C.primary, borderWidth: 2, backgroundColor: C.primarySoft } : undefined}>
      <Pressable
        onPress={onToggle}
        accessibilityRole={selecting ? 'checkbox' : 'button'}
        aria-checked={selecting ? picked : undefined}
      >
        <Row style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          {selecting && (
            <View style={[f2.box, picked && f2.boxOn]}>{picked ? <Text aria-hidden style={{ color: C.onPrimary, fontSize: 13, fontWeight: '700' }}>✓</Text> : null}</View>
          )}
          <Text style={{ fontSize: 16, color: C.text, flexShrink: 1, flex: 1 }}>
            {purchase ? sinceLabel(item) : item.name} <Text style={{ color: C.muted }}>· {describeAmount(item)}</Text>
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
          {!purchase && !item.priceId && <Muted>{sinceLabel(item)}</Muted>}
          <Row>
            <Chip label={t('food.fridge.edit')} onPress={() => setEditing(true)} />
            <Chip label={t('food.fridge.usedHalf')} onPress={() => use('half')} />
            <Chip label={t('food.fridge.usedIt')} onPress={() => use('all')} />
            <Chip label={t('food.fridge.tossed')} onPress={toss} />
            <Chip label={t('common.delete')} onPress={del} />
            {pricedFrom && <Chip label={t('food.fridge.notGroceries')} onPress={notGroceries} />}
          </Row>
          <Row>
            {item.opened !== true && <Chip label={t('food.fridge.openedIt')} onPress={() => setOpened(true)} />}
            {item.opened === true && <Chip label={t('food.fridge.stillSealed')} onPress={() => setOpened(false)} />}
            <Chip label={item.useSoon ? t('food.fridge.useSoonOn') : t('food.fridge.useSoon')} active={item.useSoon} onPress={toggleSoon} />
          </Row>
          <Row>
            {LOCATIONS.filter((l) => l !== item.location).map((l) => (
              <Chip key={l} label={t(`food.moveTo.${l}` as const)} onPress={() => move(l)} />
            ))}
          </Row>
          <Row>
            <Segmented
              options={[
                { label: t('food.dateKind.bestBy'), value: 'best-by' as const },
                { label: t('food.dateKind.expires'), value: 'use-by' as const },
              ]}
              value={kindPick}
              onChange={setKindPick}
            />
            <Input value={date} onChangeText={setDate} onSubmitEditing={saveDate} placeholder={t('food.fridge.datePlaceholder')} style={{ flex: 1, minWidth: 120 }} />
            <Chip label={t('food.fridge.setDate')} onPress={saveDate} />
          </Row>
        </View>
      )}
    </Card>
  );
}

const useEditStyles = makeStyles((C) => ({
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.primary, borderColor: C.primary },
}));

/** Change anything about an item. */
function EditItem({ item, onDone }: { item: InventoryItem; onDone: () => void }) {
  const { t } = useT();
  const C = useColors();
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
    if (!n) return setError(t('food.fridge.needName'));
    const d = readDate(date);
    if (!d) return setError(t('food.fridge.badDate'));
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
      <Field label={t('food.fridge.name')}>
        <Input value={name} onChangeText={setName} />
      </Field>
      <Row style={{ alignItems: 'flex-end' }}>
        <Field label={t('food.fridge.howMany')}>
          <Input value={count} onChangeText={setCount} keyboardType="number-pad" style={{ width: 70 }} />
        </Field>
        <Segmented
          label={t('food.fridge.lastOne')}
          options={[
            { label: t('food.fridge.full'), value: 'full' as QtyLevel },
            { label: t('food.fridge.half'), value: 'half' as QtyLevel },
            { label: t('food.fridge.aLittle'), value: 'little' as QtyLevel },
          ]}
          value={level}
          onChange={setLevel}
        />
      </Row>
      <Field label={t('food.fridge.category')}>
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
      <Segmented label={t('food.fridge.where')} options={LOCATIONS.map((l) => ({ label: placeLabel(l), value: l }))} value={place} onChange={setPlace} />
      <Segmented
        label={t('food.fridge.opened')}
        options={[
          { label: t('food.fridge.sealedOpt'), value: 'sealed' as const },
          { label: t('food.fridge.openedOpt'), value: 'opened' as const },
          { label: t('food.fridge.notSure'), value: 'unknown' as const },
        ]}
        value={opened}
        onChange={setOpened}
      />
      <Row style={{ alignItems: 'flex-end' }}>
        <Segmented
          label={t('food.fridge.date')}
          options={[
            { label: t('food.dateKind.bestBy'), value: 'best-by' as const },
            { label: t('food.dateKind.expires'), value: 'use-by' as const },
          ]}
          value={kind}
          onChange={setKind}
        />
        <Input value={date} onChangeText={setDate} placeholder={t('food.fridge.datePlaceholder')} style={{ flex: 1, minWidth: 120 }} />
      </Row>
      <Row>
        <Field label={t('food.fridge.brand')} flex>
          <Input value={brand} onChangeText={setBrand} placeholder={t('food.fridge.optional')} />
        </Field>
        <Field label={t('food.fridge.size')} flex>
          <Input value={size} onChangeText={setSize} placeholder={t('food.fridge.sizePlaceholder')} />
        </Field>
      </Row>
      <Field label={t('food.fridge.notes')}>
        <Input value={notes} onChangeText={setNotes} placeholder={t('food.fridge.optional')} />
      </Field>
      {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      <Row>
        <Button label={t('common.save')} onPress={save} />
        <Button label={t('common.cancel')} kind="secondary" onPress={onDone} />
      </Row>
    </View>
  );
}

function Field({ label, children, flex }: { label: string; children: React.ReactNode; flex?: boolean }) {
  const C = useColors();
  return (
    <View style={{ gap: 6, ...(flex ? { flex: 1, minWidth: 140 } : null) }}>
      <Text style={{ fontSize: 12, fontWeight: '600', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5 }}>{label}</Text>
      {children}
    </View>
  );
}
