// PostHog on the web (posthog-js): page views (each route change), clicks (autocapture),
// heatmaps and session replay, as far as the PostHog project's settings turn them on.
// Clicks record which kind of element was clicked and where it sits on the page, never its
// words or attributes (an allergy chip, a household member's name, a food).
// Page addresses (the page, the referrer, the session's first page, replay's page and
// network requests) never carry what was typed or pasted, or the invite code: see scrubUrl.
// Phones use client.ts.

import { posthog } from 'posthog-js';
import type { CapturedNetworkRequest } from 'posthog-js';
import { REPLAY_PRIVATE, scrubEventProperties, scrubProperties, scrubText, scrubUrl, scrubUrlProperties } from '../../domain/analytics';
import type { AnalyticsClient, AnalyticsSetup } from './types';

const origin = () => (typeof window !== 'undefined' ? window.location?.origin : undefined);

/** Replay's recorded attributes: a link's or form's address is scrubbed (href, action, formaction). */
export function maskReplayAttribute(name: string, value: string): string {
  return /^(?:href|action|formaction|xlink:href)$/i.test(name) ? scrubUrl(value, origin()) : value;
}

/**
 * Session replay's page addresses (its page and $pageview markers, $url_changed) and the
 * network requests it records all pass through here (posthog-js 1.461 _maskReplayUrl and
 * the network plugin's maskRequestFn). The address is scrubbed like any other, and request
 * and response headers and bodies are never kept.
 */
export function maskReplayRequest(data: CapturedNetworkRequest): CapturedNetworkRequest | null {
  const name = data.name ? scrubUrl(data.name, origin()) : data.name;
  if (data.name && !name) return null;
  const { requestHeaders: _rh, requestBody: _rb, responseHeaders: _sh, responseBody: _sb, ...rest } = data;
  return { ...rest, name };
}

export function createClient({ key, host, allow }: AnalyticsSetup): AnalyticsClient {
  posthog.init(key, {
    api_host: host,
    // PostHog's recommended behavior as of this date (page views on every route change, etc.).
    defaults: '2026-08-30',
    // Anonymous visitors don't get a person profile (cheaper); signed-in people do.
    person_profiles: 'identified_only',
    // No /flags requests: the app uses no feature flags or surveys, and posthog-js sends the
    // first page's full address and referrer with that request, past before_send. Replay's
    // settings still come from the project's config (/array/<key>/config). A replay "linked
    // flag" set in the project would never turn on, so don't set one.
    advanced_disable_feature_flags: true,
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
      // Page addresses and network requests in replays: scrubbed, no headers or bodies.
      // false here overrides the project's remote setting.
      maskCapturedNetworkRequestFn: maskReplayRequest,
      // Links and forms recorded on the page: their addresses scrubbed the same way.
      maskAttributeFn: maskReplayAttribute,
      recordHeaders: false,
      recordBody: false,
    },
    before_send: (e) => {
      if (!e || !allow(window.location.pathname)) return null;
      // Replay data can be compressed; its text and addresses were masked above when it was recorded.
      if (e.event === '$snapshot') return e;
      const scrub = <T>(v: T) => scrubUrlProperties(scrubProperties(v), origin());
      return {
        ...e,
        properties: scrubEventProperties(e.properties, origin()),
        ...(e.$set ? { $set: scrub(e.$set) } : {}),
        ...(e.$set_once ? { $set_once: scrub(e.$set_once) } : {}),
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
