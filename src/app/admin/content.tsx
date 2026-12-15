// Admin → Content: words and links the app shows everyone, without a new release.
// - An announcement banner on the main tabs (news, a sale, planned maintenance).
// - A note on the Upgrade card (Plan screen).
// - Shop links: switch each kind on or off, and set the affiliate ids (blank = the
//   build's EXPO_PUBLIC_ ids).
// All three are app_settings rows (src/domain/content.ts). The database lets only the
// admin save them and logs each change (0016). Phones pick them up within about 30
// minutes; this phone right away.

import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { getSupabase } from '../../sync/supabase';
import { type AppSettings, parseAppSettings, saveContentSetting, supabaseSettingsRemote } from '../../sync/appSettings';
import { loadSettingRows } from '../../sync/adminControls';
import { AFFILIATE_IDS } from '../../lib/affiliateConfig';
import {
  type Announcement,
  ANNOUNCEMENT_MAX,
  announcementId,
  announcementLive,
  LINK_LABEL_MAX,
  safeLink,
  type ShopLinks,
  shopIdProblem,
  UPGRADE_NOTE_MAX,
  type UpgradeNote,
} from '../../domain/content';
import { day } from '../../domain/adminUsers';
import { AnnouncementView } from '../../components/AnnouncementBanner';
import { AdminPage, Loading, NoteLine, useAction } from '../../components/admin/AdminPage';
import { useLoad } from '../../components/admin/hooks';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from '../../components/ui';

type Action = ReturnType<typeof useAction>;
type Name = 'announcement' | 'upgradeNote' | 'shopLinks';

export default function AdminContent() {
  return (
    <AdminPage
      title="Content"
      intro="Words and links the app shows everyone, changed without a new release. Phones pick up changes within about 30 minutes; this one right away."
    >
      <ContentSections />
    </AdminPage>
  );
}

/** Save one setting for everyone and on this phone; returns the clean value it saved. */
function useSave() {
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  return async function save<K extends Name>(name: K, value: AppSettings[K]): Promise<AppSettings[K]> {
    const sb = getSupabase();
    if (!sb) throw new Error('Admin needs the hosted app (Supabase isn’t set up in this build).');
    const clean = await saveContentSetting(db, supabaseSettingsRemote(sb), name, value);
    await refresh();
    return clean;
  };
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function ContentSections() {
  // Fresh from Supabase, not this phone's 30-minute copy.
  const { data, error, reload } = useLoad(loadSettingRows);
  // Here, not in the cards: they start again after each save, and their result lines stay.
  const bannerAct = useAction();
  const noteAct = useAction();
  const shopAct = useAction();
  if (!data || error) {
    return (
      <Card>
        <Loading error={error} />
      </Card>
    );
  }
  const s = parseAppSettings(data);
  return (
    <>
      {/* Keyed by what's saved, so the boxes start from it again after each save. */}
      <AnnouncementCard key={JSON.stringify(s.announcement)} saved={s.announcement} reload={reload} act={bannerAct} />
      <UpgradeNoteCard key={JSON.stringify(s.upgradeNote)} saved={s.upgradeNote} reload={reload} act={noteAct} />
      <ShopLinksCard key={JSON.stringify(s.shopLinks)} saved={s.shopLinks} reload={reload} act={shopAct} />
      <Card>
        <H2>Not here yet</H2>
        <Muted>
          The app has no featured collection to pick (Collections are each person&apos;s own), and recipe text is in the Recipe bank section. To
          stop online features for maintenance, use AI → Pause, set to “every online feature”, with a banner here to warn people first.
        </Muted>
      </Card>
    </>
  );
}

// ---------- Announcement ----------

const UNTIL_DAYS = [1, 3, 7, 30];

/** The end of a day in this device's time, from "2026-12-24". */
function endOfDay(text: string): string | null | undefined {
  const t = text.trim();
  if (!t) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m) return undefined;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
  return Number.isNaN(d.getTime()) || d.getDate() !== Number(m[3]) ? undefined : d.toISOString();
}

const isoDay = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function AnnouncementCard({ saved, reload, act }: { saved: Announcement; reload: () => void; act: Action }) {
  const C = useColors();
  const save = useSave();
  const [f, setF] = useState({ ...saved, until: isoDay(saved.until) });
  const [now] = useState(() => Date.now());
  const set = (patch: Partial<typeof f>) => setF({ ...f, ...patch });
  const live = announcementLive(saved, now);

  function build(on: boolean): Announcement {
    const message = f.message.trim();
    const messageEs = f.messageEs.trim();
    const until = endOfDay(f.until);
    if (on && !message) throw new Error('Write the message first.');
    if (f.linkUrl.trim() && !safeLink(f.linkUrl)) throw new Error('The link must start with https:// or be a screen in the app, like /my-plan.');
    if (until === undefined) throw new Error('Write the end date as YYYY-MM-DD, or leave it blank.');
    if (on && until && Date.parse(until) <= Date.now()) throw new Error('That end date has passed.');
    const linkUrl = safeLink(f.linkUrl);
    return {
      on,
      id: announcementId(saved, { message, messageEs, linkUrl }, Date.now()),
      message,
      messageEs,
      tone: f.tone,
      linkUrl,
      linkLabel: f.linkLabel.trim(),
      linkLabelEs: f.linkLabelEs.trim(),
      until,
      dismissable: f.dismissable,
    };
  }

  const go = (on: boolean, done: string) =>
    act.run(async () => {
      await save('announcement', build(on));
      reload();
      return done;
    });

  const status = live
    ? `Showing to everyone${saved.until ? ` until ${day(saved.until)}` : ''}`
    : saved.on && saved.until
      ? `Ended ${day(saved.until)}`
      : 'Not showing';

  return (
    <Card>
      <H2>Announcement</H2>
      <Muted>A banner at the top of Tonight, Plan, My Food and List. Use it for news, a sale, or to warn people before maintenance.</Muted>
      <Text style={{ color: live ? C.primary : C.muted, fontSize: 16, fontWeight: '700' }}>{status}</Text>
      <Input value={f.message} onChangeText={(v) => set({ message: v })} placeholder="Message" maxLength={ANNOUNCEMENT_MAX} multiline accessibilityLabel="Message" />
      <Input
        value={f.messageEs}
        onChangeText={(v) => set({ messageEs: v })}
        placeholder="The same in Spanish (optional; blank = the English message)"
        maxLength={ANNOUNCEMENT_MAX}
        multiline
        accessibilityLabel="Message in Spanish"
      />
      <Row>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Look</Text>
        <Chip label="News" active={f.tone === 'info'} onPress={() => set({ tone: 'info' })} />
        <Chip label="Warning" active={f.tone === 'warning'} onPress={() => set({ tone: 'warning' })} />
        <Chip label="People can close it" active={f.dismissable} onPress={() => set({ dismissable: !f.dismissable })} />
      </Row>
      <Input
        value={f.linkUrl}
        onChangeText={(v) => set({ linkUrl: v })}
        placeholder="Link (optional): https://… or a screen like /my-plan"
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel="Link"
      />
      {f.linkUrl.trim() ? (
        <Row>
          <Input value={f.linkLabel} onChangeText={(v) => set({ linkLabel: v })} placeholder="Link words (blank = Learn more)" maxLength={LINK_LABEL_MAX} style={{ flex: 1, minWidth: 180 }} accessibilityLabel="Link words" />
          <Input value={f.linkLabelEs} onChangeText={(v) => set({ linkLabelEs: v })} placeholder="In Spanish (blank = Más información)" maxLength={LINK_LABEL_MAX} style={{ flex: 1, minWidth: 180 }} accessibilityLabel="Link words in Spanish" />
        </Row>
      ) : null}
      <Row>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Show until</Text>
        <Input value={f.until} onChangeText={(v) => set({ until: v })} placeholder="YYYY-MM-DD (blank = until you turn it off)" style={{ flex: 1, minWidth: 200 }} accessibilityLabel="Show until" />
        {UNTIL_DAYS.map((d) => (
          <Chip key={d} label={`${d} day${d === 1 ? '' : 's'}`} onPress={() => set({ until: isoDay(new Date(Date.now() + d * 86_400_000).toISOString()) })} />
        ))}
      </Row>
      {f.message.trim() ? (
        <View style={{ gap: 6 }}>
          <Muted>Preview</Muted>
          <AnnouncementView tone={f.tone} message={f.message.trim()} linkLabel={f.linkUrl.trim() ? f.linkLabel.trim() || 'Learn more' : ''} onClose={f.dismissable ? () => undefined : undefined} closeLabel="Close" />
          {f.messageEs.trim() ? (
            <AnnouncementView tone={f.tone} message={f.messageEs.trim()} linkLabel={f.linkUrl.trim() ? f.linkLabelEs.trim() || f.linkLabel.trim() || 'Más información' : ''} onClose={f.dismissable ? () => undefined : undefined} closeLabel="Cerrar" />
          ) : null}
        </View>
      ) : null}
      <Muted>Someone who closes the banner won&apos;t see it again until you change the message or the link.</Muted>
      <Row>
        <Button label={act.busy ? 'Saving…' : live ? 'Save changes' : 'Show it to everyone'} onPress={() => go(true, 'Saved. Phones show it within about 30 minutes.')} disabled={act.busy} />
        {saved.on ? <Button label="Turn it off" kind="danger" onPress={() => go(false, 'Turned off. Phones hide it within about 30 minutes.')} disabled={act.busy} /> : null}
      </Row>
      <NoteLine note={act.note} />
    </Card>
  );
}

// ---------- Upgrade note ----------

function UpgradeNoteCard({ saved, reload, act }: { saved: UpgradeNote; reload: () => void; act: Action }) {
  const save = useSave();
  const [message, setMessage] = useState(saved.message);
  const [messageEs, setMessageEs] = useState(saved.messageEs);
  const changed = message.trim() !== saved.message || messageEs.trim() !== saved.messageEs;
  const go = (value: UpgradeNote, done: string) =>
    act.run(async () => {
      await save('upgradeNote', value);
      reload();
      return done;
    });
  return (
    <Card>
      <H2>Note on the Upgrade card</H2>
      <Muted>
        One line on the Plan screen&apos;s Upgrade card, under the paid perks: a sale, a promotion code (turn codes on under Billing), or why to
        upgrade. Prices and perks come from Stripe and Plans &amp; limits.
      </Muted>
      <Input value={message} onChangeText={setMessage} placeholder="e.g. Spring sale: 20% off your first year with code SPRING" maxLength={UPGRADE_NOTE_MAX} multiline accessibilityLabel="Upgrade note" />
      <Input value={messageEs} onChangeText={setMessageEs} placeholder="The same in Spanish (optional)" maxLength={UPGRADE_NOTE_MAX} multiline accessibilityLabel="Upgrade note in Spanish" />
      <Row>
        <Button label={act.busy ? 'Saving…' : 'Save'} onPress={() => go({ message: message.trim(), messageEs: messageEs.trim() }, 'Saved.')} disabled={act.busy || !changed} />
        {saved.message || saved.messageEs ? (
          <Button label="Remove the note" kind="secondary" onPress={() => go({ message: '', messageEs: '' }, 'Removed.')} disabled={act.busy} />
        ) : null}
      </Row>
      <NoteLine note={act.note} />
    </Card>
  );
}

// ---------- Shop links ----------

const SWITCHES: { key: 'gear' | 'proteinPowder' | 'walmartGrocery'; label: string; help: string }[] = [
  { key: 'gear', label: 'Gear links', help: '“Get the gear” on recipes (Amazon and Walmart) and the store links in the gear wishlist.' },
  { key: 'proteinPowder', label: 'Protein powder links', help: 'Protein powder options on Amazon under recipes that use it.' },
  { key: 'walmartGrocery', label: 'Walmart grocery links', help: 'One Walmart search per item in Send to… on the shopping list. Instacart stays.' },
];

const buildId = (v: string | undefined) => (v ? `the build’s (${v})` : 'none: links go out untagged');

function ShopLinksCard({ saved, reload, act }: { saved: ShopLinks; reload: () => void; act: Action }) {
  const C = useColors();
  const save = useSave();
  const [f, setF] = useState(saved);
  const set = (patch: Partial<ShopLinks>) => setF({ ...f, ...patch });
  const setWalmart = (patch: Partial<ShopLinks['walmart']>) => set({ walmart: { ...f.walmart, ...patch } });
  const changed = JSON.stringify(f) !== JSON.stringify(saved);
  const buildWalmart = AFFILIATE_IDS.walmart?.publisherId ? `${AFFILIATE_IDS.walmart.publisherId} / ${AFFILIATE_IDS.walmart.adId} / ${AFFILIATE_IDS.walmart.campaignId}` : undefined;

  const go = () =>
    act.run(async () => {
      const problem = shopIdProblem('amazon', f) ?? shopIdProblem('walmart', f);
      if (problem) throw new Error(problem);
      await save('shopLinks', f);
      reload();
      return 'Saved. Phones use it within about 30 minutes.';
    });

  return (
    <Card>
      <H2>Shop links</H2>
      <Muted>Store links in the app, and the affiliate ids they carry. Ids are public (anyone can see them in a link); leave a box blank to use the build&apos;s.</Muted>
      {SWITCHES.map((sw, i) => (
        <View key={sw.key} style={{ gap: 4, paddingTop: 10, borderTopWidth: i ? 1 : 0, borderColor: C.border }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Text style={{ color: C.text, fontSize: 15, fontWeight: '600', flexShrink: 1 }}>{sw.label}</Text>
            <Row>
              <Chip label="On" active={f[sw.key]} onPress={() => set({ [sw.key]: true })} />
              <Chip label="Off" active={!f[sw.key]} onPress={() => set({ [sw.key]: false })} />
            </Row>
          </Row>
          <Muted>{sw.help}</Muted>
        </View>
      ))}
      <View style={{ gap: 6, paddingTop: 10, borderTopWidth: 1, borderColor: C.border }}>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Amazon Associates tracking id</Text>
        <Input value={f.amazonTag} onChangeText={(v) => set({ amazonTag: v })} placeholder="yourname-20" autoCapitalize="none" autoCorrect={false} accessibilityLabel="Amazon tracking id" />
        <Muted>Blank uses {buildId(AFFILIATE_IDS.amazonTag)}.</Muted>
        <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Walmart (Impact) ids</Text>
        <Row>
          <Input value={f.walmart.publisherId} onChangeText={(v) => setWalmart({ publisherId: v })} placeholder="Publisher id" autoCapitalize="none" style={{ flex: 1, minWidth: 140 }} accessibilityLabel="Walmart publisher id" />
          <Input value={f.walmart.adId} onChangeText={(v) => setWalmart({ adId: v })} placeholder="Ad id" autoCapitalize="none" style={{ flex: 1, minWidth: 120 }} accessibilityLabel="Walmart ad id" />
          <Input value={f.walmart.campaignId} onChangeText={(v) => setWalmart({ campaignId: v })} placeholder="Campaign id" autoCapitalize="none" style={{ flex: 1, minWidth: 120 }} accessibilityLabel="Walmart campaign id" />
        </Row>
        <Muted>All three, or none to use {buildId(buildWalmart)}.</Muted>
      </View>
      <Row>
        <Button label={act.busy ? 'Saving…' : 'Save for everyone'} onPress={go} disabled={act.busy || !changed} />
      </Row>
      <NoteLine note={act.note} />
    </Card>
  );
}
