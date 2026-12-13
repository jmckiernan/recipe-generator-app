// Small bits of cook mode that aren't screens.

import { Platform, Vibration } from 'react-native';

// Cook mode's last step ends with "I made this", which goes back to the recipe
// page and opens its I-made-this flow there (pantry, leftovers, rating stay in one place).
let madeRequest: string | null = null;

/** Ask the recipe page with this route id to open "I made this" when it shows again. */
export function requestMade(routeId: string) {
  madeRequest = routeId;
}

/** True once, for the recipe page that cook mode asked. */
export function takeMade(routeId: string): boolean {
  if (madeRequest !== routeId) return false;
  madeRequest = null;
  return true;
}

/** A timer finished: vibrate where the device can, and beep in a browser. */
export function timerAlert() {
  try {
    Vibration.vibrate([0, 400, 200, 400]);
  } catch {
    // Not every device or browser can vibrate.
  }
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const Ctx = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.35, 0.7].forEach((at) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.2, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + at + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.3);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1500);
  } catch {
    // Sound is a nice-to-have; the banner still shows.
  }
}
