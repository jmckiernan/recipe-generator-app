// PostHog on iOS and Android (posthog-react-native). Metro picks client.web.ts for the web.
// Works in Expo Go. Session replay on phones is off: it needs a development build and
// PostHog's native plugin (docs.expo.dev/guides/using-posthog).
// Touch autocapture is off (it needs PostHogProvider, which the app doesn't use). If it's
// ever turned on, before_send still strips the words and labels of whatever was tapped.

import PostHog from 'posthog-react-native';
import { scrubEventProperties } from '../../domain/analytics';
import type { AnalyticsClient, AnalyticsSetup } from './types';

export function createClient({ key, host, allow }: AnalyticsSetup): AnalyticsClient {
  const ph = new PostHog(key, {
    host,
    enableSessionReplay: false,
    // App opened / backgrounded / installed / updated.
    captureAppLifecycleEvents: true,
    before_send: (e) => {
      if (!e || !allow()) return null;
      // Screens are sent by route ("/i/[code]"), never the raw path; scrubbed again here.
      return {
        ...e,
        properties: e.properties && scrubEventProperties(e.properties),
        ...(e.$set ? { $set: scrubEventProperties(e.$set) } : {}),
        ...(e.$set_once ? { $set_once: scrubEventProperties(e.$set_once) } : {}),
      };
    },
  });
  return {
    capture: (event, props) => ph.capture(event, props),
    screen: (name, props) => void ph.screen(name, props).catch(() => undefined),
    identify: (userId) => ph.identify(userId),
    reset: () => ph.reset(),
  };
}
