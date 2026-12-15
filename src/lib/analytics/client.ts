// PostHog on iOS and Android (posthog-react-native). Metro picks client.web.ts for the web.
// Works in Expo Go. Session replay on phones is off: it needs a development build and
// PostHog's native plugin (docs.expo.dev/guides/using-posthog).

import PostHog from 'posthog-react-native';
import { scrubProperties } from '../../domain/analytics';
import type { AnalyticsClient, AnalyticsSetup } from './types';

export function createClient({ key, host, allow }: AnalyticsSetup): AnalyticsClient {
  const ph = new PostHog(key, {
    host,
    enableSessionReplay: false,
    // App opened / backgrounded / installed / updated.
    captureAppLifecycleEvents: true,
    before_send: (e) => {
      if (!e || !allow()) return null;
      return { ...e, properties: e.properties && scrubProperties(e.properties) };
    },
  });
  return {
    capture: (event, props) => ph.capture(event, props),
    screen: (name, props) => void ph.screen(name, props).catch(() => undefined),
    identify: (userId) => ph.identify(userId),
    reset: () => ph.reset(),
  };
}
