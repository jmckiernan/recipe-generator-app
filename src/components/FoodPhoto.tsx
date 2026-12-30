// Photo of food → My food. One photo per place (fridge, freezer, pantry), each combined
// with what's there or replacing it, all saved together; or groceries on the counter, which
// go where each food usually lives. The rules are in domain/photoStock; My food has the Undo.

import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { aiConfigured, scanFoodPhoto, type Quota } from '../ai/client';
import { compressPhoto } from '../lib/compressPhoto';
import { photoRows } from '../domain/foodReview';
import { describeTotal, foodEntries, placeLabel } from '../domain/inventory';
import { answerFor, askAbout, mergeRows, type PhotoRow, type Same } from '../domain/photoStock';
import { aiRequestsLeft } from '../domain/quota';
import type { Location } from '../domain/types';
import * as repo from '../db/repo';
import { ensurePermission } from '../notifications';
import { useFeatureLocked } from '../sync/usePlan';
import { PaidLock } from './PaidLock';
import { ReviewRowFields } from './FoodReview';
import { Button, Card, Chip, H2, Muted, Row, useColors } from './ui';
import { Segmented } from './layout';
import { useT } from '../i18n/LanguageProvider';

const PLACES: Location[] = ['fridge', 'freezer', 'pantry'];
/** What a photo is of: one place, or groceries that aren't put away yet. */
type Shot = Location | 'groceries';
const SHOTS: Shot[] = [...PLACES, 'groceries'];

export function FoodPhoto() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { items, refresh } = useAppData();
  // Opened from the first-run setup: go back there after adding.
  const fromSetup = useLocalSearchParams<{ from?: string }>().from === 'setup';
  const locked = useFeatureLocked('food_photo');
  const [shot, setShot] = useState<Shot>('fridge');
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [quota, setQuota] = useState<Quota>();
  const [found, setFound] = useState<Partial<Record<Shot, PhotoRow[]>>>({});
  const [replace, setReplace] = useState<Partial<Record<Location, boolean>>>({});
  const photos = useRef(0);

  async function pick(fromCamera: boolean) {
    setError(undefined);
    // No base64 here: the photo is shrunk on the device first, then read.
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
    if (fromCamera && Platform.OS !== 'web') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError(t('food.scan.cameraFood'));
    }
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return;
    setBusy(true);
    try {
      const r = await scanFoodPhoto(await compressPhoto(asset), 'image/jpeg');
      if (r.quota) setQuota(r.quota);
      if (!r.items.length) return setError(t('food.scan.noFood'));
      const n = ++photos.current;
      const rows = photoRows(r.items).map((row) => ({ ...row, key: `${n}-${row.key}`, ...(shot === 'groceries' ? {} : { location: shot }) }));
      setFound((f) => ({ ...f, [shot]: mergeRows(f[shot] ?? [], rows) }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!aiConfigured()) {
    return (
      <Card>
        <H2>{t('food.scan.photoNeedsAi')}</H2>
        <Muted>{t('food.needsAiUrl')}</Muted>
      </Card>
    );
  }
  if (locked) {
    return (
      <Card>
        <PaidLock feature="food_photo" />
      </Card>
    );
  }

  const entries = foodEntries(items);
  const inPlace = (l: Location) => entries.filter((e) => e.items[0].location === l).length;
  const shots = SHOTS.filter((s) => found[s]);
  const keptIn = (s: Shot) => (found[s] ?? []).filter((r) => r.keep && r.name.trim());
  // With nothing ticked there's nothing to replace a place with, so it's left alone.
  const replaced = PLACES.filter((l) => replace[l] && inPlace(l) > 0 && keptIn(l).some((r) => r.location === l));
  const replacedSet = new Set(replaced);
  const rows = shots.flatMap(keptIn);
  const asked = (r: PhotoRow) => askAbout(r, entries, replacedSet);
  const isOpen = (r: PhotoRow) => {
    const e = asked(r);
    return !!e && !answerFor(r, e);
  };
  const unanswered = rows.filter(isOpen).length;

  const change = (s: Shot, to: (r: PhotoRow) => PhotoRow) => setFound((f) => ({ ...f, [s]: (f[s] ?? []).map(to) }));
  const answer = (r: PhotoRow, how: Same): PhotoRow => {
    const e = asked(r);
    return e ? { ...r, same: { entry: e.key, how } } : r;
  };
  const leaveOut = (s: Shot) => setFound(({ [s]: _gone, ...rest }) => rest);

  async function save() {
    if (saving || !rows.length || unanswered) return;
    setSaving(true);
    setError(undefined);
    try {
      await repo.savePhotoFood(db, rows, replaced);
      await refresh();
      ensurePermission().catch(() => {});
      if (fromSetup && router.canGoBack()) router.back();
      else router.replace('/fridge');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const left = aiRequestsLeft(quota);
  const shotLabel = (s: Shot) => (s === 'groceries' ? t('food.photo.groceries') : placeLabel(s));
  return (
    <>
      <Card>
        <Muted>{t('food.scan.photoHint')}</Muted>
        <Segmented label={t('food.photo.which')} options={SHOTS.map((s) => ({ label: shotLabel(s), value: s }))} value={shot} onChange={(s) => !busy && setShot(s)} />
        <Muted>{shot === 'groceries' ? t('food.photo.groceriesHint') : t('food.photo.placeHint')}</Muted>
        <Row>
          <View style={{ flex: 1 }}>
            <Button label={t('food.takePhoto')} onPress={() => pick(true)} disabled={busy || saving} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('food.fromPhotos')} kind="secondary" onPress={() => pick(false)} disabled={busy || saving} />
          </View>
        </Row>
        {busy && (
          <Row>
            <ActivityIndicator color={C.primary} />
            <Muted>{t('food.scan.looking')}</Muted>
          </Row>
        )}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
        {left && !error && <Muted>{left}</Muted>}
      </Card>
      {shots.map((s) => {
        const list = found[s] ?? [];
        const there = s === 'groceries' ? 0 : inPlace(s);
        const replacing = s !== 'groceries' && !!replace[s] && there > 0;
        const matches = list.filter(asked);
        return (
          <Card key={s}>
            <H2>{shotLabel(s)}</H2>
            {s !== 'groceries' && there > 0 && (
              <>
                <View accessibilityLabel={t('food.photo.howTo', { place: placeLabel(s) })} role="group">
                  <Segmented
                    options={[
                      { label: t('food.photo.combine'), value: false },
                      { label: t('food.photo.replace'), value: true },
                    ]}
                    value={replacing}
                    onChange={(v) => setReplace((m) => ({ ...m, [s]: v }))}
                  />
                </View>
                <Muted>{replacing ? t('food.photo.replaceHint', { count: there }) : t('food.photo.combineHint')}</Muted>
              </>
            )}
            <Muted>{t('food.scan.reviewHint')}</Muted>
            {matches.length > 1 && (
              <Row>
                <Muted>{t('food.photo.allSame')}</Muted>
                <Chip label={t('food.photo.add')} onPress={() => change(s, (r) => answer(r, 'add'))} />
                <Chip label={t('food.photo.replaceOne')} onPress={() => change(s, (r) => answer(r, 'replace'))} />
              </Row>
            )}
            {list.map((r) => {
              const e = asked(r);
              const how = e && answerFor(r, e);
              return (
                <ReviewRowFields key={r.key} row={r} onChange={(patch) => change(s, (x) => (x.key === r.key ? { ...x, ...patch } : x))}>
                  {e && (
                    <View role="group" accessibilityLabel={r.name} style={{ gap: 6 }}>
                      <Text style={{ color: C.text }}>{t('food.photo.already', { name: e.name, amount: describeTotal(e.items) })}</Text>
                      <Row>
                        {(['add', 'replace'] as const).map((h) => (
                          <Chip
                            key={h}
                            label={t(h === 'add' ? 'food.photo.add' : 'food.photo.replaceOne')}
                            active={how === h}
                            onPress={() => change(s, (x) => (x.key === r.key ? answer(x, h) : x))}
                          />
                        ))}
                      </Row>
                    </View>
                  )}
                </ReviewRowFields>
              );
            })}
            <Button label={t('food.photo.remove')} kind="secondary" onPress={() => leaveOut(s)} disabled={saving} />
          </Card>
        );
      })}
      {shots.length > 0 && (
        <Card>
          {unanswered > 0 && <Text style={{ color: C.text }}>{t('food.photo.unanswered', { count: unanswered })}</Text>}
          <Button label={saving ? t('food.photo.saving') : t('food.photo.save')} onPress={save} disabled={!rows.length || unanswered > 0 || saving || busy} />
          <Muted>{t('food.review.expiryNote')}</Muted>
          {items.length > 0 && <Muted>{t('food.photo.datesKept')}</Muted>}
        </Card>
      )}
    </>
  );
}
