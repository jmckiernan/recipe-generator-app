// Scan groceries in: barcode (camera + Open Food Facts), receipt photo or screenshots of an
// online order (Claude reads them, prices too), or a photo of the fridge, pantry or a
// grocery haul (Claude lists the food it sees).
// A scanned product also shows the store meals that use it.

import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from '../db/context';
import { useAppData } from '../state';
import { lookupBarcode, productPlace, type Product } from '../domain/barcode';
import { categorize, estimateExpiry, toISODate } from '../domain/shelfLife';
import type { Location } from '../domain/types';
import { aiConfigured, MAX_ORDER_SCREENSHOTS, scanFoodPhoto, scanOrder, scanReceipt, type Quota, type ReadReceipt, type ReceiptItem } from '../ai/client';
import { addReceipt } from '../db/prices';
import { cleanPrice, formatMoney, HOME_CURRENCY } from '../domain/prices';
import { STORE_MEALS, storeForBrand, storeName } from '../data/storeMeals';
import { mealsUsing } from '../domain/storeMeals';
import { shrinkForUpload } from '../lib/shrinkImage';
import { compressPhoto } from '../lib/compressPhoto';
import { photoRows, type ReviewRow } from '../domain/foodReview';
import { aiRequestsLeft } from '../domain/quota';
import { FoodReview } from '../components/FoodReview';
import { MealOutReview } from '../components/MealOutReview';
import type { MealSource } from '../domain/mealsOut';
import { PaidLock } from '../components/PaidLock';
import { useFeatureHidden, useFeatureLocked } from '../sync/usePlan';
import * as repo from '../db/repo';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Page } from '../components/layout';
import { placeWord } from '../domain/inventory';
import { useT } from '../i18n/LanguageProvider';

type Mode = 'barcode' | Reading | 'photo';
const MODES: Mode[] = ['barcode', 'receipt', 'order', 'photo'];

export default function Scan() {
  const { t } = useT();
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(MODES.find((m) => m === params.mode) ?? 'barcode');
  return (
    <Page title={t('food.scan.title')} subtitle={t('food.scan.subtitle')} maxWidth={820}>
      <Row>
        <Chip label={t('food.scan.barcode')} active={mode === 'barcode'} onPress={() => setMode('barcode')} />
        <Chip label={t('food.scan.receipt')} active={mode === 'receipt'} onPress={() => setMode('receipt')} />
        <Chip label={t('food.scan.order')} active={mode === 'order'} onPress={() => setMode('order')} />
        <Chip label={t('food.scan.photo')} active={mode === 'photo'} onPress={() => setMode('photo')} />
      </Row>
      {mode === 'barcode' ? <BarcodeScan /> : mode === 'photo' ? <FoodPhotoScan /> : <ReceiptScan key={mode} kind={mode} />}
    </Page>
  );
}

// ---------- Barcode ----------

function BarcodeScan() {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [permission, requestPermission] = useCameraPermissions();
  const [code, setCode] = useState('');
  const [product, setProduct] = useState<Product | null>();
  const [name, setName] = useState('');
  const [loc, setLoc] = useState<Location>('fridge');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [added, setAdded] = useState<string[]>([]);
  const lastScan = useRef<string>('');

  async function lookup(barcode: string) {
    if (busy || !barcode) return;
    setBusy(true);
    setError(undefined);
    try {
      const p = await lookupBarcode(barcode);
      setProduct(p);
      if (p) {
        setName(p.name);
        setLoc(productPlace(p));
      } else {
        setName('');
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function add() {
    const n = name.trim().toLowerCase();
    if (!n) return;
    await repo.addItem(db, { name: n, category: product?.category ?? categorize(n), location: loc, brand: product?.brand });
    await refresh();
    setAdded((a) => [n, ...a]);
    setProduct(undefined);
    setName('');
    setCode('');
    lastScan.current = '';
  }

  const canUseCamera = Platform.OS !== 'web';

  return (
    <>
      {canUseCamera && !permission?.granted && (
        <Card>
          <Muted>{t('food.scan.needCamera')}</Muted>
          <Button label={t('food.scan.allowCamera')} onPress={requestPermission} />
        </Card>
      )}
      {canUseCamera && permission?.granted && product === undefined && (
        <View style={{ height: 260, borderRadius: 14, overflow: 'hidden', backgroundColor: C.media }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e'] }}
            onBarcodeScanned={({ data }) => {
              if (data === lastScan.current) return;
              lastScan.current = data;
              setCode(data);
              lookup(data);
            }}
          />
        </View>
      )}
      <Card>
        <Muted>{canUseCamera ? t('food.scan.pointOrType') : t('food.scan.typeNumber')}</Muted>
        <Row>
          <Input value={code} onChangeText={setCode} placeholder={t('food.scan.codePlaceholder')} keyboardType="number-pad" style={{ flex: 1 }} />
          <Chip label={t('food.scan.lookUp')} onPress={() => lookup(code.trim())} />
        </Row>
        {busy && <ActivityIndicator color={C.primary} />}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
      </Card>

      {product === null && (
        <Card>
          <H2>{t('food.scan.notFound')}</H2>
          <Muted>{t('food.scan.typeWhat')}</Muted>
          <Input value={name} onChangeText={setName} placeholder={t('food.scan.namePlaceholder')} />
          <Button label={t('food.addToFood')} onPress={add} disabled={!name.trim()} />
        </Card>
      )}
      {product && (
        <Card>
          <H2>{product.displayName}</H2>
          {product.brand && <Muted>{product.brand}</Muted>}
          {product.per100g?.kcal !== undefined && (
            <Muted>
              {t('food.scan.per100', {
                kcal: product.per100g.kcal,
                protein: product.per100g.protein ?? '?',
                carbs: product.per100g.carbs ?? '?',
                fat: product.per100g.fat ?? '?',
              })}
            </Muted>
          )}
          <Muted>{t('food.scan.saveAs')}</Muted>
          <Input value={name} onChangeText={setName} />
          <Row>
            {(['fridge', 'freezer', 'pantry'] as Location[]).map((l) => (
              <Chip key={l} label={placeWord(l)} active={loc === l} onPress={() => setLoc(l)} />
            ))}
          </Row>
          <Muted>{t('food.scan.keepsUntil', { date: estimateExpiry(product.category, loc, toISODate(new Date())) })}</Muted>
          <Row>
            <View style={{ flex: 1 }}>
              <Button label={t('food.addToFood')} onPress={add} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label={t('food.scan.scanAnother')}
                kind="secondary"
                onPress={() => {
                  setProduct(undefined);
                  lastScan.current = '';
                }}
              />
            </View>
          </Row>
        </Card>
      )}
      {product && <MealsWithProduct product={product} />}
      {added.length > 0 && <Text style={{ color: C.primary }}>{t('food.added', { names: added.join(', ') })}</Text>}
      <Muted>{t('food.scan.credit')}</Muted>
    </>
  );
}

/** Store meals that use the scanned product, its own store's first: Trader Joe's pesto → Pesto pasta. */
function MealsWithProduct({ product }: { product: Product }) {
  const { t } = useT();
  const C = useColors();
  const { planningProfile } = useAppData();
  const store = storeForBrand(product.brand ?? product.displayName);
  const meals = mealsUsing([product.name, product.displayName], STORE_MEALS, { store, allergies: planningProfile.allergies, limit: 4 });
  if (!meals.length) return null;
  return (
    <Card>
      <H2>{t('food.scan.easyDinners')}</H2>
      {store && <Muted>{t('food.scan.looksLike', { store: storeName(store) })}</Muted>}
      {meals.map((r) => (
        <Pressable
          key={r.id}
          accessibilityRole="link"
          onPress={() => router.push({ pathname: '/recipe/[id]', params: { id: r.id } })}
          style={{ paddingVertical: 4 }}
        >
          <Text style={{ fontSize: 15, color: C.text }}>
            <Text style={{ fontWeight: '600' }}>{r.title}</Text>
            <Text style={{ color: C.muted }}>
              {' '}
              · {r.store ? storeName(r.store) : ''} · {t('common.minutes', { count: r.minutes })}
            </Text>
          </Text>
        </Pressable>
      ))}
    </Card>
  );
}

// ---------- Receipt, or screenshots of an online order ----------

type Reading = 'receipt' | 'order';

/**
 * A paper receipt (one photo) or an online order (up to six screenshots of it): Claude
 * lists the food and what each line cost, and you check the list before it's added.
 */
function ReceiptScan({ kind }: { kind: Reading }) {
  const { t } = useT();
  const C = useColors();
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const locked = useFeatureLocked('receipt_scan');
  const spendingHidden = useFeatureHidden('spending');
  const order = kind === 'order';
  const [busy, setBusy] = useState(false);
  // How many foods the last save added: the screen then says so, with the way to Spending.
  const [saved, setSaved] = useState<number>();
  const [error, setError] = useState<string>();
  const [note, setNote] = useState<string>();
  const [store, setStore] = useState('');
  const [receipt, setReceipt] = useState<{ date?: string; currency?: string }>({});
  // Each line's price as typed: what the AI read, which you can fix (a misread) or clear.
  const [items, setItems] = useState<(ReceiptItem & { keep: boolean; priceText: string })[]>([]);
  // Restaurant receipts (and delivery orders from one) go to Eating out, not My food.
  const eatingOutHidden = useFeatureHidden('eating_out');
  const [reading, setReading] = useState<{ read: ReadReceipt; source: MealSource }>();
  // What it's saved as: undefined asks when the AI wasn't sure.
  const [as, setAs] = useState<'grocery' | 'restaurant'>();
  const [mealSaved, setMealSaved] = useState<{ place: string; total: number }>();

  /** Read it, then show the list (groceries) or the meal (eating out) to check. */
  async function read(go: () => Promise<ReadReceipt>, source: MealSource) {
    setBusy(true);
    setReading(undefined);
    setAs(undefined);
    try {
      const r = await go();
      setStore(r.store);
      setReceipt({ date: r.date, currency: r.currency });
      setItems(r.items.map((i) => ({ ...i, keep: true, priceText: i.price ? i.price.toFixed(2) : '' })));
      setReading({ read: r, source });
      const kind = eatingOutHidden ? 'grocery' : r.sure ? r.kind : undefined;
      setAs(kind);
      if (kind === 'grocery' && !r.items.length) setError(order ? t('food.scan.noOrderFood') : t('food.scan.noReceiptFood'));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  /**
   * A paper receipt: one photo. From the library, up to six screenshots of an emailed or
   * texted receipt (one long receipt in parts), read together.
   */
  async function pick(fromCamera: boolean) {
    setError(undefined);
    setNote(undefined);
    if (fromCamera && Platform.OS !== 'web') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError(t('food.scan.cameraReceipt'));
    }
    const res = fromCamera
      ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], base64: true, quality: 0.6 })
      : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images'],
          allowsMultipleSelection: true,
          selectionLimit: MAX_ORDER_SCREENSHOTS,
          orderedSelection: true,
          base64: true,
          quality: 0.6,
        });
    const assets = res.canceled ? [] : res.assets;
    if (!assets.length) return;
    if (assets.length > 1) {
      if (assets.length > MAX_ORDER_SCREENSHOTS) setNote(t('food.scan.firstScreenshots', { max: MAX_ORDER_SCREENSHOTS }));
      return read(async () => {
        const images = [];
        for (const a of assets.slice(0, MAX_ORDER_SCREENSHOTS)) {
          images.push({ imageBase64: await compressPhoto(a, 1600, 0.8), mediaType: 'image/jpeg' as const });
        }
        return scanReceipt(images);
      }, 'screenshot');
    }
    const asset = assets[0];
    await read(async () => {
      let base64 = asset.base64 ?? '';
      let mediaType: 'image/jpeg' | 'image/png' | 'image/webp' =
        asset.mimeType === 'image/png' ? 'image/png' : asset.mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
      if (Platform.OS === 'web') {
        // Browsers hand back the full-size photo; shrink it before upload.
        base64 = await shrinkForUpload(asset.uri);
        mediaType = 'image/jpeg';
      }
      if (!base64) throw new Error(t('food.couldNotReadPhoto'));
      return scanReceipt([{ imageBase64: base64, mediaType }]);
    }, fromCamera ? 'receipt' : 'screenshot');
  }

  /** Several screenshots at once, in the order they were picked; each is shrunk before upload. */
  async function pickScreenshots() {
    setError(undefined);
    setNote(undefined);
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: MAX_ORDER_SCREENSHOTS,
      orderedSelection: true,
      quality: 1,
    });
    const assets = res.canceled ? [] : res.assets;
    if (!assets.length) return;
    // The web's file picker has no limit: read the first six and say so.
    if (assets.length > MAX_ORDER_SCREENSHOTS) setNote(t('food.scan.firstScreenshots', { max: MAX_ORDER_SCREENSHOTS }));
    await read(async () => {
      const images = [];
      for (const a of assets.slice(0, MAX_ORDER_SCREENSHOTS)) {
        images.push({ imageBase64: await compressPhoto(a, 1600, 0.8), mediaType: 'image/jpeg' as const });
      }
      return scanOrder(images);
    }, 'order');
  }

  function clear() {
    setItems([]);
    setStore('');
    setReceipt({});
    setNote(undefined);
    setError(undefined);
    setReading(undefined);
    setAs(undefined);
  }

  /** Switch what it's saved as (the AI guessed wrong, or wasn't sure). */
  function saveAs(kind: 'grocery' | 'restaurant') {
    setAs(kind);
    setError(kind === 'grocery' && !items.length ? (order ? t('food.scan.noOrderFood') : t('food.scan.noReceiptFood')) : undefined);
  }

  async function addAll() {
    const keep = adding;
    await addReceipt(db, {
      store,
      date: receipt.date,
      currency: receipt.currency,
      lines: keep.map(({ name, count, weightLb, brand, size, priceText }) => ({ name, count, weightLb, brand, size, price: cleanPrice(priceText) })),
    });
    await refresh();
    // Stay here: what was paid is now on the Spending page, and this is where people look for it.
    clear();
    setSaved(keep.length);
  }

  const setPrice = (idx: number, priceText: string) => setItems(items.map((x, j) => (j === idx ? { ...x, priceText } : x)));
  const setName = (idx: number, name: string) => setItems(items.map((x, j) => (j === idx ? { ...x, name } : x)));
  // A line whose name was cleared isn't added (there'd be nothing to call it).
  const adding = items.filter((i) => i.keep && i.name.trim());
  const otherCurrency = !!receipt.currency && receipt.currency !== HOME_CURRENCY;
  const total = adding.reduce((sum, i) => sum + (cleanPrice(i.priceText) ?? 0), 0);

  if (!aiConfigured()) {
    return (
      <Card>
        <H2>{order ? t('food.scan.orderNeedsAi') : t('food.scan.receiptNeedsAi')}</H2>
        <Muted>{t('food.needsAiUrl')}</Muted>
      </Card>
    );
  }
  if (locked) {
    return (
      <Card>
        <PaidLock feature="receipt_scan" />
      </Card>
    );
  }

  if (mealSaved) {
    return (
      <Card>
        <View accessibilityLiveRegion="polite">
          <H2>{t('food.scan.meal.saved', { place: mealSaved.place, amount: formatMoney(mealSaved.total) })}</H2>
        </View>
        <Muted>{t('food.scan.meal.savedHint')}</Muted>
        <Row>
          <View style={{ flex: 1 }}>
            <Button label={t('food.report.seeSpending')} onPress={() => router.dismissTo('/spending')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('food.scan.scanAnother')} kind="secondary" onPress={() => setMealSaved(undefined)} />
          </View>
        </Row>
      </Card>
    );
  }

  if (saved !== undefined) {
    return (
      <Card>
        <View accessibilityLiveRegion="polite">
          <H2>{t('food.list.movedToFood', { count: saved })}</H2>
        </View>
        {!spendingHidden && (
          <>
            <Muted>{t('food.scan.pricesSaved')}</Muted>
            {/* Back to Spending when you came from it (its Scan a receipt / Read an online order), else in place of Scan. */}
            <Pressable onPress={() => router.dismissTo('/spending')} accessibilityRole="link">
              <Text style={{ color: C.primary, fontWeight: '600' }}>{`${t('food.report.seeSpending')} ›`}</Text>
            </Pressable>
          </>
        )}
        <Row>
          <View style={{ flex: 1 }}>
            <Button label={t('library.cookWith.goToFood')} onPress={() => router.replace('/fridge')} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('food.scan.scanAnother')} kind="secondary" onPress={() => setSaved(undefined)} />
          </View>
        </Row>
      </Card>
    );
  }

  return (
    <>
      <Card>
        {order ? (
          <>
            <Muted>{t('food.scan.orderHint', { max: MAX_ORDER_SCREENSHOTS })}</Muted>
            <Button label={t('food.scan.pickScreenshots')} onPress={pickScreenshots} disabled={busy} />
          </>
        ) : (
          <>
            <Muted>{t('food.scan.layFlat', { max: MAX_ORDER_SCREENSHOTS })}</Muted>
            <Row>
              <View style={{ flex: 1 }}>
                <Button label={t('food.takePhoto')} onPress={() => pick(true)} disabled={busy} />
              </View>
              <View style={{ flex: 1 }}>
                <Button label={t('food.fromPhotos')} kind="secondary" onPress={() => pick(false)} disabled={busy} />
              </View>
            </Row>
          </>
        )}
        {busy && (
          <Row>
            <ActivityIndicator color={C.primary} />
            <Muted>{order ? t('food.scan.readingOrder') : t('food.scan.readingReceipt')}</Muted>
          </Row>
        )}
        {note && <Muted>{note}</Muted>}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
      </Card>
      {reading && !as && (
        <Card>
          <H2>{t('food.scan.meal.ask')}</H2>
          <Muted>{t('food.scan.meal.askHint', { place: reading.read.place || store || t('food.scan.meal.aRestaurant') })}</Muted>
          <Row>
            <View style={{ flex: 1 }}>
              <Button label={t('food.scan.meal.groceries')} kind="secondary" onPress={() => saveAs('grocery')} />
            </View>
            <View style={{ flex: 1 }}>
              <Button label={t('food.scan.meal.eatingOut')} kind="secondary" onPress={() => saveAs('restaurant')} />
            </View>
          </Row>
        </Card>
      )}
      {reading && as === 'restaurant' && (
        <MealOutReview
          read={reading.read}
          items={reading.read.items}
          source={reading.source}
          onSaved={(place, total) => {
            clear();
            setMealSaved({ place, total });
          }}
          onGroceries={() => saveAs('grocery')}
        />
      )}
      {as === 'grocery' && items.length > 0 && (
        <Card>
          <H2>{store ? t('food.scan.fromStore', { store }) : order ? t('food.scan.foundInOrder') : t('food.scan.foundOnReceipt')}</H2>
          <Muted>{t('food.scan.untickReceipt')}</Muted>
          {items.map((i, idx) => (
            // Keyed by position, not name: the name is editable, and a changing key would drop focus mid-typing.
            <View key={idx} style={{ flexDirection: 'row', gap: 10, alignItems: 'center', opacity: i.keep ? 1 : 0.55 }}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityLabel={t('food.review.keep', { name: i.name })}
                aria-checked={i.keep}
                onPress={() => setItems(items.map((x, j) => (j === idx ? { ...x, keep: !x.keep } : x)))}
                hitSlop={8}
                style={{ paddingVertical: 3 }}
              >
                <Text aria-hidden style={{ fontSize: 20, color: i.keep ? C.primary : C.border }}>{i.keep ? '☑' : '☐'}</Text>
              </Pressable>
              {/* The name is what you're adding: fix it when the receipt only gave a brand (TILLAMOOK → ice cream). */}
              <Input
                value={i.name}
                onChangeText={(v) => setName(idx, v)}
                accessibilityLabel={t('food.review.foodName')}
                style={{ flex: 1, minWidth: 0 }}
              />
              {(i.count > 1 || !!i.weightLb) && (
                <Text style={{ color: C.muted }}>
                  {i.count > 1 ? `×${i.count}` : ''}
                  {i.weightLb ? `${i.count > 1 ? ' · ' : ''}${t('food.scan.pounds', { lb: i.weightLb })}` : ''}
                </Text>
              )}
              <Input
                value={i.priceText}
                onChangeText={(v) => setPrice(idx, v)}
                placeholder={t('food.scan.pricePlaceholder')}
                keyboardType="decimal-pad"
                accessibilityLabel={t('food.scan.priceOf', { name: i.name })}
                style={{ width: 84, textAlign: 'right' }}
              />
            </View>
          ))}
          {total > 0 && !otherCurrency && <Muted>{t('food.scan.receiptTotal', { amount: formatMoney(total) })}</Muted>}
          <Muted>
            {otherCurrency
              ? t('food.scan.otherCurrency', { currency: receipt.currency! })
              : order
                ? t('food.scan.orderPricesHint')
                : t('food.scan.pricesHint')}
          </Muted>
          <Button label={t('food.addCount', { count: adding.length })} onPress={addAll} disabled={!adding.length} />
          {!eatingOutHidden && (
            <Pressable onPress={() => saveAs('restaurant')} accessibilityRole="button">
              <Text style={{ color: C.primary, fontWeight: '600' }}>{t('food.scan.meal.isMealOut')}</Text>
            </Pressable>
          )}
        </Card>
      )}
    </>
  );
}

// ---------- Photo of food (fridge shelf, pantry, grocery haul) ----------

function FoodPhotoScan() {
  const { t } = useT();
  // Opened from the first-run setup: go back there after adding.
  const C = useColors();
  const fromSetup = useLocalSearchParams<{ from?: string }>().from === 'setup';
  const locked = useFeatureLocked('food_photo');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [rows, setRows] = useState<ReviewRow[]>();
  const [quota, setQuota] = useState<Quota>();
  const [round, setRound] = useState(0);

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
    setRows(undefined);
    try {
      const base64 = await compressPhoto(asset);
      const r = await scanFoodPhoto(base64, 'image/jpeg');
      if (r.quota) setQuota(r.quota);
      if (!r.items.length) setError(t('food.scan.noFood'));
      else {
        setRows(photoRows(r.items));
        setRound((n) => n + 1);
      }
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

  const left = aiRequestsLeft(quota);
  return (
    <>
      <Card>
        <Muted>{t('food.scan.photoHint')}</Muted>
        <Row>
          <View style={{ flex: 1 }}>
            <Button label={t('food.takePhoto')} onPress={() => pick(true)} disabled={busy} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label={t('food.fromPhotos')} kind="secondary" onPress={() => pick(false)} disabled={busy} />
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
      {rows && (
        <FoodReview
          key={round}
          title={t('food.scan.reviewTitle')}
          hint={t('food.scan.reviewHint')}
          rows={rows}
          onAdded={() => (fromSetup && router.canGoBack() ? router.back() : router.replace('/fridge'))}
          onCancel={() => setRows(undefined)}
        />
      )}
    </>
  );
}
