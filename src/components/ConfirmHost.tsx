// Already Dinner's own yes/no dialog on the web, in place of the browser's "site says" box.
// Mounted once in the root layout; confirm() (components/confirm) asks it a question.
// Looks like the app's other dialogs (the share menu): a card in the middle of the screen
// over a dimmed page, Cancel beside a colored answer button. Tapping outside or Escape cancels.

import { useEffect, useRef, useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import { onConfirmRequest, type ConfirmRequest } from './confirm';
import { useT } from '../i18n/LanguageProvider';
import { useColors } from './ui';
import type { PressState } from './layout';

export function ConfirmHost() {
  const [queue, setQueue] = useState<ConfirmRequest[]>([]);
  useEffect(() => (Platform.OS === 'web' ? onConfirmRequest((r) => setQueue((q) => [...q, r])) : undefined), []);
  const current = queue[0];
  function answer(yes: boolean) {
    current?.resolve(yes);
    setQueue((q) => q.slice(1));
  }
  return (
    <Modal visible={!!current} transparent animationType="fade" onRequestClose={() => answer(false)}>
      {current && <Dialog request={current} onAnswer={answer} />}
    </Modal>
  );
}

function Dialog({ request, onAnswer }: { request: ConfirmRequest; onAnswer: (yes: boolean) => void }) {
  const { t } = useT();
  const C = useColors();
  const okRef = useRef<{ focus?: () => void } | null>(null);
  // Focus the answer so Enter accepts it and Tab moves to Cancel, as in the browser's box.
  useEffect(() => {
    okRef.current?.focus?.();
  }, []);
  const okBg = request.destructive ? C.danger : C.primary;
  return (
    <Pressable
      style={{ flex: 1, backgroundColor: C.overlay, justifyContent: 'center', alignItems: 'center', padding: 16 }}
      onPress={() => onAnswer(false)}
      accessibilityLabel={t('common.cancel')}
    >
      <Pressable
        // Taps inside the dialog stay in the dialog.
        onPress={() => undefined}
        accessibilityRole="none"
        accessibilityViewIsModal
        role="alertdialog"
        aria-modal
        testID="confirm-dialog"
        style={{ width: '100%', maxWidth: 400, backgroundColor: C.card, borderRadius: 18, padding: 20, gap: 10 }}
      >
        <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: '700', color: C.text }}>
          {request.title}
        </Text>
        {!!request.message && <Text style={{ fontSize: 15, lineHeight: 21, color: C.textSoft }}>{request.message}</Text>}
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 10, marginTop: 8 }}>
          <Pressable
            onPress={() => onAnswer(false)}
            accessibilityRole="button"
            testID="confirm-cancel"
            style={({ pressed, hovered }: PressState) => ({
              backgroundColor: C.primarySoft,
              borderRadius: 999,
              paddingHorizontal: 18,
              paddingVertical: 10,
              opacity: pressed ? 0.8 : hovered ? 0.92 : 1,
            })}
          >
            <Text style={{ color: C.primary, fontWeight: '600', fontSize: 15 }}>{t('common.cancel')}</Text>
          </Pressable>
          <Pressable
            ref={okRef as never}
            onPress={() => onAnswer(true)}
            accessibilityRole="button"
            testID="confirm-ok"
            style={({ pressed, hovered }: PressState) => ({
              backgroundColor: okBg,
              borderRadius: 999,
              paddingHorizontal: 18,
              paddingVertical: 10,
              opacity: pressed ? 0.8 : hovered ? 0.92 : 1,
            })}
          >
            <Text style={{ color: C.onPrimary, fontWeight: '600', fontSize: 15 }}>{request.ok}</Text>
          </Pressable>
        </View>
      </Pressable>
    </Pressable>
  );
}
