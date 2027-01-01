// "Send to…" on the shopping list (feature 12): hand the unchecked items to a
// delivery service. Instacart makes one shoppable list page when the server has
// INSTACART_API_KEY; otherwise the list is copied and Instacart opens to paste it.
// Walmart gets a search link per item. Copy list always works; Share opens Already Dinner's
// own share menu (components/ShareMenu), the same one recipes use.

import { useEffect, useMemo, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { ShareMenu } from './ShareMenu';
import { type DeliveryItem, deliveryText, INSTACART_HOME, walmartLinks } from '../domain/delivery';
import { instacartListUrl, instacartReady } from '../sync/delivery';
import { useShopLinks } from './useShopLinks';
import { Button, useColors, H2, Muted, Row } from './ui';
import { useT } from '../i18n/LanguageProvider';
import { storeClick } from '../domain/analytics';
import { track } from '../lib/analytics';

// Instacart's own button colors (their brand, the same in light and dark mode) and approved wording, for when the API is on.
const IC_BG = '#003D29';
const IC_FG = '#FAF1E5';

/** Opens a grocery store link and counts it (store_link_clicked, placement grocery_list). */
function openStore(url: string) {
  track('store_link_clicked', storeClick(url, 'grocery_list'));
  return Linking.openURL(url).catch(() => undefined);
}

export function SendToDelivery({ items, shareText, skipped }: { items: DeliveryItem[]; shareText: string; skipped: number }) {
  const { t } = useT();
  const C = useColors();
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  // The page made for this exact list; a changed list needs a new page.
  const [made, setMade] = useState<{ text: string; url: string }>();
  const [showWalmart, setShowWalmart] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  // Optional Walmart affiliate ids (Impact), shared with the gear links; Admin → Content can turn these links off.
  const shop = useShopLinks();
  const walmart = shop.ids.walmart;
  const links = useMemo(() => walmartLinks(items, walmart), [items, walmart]);
  const text = deliveryText(items);

  useEffect(() => {
    if (open) instacartReady().then(setReady);
  }, [open]);
  const listUrl = made?.text === text ? made.url : undefined;

  async function copy(msg: string) {
    const ok = await Clipboard.setStringAsync(text).catch(() => false);
    setNote(ok ? msg : t('food.delivery.copyFailed'));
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
        await openStore(url);
        return;
      }
    }
    // Not set up (or it failed): copy the list, then open Instacart to paste it.
    await copy(t('food.delivery.instacartCopied'));
    await openStore(INSTACART_HOME);
  }

  if (!open) return <Button label={t('food.delivery.sendTo')} kind="secondary" onPress={() => setOpen(true)} />;

  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: C.border, paddingTop: 10 }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <H2>{t('food.delivery.sendTo')}</H2>
        <Pressable accessibilityLabel={t('food.delivery.close')} hitSlop={8} onPress={() => setOpen(false)}>
          <Text style={{ color: C.muted, fontSize: 16 }}>✕</Text>
        </Pressable>
      </Row>
      <Muted>
        {t('food.delivery.summary', {
          toSend: t('food.delivery.toSend', { count: items.length }),
          staples: skipped ? ` · ${t('food.delivery.staplesLeftOut', { count: skipped })}` : '',
        })}
      </Muted>

      {items.length > 0 && ready ? (
        <Pressable
          accessibilityRole="button"
          onPress={instacart}
          disabled={busy}
          style={{ alignSelf: 'flex-start', backgroundColor: IC_BG, borderRadius: 29.5, minHeight: 46, paddingVertical: 12, paddingHorizontal: 18, justifyContent: 'center', opacity: busy ? 0.6 : 1 }}
        >
          <Text style={{ color: IC_FG, fontWeight: '600', fontSize: 16 }}>{busy ? t('food.delivery.making') : t('food.delivery.shopInstacart')}</Text>
        </Pressable>
      ) : items.length > 0 ? (
        <Button label={t('food.delivery.instacartCopy')} kind="secondary" onPress={instacart} />
      ) : null}
      {listUrl && (
        <Pressable onPress={() => openStore(listUrl)}>
          <Text style={{ color: C.primary, fontWeight: '600' }}>{t('food.delivery.openInstacart')}</Text>
        </Pressable>
      )}

      {items.length > 0 && shop.walmartGrocery && <Button label={showWalmart ? t('food.delivery.hideWalmart') : t('food.delivery.walmartEach', { count: links.length })} kind="secondary" onPress={() => setShowWalmart((v) => !v)} />}
      {showWalmart && shop.walmartGrocery && (
        <View style={{ gap: 6 }}>
          {links.map((l) => (
            <Pressable key={l.label} accessibilityRole="link" onPress={() => openStore(l.url)}>
              <Text style={{ color: C.primary, fontSize: 15 }}>{t('food.delivery.searchWalmart', { item: l.label })}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <Row>
        {items.length > 0 && <Button label={t('food.delivery.copyList')} kind="secondary" onPress={() => copy(t('food.delivery.copied'))} />}
        <Button
          label={t('food.delivery.share')}
          kind="secondary"
          onPress={() => {
            setNote(undefined);
            setShareOpen(true);
          }}
        />
      </Row>
      {note && <Text style={{ color: C.primary, fontWeight: '600' }}>{note}</Text>}
      <ShareMenu
        open={shareOpen}
        onClose={() => setShareOpen(false)}
        heading={t('account.shareMenu.listTitle')}
        subject={{ title: t('account.shareMenu.listSubject'), text: shareText }}
      />
    </View>
  );
}
