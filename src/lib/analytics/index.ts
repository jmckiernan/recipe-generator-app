// Product analytics with PostHog (README → Analytics). Off unless the build has a
// project key (EXPO_PUBLIC_POSTHOG_API_KEY), and always off in development, so local
// testing never counts. What's sent and what's scrubbed: domain/analytics.ts.
//
// The SDK is posthog-js on the web and posthog-react-native on phones (client.web.ts,
// client.ts). The root layout hands the right one to startAnalytics, so this file loads
// no SDK and no React Native: the AI client, billing and sharing call track() and stay
// importable in unit tests.

import { type AnalyticsEvent, type AnalyticsEvents, isPrivatePath, screenName, scrubUrl } from '../../domain/analytics';
import type { AnalyticsClient, AnalyticsSetup, EventProps } from './types';

// Expo inlines EXPO_PUBLIC_* only when written out in full like this.
const KEY = process.env.EXPO_PUBLIC_POSTHOG_API_KEY?.trim();
const HOST = process.env.EXPO_PUBLIC_POSTHOG_HOST?.trim() || 'https://us.i.posthog.com';

let client: AnalyticsClient | null | undefined;
// An admin is signed in: send nothing (see AnalyticsSync).
let paused = false;
// The phone's current screen; the web client passes the address bar's path.
let phonePath = '/';

const allow = (path: string = phonePath) => !paused && !isPrivatePath(path);

/** Starts PostHog once, as early as possible (so the first page view and its referrer count). */
export function startAnalytics(createClient: (setup: AnalyticsSetup) => AnalyticsClient): void {
  if (client !== undefined) return;
  if (__DEV__ || !KEY) {
    client = null;
    return;
  }
  try {
    client = createClient({ key: KEY, host: HOST, allow });
  } catch (e) {
    console.warn('Analytics did not start', e);
    client = null;
  }
}

/** True once PostHog is running (a key, not development). */
export function analyticsOn(): boolean {
  return !!client;
}

/** Sends one of the app's own events (domain/analytics AnalyticsEvents). Never throws. */
export function track<E extends AnalyticsEvent>(event: E, props: AnalyticsEvents[E]): void {
  try {
    client?.capture(event, props as unknown as EventProps);
  } catch {
    // Analytics must never break the app.
  }
}

/**
 * A screen view on phones (Expo Router's path). The web client counts page views by itself.
 * Sent as the route ("/i/[code]") and the scrubbed path, never the invite code.
 */
export function trackScreen(pathname: string): void {
  phonePath = pathname;
  try {
    client?.screen(screenName(pathname), { path: scrubUrl(pathname) });
  } catch {}
}

/** The signed-in account, by id only. */
export function identifyUser(userId: string): void {
  try {
    client?.identify(userId);
  } catch {}
}

/** Signed out: later events start a new anonymous visitor. */
export function forgetUser(): void {
  try {
    client?.reset();
  } catch {}
}

/** While true, nothing is sent (an admin is signed in). */
export function pauseAnalytics(on: boolean): void {
  paused = on;
}
