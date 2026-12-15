// What lib/analytics needs from a PostHog SDK: posthog-js on the web (client.web.ts),
// posthog-react-native on phones (client.ts). Both send only what `allow` lets through,
// after domain/analytics has scrubbed it.

export type EventProps = Record<string, string | number | boolean | null>;

export interface AnalyticsSetup {
  /** The PostHog project key (public: it can only send events, not read them). */
  key: string;
  /** PostHog's ingestion host, e.g. https://us.i.posthog.com. */
  host: string;
  /** Asked for every event just before it's sent, with the page's path on the web; false drops it. */
  allow: (path?: string) => boolean;
}

export interface AnalyticsClient {
  capture(event: string, props: EventProps): void;
  /** A screen view on phones. The web counts page views by itself. */
  screen(name: string, props: EventProps): void;
  identify(userId: string): void;
  reset(): void;
}
