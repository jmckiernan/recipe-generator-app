// PostHog on the web (posthog-js): page views (each route change), clicks (autocapture),
// heatmaps and session replay, as far as the PostHog project's settings turn them on.
// Clicks record which kind of element was clicked and where it sits on the page, never its
// words or attributes (an allergy chip, a household member's name, a food).
// Phones use client.ts.

import { posthog } from 'posthog-js';
import { REPLAY_PRIVATE, scrubEventProperties, scrubProperties, scrubText } from '../../domain/analytics';
import type { AnalyticsClient, AnalyticsSetup } from './types';

export function createClient({ key, host, allow }: AnalyticsSetup): AnalyticsClient {
  posthog.init(key, {
    api_host: host,
    // PostHog's recommended behavior as of this date (page views on every route change, etc.).
    defaults: '2026-08-30',
    // Anonymous visitors don't get a person profile (cheaper); signed-in people do.
    person_profiles: 'identified_only',
    // Clicks (autocapture, rage clicks, dead clicks) never record an element's text, or any
    // of its attributes (aria-label, title, alt, placeholder, value, href, class…).
    // before_send strips them again, in case a setting ever changes.
    mask_all_text: true,
    mask_all_element_attributes: true,
    session_recording: {
      // What's typed into fields is never recorded.
      maskAllInputs: true,
      // Every text on screen goes through maskTextFn: email addresses are hidden,
      // and text marked private (testID "replay-private…") is hidden entirely.
      maskTextSelector: '*',
      maskTextFn: (text, element) =>
        element?.closest?.(`[data-testid^="${REPLAY_PRIVATE}"]`) ? text.replace(/\S/g, '•') : scrubText(text),
    },
    before_send: (e) => {
      if (!e || !allow(window.location.pathname)) return null;
      // Replay data can be compressed; its text was masked above when it was recorded.
      if (e.event === '$snapshot') return e;
      return {
        ...e,
        properties: scrubEventProperties(e.properties),
        ...(e.$set ? { $set: scrubProperties(e.$set) } : {}),
        ...(e.$set_once ? { $set_once: scrubProperties(e.$set_once) } : {}),
      };
    },
  });
  return {
    capture: (event, props) => void posthog.capture(event, props),
    // Page views are captured on every route change (the defaults above).
    screen: () => undefined,
    identify: (userId) => posthog.identify(userId),
    reset: () => posthog.reset(),
  };
}
