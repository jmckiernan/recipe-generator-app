// "Send to…" on the shopping list (feature 12): hand the unchecked items to a
// delivery service. Instacart makes one shoppable list page when the server has
// INSTACART_API_KEY; otherwise the list is copied and Instacart opens to paste it.
// Walmart gets a search link per item. Copy list and the share sheet always work.

import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Share, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { type DeliveryItem, deliveryText, INSTACART_HOME, walmartLinks } from '../domain/delivery';
import { instacartListUrl, instacartReady } from '../sync/delivery';
import { Button, C, H2, Muted, Row } from './ui';

// Optional Walmart affiliate ids (Impact). Public values, baked in at build time; unset = plain links.
const WALMART_AFFILIATE = {
  publisherId: process.env.EXPO_PUBLIC_WALMART_AFFILIATE_ID,
  adId: process.env.EXPO_PUBLIC_WALMART_AFFILIATE_AD_ID,
  campaignId: process.env.EXPO_PUBLIC_WALMART_AFFILIATE_CAMPAIGN_ID,
};

// Instacart's own button colors (dark theme) and approved wording, for when the API is on.
const IC_BG = '#003D29';
const IC_FG = '#FAF1E5';

export function SendToDelivery({ items, shareText, skipped }: { items: DeliveryItem[]; shareText: string; skipped: number }) {
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  // The page made for this exact list; a changed list needs a new page.
  const [made, setMade] = useState<{ text: string; url: string }>();
  const [showWalmart, setShowWalmart] = useState(false);
  const links = useMemo(() => walmartLinks(items, WALMART_AFFILIATE), [items]);
  const text = deliveryText(items);

  useEffect(() => {
    if (open) instacartReady().then(setReady);
  }, [open]);
  const listUrl = made?.text === text ? made.url : undefined;

  async function copy(msg: string) {
    const ok = await Clipboard.setStringAsync(text).catch(() => false);
    setNote(ok ? msg : 'Couldn’t copy. Use Share instead.');
    return ok;
  }

  async function instacart() {
    setNote(undefined);
    if (ready) {
      setBusy(true);
      const url = listUrl ?? (await instacartListUrl(items));
      setBusy(false);
      if (url) {
        setMade({ text, url });
        await Linking.openURL(url).catch(() => undefined);
        return;
      }
    }
    // Not set up (or it failed): copy the list, then open Instacart to paste it.
    await copy('List copied. Paste it into Instacart’s search, or search item by item.');
    await Linking.openURL(INSTACART_HOME).catch(() => undefined);
  }

  if (!open) return <Button label="Send to…" kind="secondary" onPress={() => setOpen(true)} />;

  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <H2>Send to…</H2>
        <Pressable accessibilityLabel="Close Send to" hitSlop={8} onPress={() => setOpen(false)}>
          <Text style={{ color: C.muted, fontSize: 16 }}>✕</Text>
        </Pressable>
      </Row>
      <Muted>
        {items.length} item{items.length === 1 ? '' : 's'} to send{skipped ? ` · ${skipped} staple${skipped === 1 ? '' : 's'} you have left out` : ''}. Ticked items stay
        home.
      </Muted>

      {items.length > 0 && ready ? (
        <Pressable
          accessibilityRole="button"
          onPress={instacart}
          disabled={busy}
          style={{ alignSelf: 'flex-start', backgroundColor: IC_BG, borderRadius: 29.5, minHeight: 46, paddingVertical: 12, paddingHorizontal: 18, justifyContent: 'center', opacity: busy ? 0.6 : 1 }}
        >
          <Text style={{ color: IC_FG, fontWeight: '600', fontSize: 16 }}>{busy ? 'Making your list…' : 'Shop on Instacart'}</Text>
        </Pressable>
      ) : items.length > 0 ? (
        <Button label="Instacart: copy list & open" kind="secondary" onPress={instacart} />
      ) : null}
      {listUrl && (
        <Pressable onPress={() => Linking.openURL(listUrl)}>
          <Text style={{ color: C.primary, fontWeight: '600' }}>Open your Instacart list ↗</Text>
        </Pressable>
      )}

      {items.length > 0 && <Button label={showWalmart ? 'Hide Walmart links' : `Walmart: search each item (${links.length})`} kind="secondary" onPress={() => setShowWalmart((v) => !v)} />}
      {showWalmart && (
        <View style={{ gap: 6 }}>
          {links.map((l) => (
            <Pressable key={l.label} accessibilityRole="link" onPress={() => Linking.openURL(l.url)}>
              <Text style={{ color: C.primary, fontSize: 15 }}>Search Walmart for {l.label} ↗</Text>
            </Pressable>
          ))}
        </View>
      )}

      <Row>
        {items.length > 0 && <Button label="Copy list" kind="secondary" onPress={() => copy('List copied.')} />}
        <Button label="Share…" kind="secondary" onPress={() => Share.share({ message: shareText })} />
      </Row>
      {note && <Text style={{ color: C.primary, fontWeight: '600' }}>{note}</Text>}
    </View>
  );
}
