// Scan groceries in: barcode (camera + Open Food Facts), receipt photo (Claude reads it),
// or a photo of the fridge, pantry or a grocery haul (Claude lists the food it sees).
// A scanned product also shows the store meals that use it.

import { useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../state';
import { lookupBarcode, type Product } from '../domain/barcode';
import { categorize, defaultLocation, estimateExpiry, toISODate } from '../domain/shelfLife';
import type { Location } from '../domain/types';
import { aiConfigured, scanFoodPhoto, scanReceipt, type Quota } from '../ai/client';
import { STORE_MEALS, storeForBrand, storeName } from '../data/storeMeals';
import { mealsUsing } from '../domain/storeMeals';
import { shrinkForUpload } from '../lib/shrinkImage';
import { compressPhoto } from '../lib/compressPhoto';
import { photoRows, type ReviewRow } from '../domain/foodReview';
import { aiRequestsLeft } from '../domain/quota';
import { FoodReview } from '../components/FoodReview';
import * as repo from '../db/repo';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../components/ui';
import { Page } from '../components/layout';

type Mode = 'barcode' | 'receipt' | 'photo';

export default function Scan() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const [mode, setMode] = useState<Mode>(params.mode === 'photo' || params.mode === 'receipt' ? params.mode : 'barcode');
  return (
    <Page title="Scan groceries" subtitle="Add food by barcode, a photo of your receipt, or a photo of the food itself." maxWidth={820}>
      <Row>
        <Chip label="Barcode" active={mode === 'barcode'} onPress={() => setMode('barcode')} />
        <Chip label="Receipt" active={mode === 'receipt'} onPress={() => setMode('receipt')} />
        <Chip label="Photo of food" active={mode === 'photo'} onPress={() => setMode('photo')} />
      </Row>
      {mode === 'barcode' ? <BarcodeScan /> : mode === 'receipt' ? <ReceiptScan /> : <FoodPhotoScan />}
    </Page>
  );
}

// ---------- Barcode ----------

function BarcodeScan() {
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
        setLoc(defaultLocation(p.category));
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
          <Muted>FridgeChef needs the camera to scan barcodes.</Muted>
          <Button label="Allow camera" onPress={requestPermission} />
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
        <Muted>{canUseCamera ? 'Point at the barcode, or type the number:' : 'Type the barcode number:'}</Muted>
        <Row>
          <Input value={code} onChangeText={setCode} placeholder="e.g. 0041190468836" keyboardType="number-pad" style={{ flex: 1 }} />
          <Chip label="Look up" onPress={() => lookup(code.trim())} />
        </Row>
        {busy && <ActivityIndicator color={C.primary} />}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
      </Card>

      {product === null && (
        <Card>
          <H2>Not in the database</H2>
          <Muted>Type what it is and we&apos;ll add it.</Muted>
          <Input value={name} onChangeText={setName} placeholder="e.g. greek yogurt" />
          <Button label="Add to My Food" onPress={add} disabled={!name.trim()} />
        </Card>
      )}
      {product && (
        <Card>
          <H2>{product.displayName}</H2>
          {product.brand && <Muted>{product.brand}</Muted>}
          {product.per100g?.kcal !== undefined && (
            <Muted>
              Per 100 g: {product.per100g.kcal} kcal · {product.per100g.protein ?? '?'} g protein · {product.per100g.carbs ?? '?'} g carbs ·{' '}
              {product.per100g.fat ?? '?'} g fat
            </Muted>
          )}
          <Muted>Save it as (short names match recipes best):</Muted>
          <Input value={name} onChangeText={setName} />
          <Row>
            {(['fridge', 'freezer', 'pantry'] as Location[]).map((l) => (
              <Chip key={l} label={l} active={loc === l} onPress={() => setLoc(l)} />
            ))}
          </Row>
          <Muted>
            Estimated to keep until ~{estimateExpiry(product.category, loc, toISODate(new Date()))}
          </Muted>
          <Row>
            <View style={{ flex: 1 }}>
              <Button label="Add to My Food" onPress={add} />
            </View>
            <View style={{ flex: 1 }}>
              <Button
                label="Scan another"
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
      {added.length > 0 && <Text style={{ color: C.primary }}>Added: {added.join(', ')}</Text>}
      <Muted>Product data from Open Food Facts, a free, community-built food database.</Muted>
    </>
  );
}

/** Store meals that use the scanned product, its own store's first: Trader Joe's pesto → Pesto pasta. */
function MealsWithProduct({ product }: { product: Product }) {
  const C = useColors();
  const { planningProfile } = useAppData();
  const store = storeForBrand(product.brand ?? product.displayName);
  const meals = mealsUsing([product.name, product.displayName], STORE_MEALS, { store, allergies: planningProfile.allergies, limit: 4 });
  if (!meals.length) return null;
  return (
    <Card>
      <H2>Easy dinners with this</H2>
      {store && <Muted>Looks like a {storeName(store)} product.</Muted>}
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
              · {r.store ? storeName(r.store) : ''} · {r.minutes} min
            </Text>
          </Text>
        </Pressable>
      ))}
    </Card>
  );
}

// ---------- Receipt ----------

function ReceiptScan() {
  const C = useColors();
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [store, setStore] = useState('');
  const [items, setItems] = useState<{ name: string; count: number; keep: boolean }[]>([]);

  async function pick(fromCamera: boolean) {
    setError(undefined);
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], base64: true, quality: 0.6 };
    if (fromCamera && Platform.OS !== 'web') {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return setError('Camera permission is needed to photograph a receipt.');
    }
    const res = fromCamera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    const asset = res.canceled ? undefined : res.assets[0];
    if (!asset) return;
    setBusy(true);
    try {
      let base64 = asset.base64 ?? '';
      let mediaType: 'image/jpeg' | 'image/png' | 'image/webp' =
        asset.mimeType === 'image/png' ? 'image/png' : asset.mimeType === 'image/webp' ? 'image/webp' : 'image/jpeg';
      if (Platform.OS === 'web') {
        // Browsers hand back the full-size photo; shrink it before upload.
        base64 = await shrinkForUpload(asset.uri);
        mediaType = 'image/jpeg';
      }
      if (!base64) throw new Error('Could not read the photo.');
      const r = await scanReceipt(base64, mediaType);
      setStore(r.store);
      setItems(r.items.map((i) => ({ ...i, keep: true })));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function addAll() {
    const keep = items.filter((i) => i.keep);
    for (const i of keep) await repo.addItem(db, { name: i.name, count: i.count });
    await refresh();
    router.replace('/fridge');
  }

  if (!aiConfigured()) {
    return (
      <Card>
        <H2>Receipt scanning needs the AI server</H2>
        <Muted>Set EXPO_PUBLIC_AI_URL (see the README). Barcode scanning works without it.</Muted>
      </Card>
    );
  }

  return (
    <>
      <Card>
        <Muted>Lay the receipt flat in good light. Long receipts: photograph the food section.</Muted>
        <Row>
          <View style={{ flex: 1 }}>
            <Button label="Take photo" onPress={() => pick(true)} disabled={busy} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="From photos" kind="secondary" onPress={() => pick(false)} disabled={busy} />
          </View>
        </Row>
        {busy && (
          <Row>
            <ActivityIndicator color={C.primary} />
            <Muted>Reading your receipt…</Muted>
          </Row>
        )}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
      </Card>
      {items.length > 0 && (
        <Card>
          <H2>{store ? `From ${store}` : 'Found on your receipt'}</H2>
          <Muted>Untick anything that isn&apos;t food you&apos;re keeping.</Muted>
          {items.map((i, idx) => (
            <Pressable
              key={`${i.name}-${idx}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: i.keep }}
              onPress={() => setItems(items.map((x, j) => (j === idx ? { ...x, keep: !x.keep } : x)))}
              style={{ flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 3 }}
            >
              <Text style={{ fontSize: 20, color: i.keep ? C.primary : C.border }}>{i.keep ? '☑' : '☐'}</Text>
              <Text style={{ fontSize: 16, color: C.text }}>
                {i.name}
                {i.count > 1 ? ` ×${i.count}` : ''}
              </Text>
            </Pressable>
          ))}
          <Button label={`Add ${items.filter((i) => i.keep).length} to My Food`} onPress={addAll} />
        </Card>
      )}
    </>
  );
}

// ---------- Photo of food (fridge shelf, pantry, grocery haul) ----------

function FoodPhotoScan() {
  // Opened from the first-run setup: go back there after adding.
  const C = useColors();
  const fromSetup = useLocalSearchParams<{ from?: string }>().from === 'setup';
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
      if (!perm.granted) return setError('Camera permission is needed to photograph your food.');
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
      if (!r.items.length) setError('Couldn’t make out any food in that photo. Try closer, with the light on.');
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
        <H2>Photo of food needs the AI server</H2>
        <Muted>Set EXPO_PUBLIC_AI_URL (see the README). Barcode scanning works without it.</Muted>
      </Card>
    );
  }

  const left = aiRequestsLeft(quota);
  return (
    <>
      <Card>
        <Muted>Photograph a fridge shelf, the pantry, or your shopping laid out on the counter. AI lists the food it can see, and you check the list before anything is added.</Muted>
        <Row>
          <View style={{ flex: 1 }}>
            <Button label="Take photo" onPress={() => pick(true)} disabled={busy} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="From photos" kind="secondary" onPress={() => pick(false)} disabled={busy} />
          </View>
        </Row>
        {busy && (
          <Row>
            <ActivityIndicator color={C.primary} />
            <Muted>Looking at your food…</Muted>
          </Row>
        )}
        {error && <Text style={{ color: C.danger }}>{error}</Text>}
        {left && !error && <Muted>{left}</Muted>}
      </Card>
      {rows && (
        <FoodReview
          key={round}
          title="Food in your photo"
          hint="Untick anything that isn’t there or you don’t want, fix names and rough amounts, and choose fridge, freezer or pantry."
          rows={rows}
          onAdded={() => (fromSetup && router.canGoBack() ? router.back() : router.replace('/fridge'))}
          onCancel={() => setRows(undefined)}
        />
      )}
    </>
  );
}
