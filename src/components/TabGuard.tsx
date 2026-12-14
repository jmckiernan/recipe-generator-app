// Web only: the app's database lives in browser storage that only one tab can
// open at a time. Without this, a second FridgeChef tab (for example one opened
// by a sign-in email) stayed blank. Now one tab owns the data; any other tab
// shows "open in another tab" with a button to move FridgeChef there, and
// takes over by itself when the other tab closes.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { useColors } from './useTheme';
import { Button } from './ui';

const LOCK = 'fridgechef-database';
const CHANNEL = 'fridgechef-tabs';
/** Set before a tab reloads itself to hand the data to another tab. */
const MOVED_FLAG = 'fridgechef-moved';

type State = 'checking' | 'active' | 'elsewhere' | 'moved' | 'taking-over';

export function TabGuard({ children }: { children: React.ReactNode }) {
  const supported =
    Platform.OS === 'web' && typeof navigator !== 'undefined' && !!navigator.locks && typeof BroadcastChannel !== 'undefined';
  if (!supported) return <>{children}</>;
  return <WebTabGuard>{children}</WebTabGuard>;
}

function WebTabGuard({ children }: { children: React.ReactNode }) {
  // A tab that just handed its data to another tab starts on the "moved" screen.
  const C = useColors();
  const [initial] = useState<State>(() => (sessionStorage.getItem(MOVED_FLAG) ? 'moved' : 'checking'));
  const [state, setStateRaw] = useState<State>(initial);
  const stateRef = useRef<State>(initial);
  // Keep a ref in step so the message listener sees the current state.
  const setState = useCallback((next: State) => {
    stateRef.current = next;
    setStateRaw(next);
  }, []);
  const release = useRef<(() => void) | null>(null);
  const queued = useRef(false);
  const channel = useRef<BroadcastChannel | null>(null);

  /** Hold the lock until we're asked to let go. */
  const hold = useCallback(() => {
    sessionStorage.removeItem(MOVED_FLAG);
    setState('active');
    return new Promise<void>((resolve) => {
      release.current = resolve;
    });
  }, [setState]);

  /** Wait in line for the lock: we get it when the owner closes or hands over. */
  const queue = useCallback(() => {
    if (queued.current) return;
    queued.current = true;
    navigator.locks.request(LOCK, () => {
      queued.current = false;
      return hold();
    });
  }, [hold]);

  useEffect(() => {
    channel.current = new BroadcastChannel(CHANNEL);
    channel.current.onmessage = (e) => {
      if (e.data === 'take-over' && stateRef.current === 'active') {
        // The browser's database engine keeps its files open until the page unloads,
        // so reload into the lightweight "moved" screen; that releases them (and the lock).
        sessionStorage.setItem(MOVED_FLAG, '1');
        window.location.reload();
      }
    };
    // Waiting tabs take over only when asked ("Use FridgeChef here"), so simply
    // reloading the active tab never bounces your data to a background tab.
    if (initial !== 'moved') {
      navigator.locks.request(LOCK, { ifAvailable: true }, (lock) => {
        if (lock) return hold();
        setState('elsewhere');
        return undefined;
      });
    }
    return () => {
      channel.current?.close();
      release.current?.();
    };
  }, [hold, initial, setState]);

  if (state === 'active') return <>{children}</>;
  if (state === 'checking' || state === 'taking-over') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg }}>
        <ActivityIndicator color={C.primary} />
      </View>
    );
  }
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: C.bg, padding: 24 }}>
      <View style={{ maxWidth: 440, gap: 12, alignItems: 'center' }}>
        <Text style={{ fontSize: 40 }}>🥕</Text>
        <Text style={{ fontSize: 22, fontWeight: '700', color: C.text, textAlign: 'center' }}>
          {state === 'moved' ? 'FridgeChef moved to another tab' : 'FridgeChef is open in another tab'}
        </Text>
        <Text style={{ fontSize: 15, color: C.muted, textAlign: 'center' }}>
          Your kitchen data can only be open in one tab at a time. Use it here instead (the other tab will pause), or close this tab.
        </Text>
        <Button
          label="Use FridgeChef here"
          center
          onPress={() => {
            setState('taking-over');
            queue();
            channel.current?.postMessage('take-over');
          }}
        />
      </View>
    </View>
  );
}
