// What a chip or a sidebar link says about its state to a screen reader, on phones and on the web.
// react-native-web drops `accessibilityState` (only `aria-*` props reach the page), and on the web a
// button or link can't be "selected": a toggle is "pressed", and the link to the open screen is the
// "current page". Checkboxes and expanders use `aria-checked` / `aria-expanded` directly: React
// Native reads those on phones too.
import { Platform } from 'react-native';

const WEB = Platform.OS === 'web';

/** A chip or segment that's on: "pressed" on the web, "selected" on phones. */
export function toggleState(on: boolean): object {
  return WEB ? { 'aria-pressed': on } : { 'aria-selected': on };
}

/** The sidebar link to the screen that's open: "current page" on the web, "selected" on phones. */
export function currentPageState(on: boolean): object {
  return WEB ? { 'aria-current': on ? 'page' : undefined } : { 'aria-selected': on };
}
