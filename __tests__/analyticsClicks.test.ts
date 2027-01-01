// Clicks (PostHog autocapture) never send the words on what was tapped: an allergy chip,
// a household member's name, a food. The web client asks posthog-js to mask element text
// and attributes, and before_send strips them again on the web and on phones, so a click
// records only which kinds of elements were tapped and where they sit on the page.

import { CLICK_EVENTS, bareElementsChain, scrubEventProperties, stripElementText } from '../src/domain/analytics';
import type { AnalyticsSetup } from '../src/lib/analytics/types';

// Words that must never leave the app, as they'd appear on screen.
const PRIVATE = ['Peanuts', 'Maya', 'Tree nuts', 'Oat milk', 'Remove peanuts', 'Allergy: peanuts', 'Search foods', 'a@b.com', 'Shellfish'];

function leaks(value: unknown): string[] {
  const text = JSON.stringify(value);
  return PRIVATE.filter((w) => text.includes(w));
}

// What posthog-js 1.461 builds for a click when nothing is masked (browser-common
// autocapturePropertiesForElement + getElementsChainString), on an allergy chip in
// react-native-web: a role="button" div with an aria-label, inside the household card.
const chipElements = [
  {
    tag_name: 'div',
    $el_text: 'Peanuts',
    classes: ['css-view-175oi2r', 'r-cursor-1loqt21'],
    attr__role: 'button',
    attr__tabindex: '0',
    'attr__aria-label': 'Remove peanuts',
    attr__title: 'Allergy: peanuts',
    attr__class: 'css-view-175oi2r r-cursor-1loqt21',
    'attr__data-testid': 'allergy-chip',
    nth_child: 3,
    nth_of_type: 3,
  },
  {
    tag_name: 'div',
    $el_text: 'Maya',
    'attr__aria-label': 'Maya',
    attr__class: 'css-view-175oi2r',
    nth_child: 1,
    nth_of_type: 1,
  },
  { tag_name: 'img', attr__alt: 'Oat milk', attr__src: 'https://site.test/oat.png', nth_child: 2, nth_of_type: 1 },
  { tag_name: 'input', attr__placeholder: 'Search foods', attr__value: 'Shellfish', nth_child: 1, nth_of_type: 1 },
  { tag_name: 'body', nth_child: 2, nth_of_type: 1 },
];
const chipChain =
  'div.css-view-175oi2r.r-cursor-1loqt21:attr__aria-label="Remove peanuts"attr__class="css-view-175oi2r r-cursor-1loqt21"attr__data-testid="allergy-chip"attr__role="button"attr__tabindex="0"attr__title="Allergy: peanuts"nth-child="3"nth-of-type="3"text="Peanuts";' +
  'div.css-view-175oi2r:attr__aria-label="Maya"attr__class="css-view-175oi2r"nth-child="1"nth-of-type="1"text="Maya";' +
  'img:attr__alt="Oat milk"attr__src="https://site.test/oat.png"nth-child="2"nth-of-type="1";' +
  'input:attr__placeholder="Search foods"attr__value="Shellfish"nth-child="1"nth-of-type="1";' +
  'body:nth-child="2"nth-of-type="1"';
const bareChain =
  'div:nth-child="3"nth-of-type="3";div:nth-child="1"nth-of-type="1";img:nth-child="2"nth-of-type="1";input:nth-child="1"nth-of-type="1";body:nth-child="2"nth-of-type="1"';

function clickProps(extra: Record<string, unknown> = {}) {
  return {
    $event_type: 'click',
    $ce_version: 1,
    $elements: chipElements,
    $elements_chain: chipChain,
    $el_text: 'Peanuts',
    $external_click_url: 'https://shop.test/?q=Peanuts',
    $selected_content: 'Tree nuts',
    $input_value: 'Shellfish',
    $current_url: 'https://site.test/household',
    $pathname: '/household',
    ...extra,
  };
}

describe('click text and attributes', () => {
  it('a click keeps only element types and positions', () => {
    const out = stripElementText(clickProps());
    expect(leaks(out)).toEqual([]);
    expect(out.$elements).toEqual([
      { tag_name: 'div', nth_child: 3, nth_of_type: 3 },
      { tag_name: 'div', nth_child: 1, nth_of_type: 1 },
      { tag_name: 'img', nth_child: 2, nth_of_type: 1 },
      { tag_name: 'input', nth_child: 1, nth_of_type: 1 },
      { tag_name: 'body', nth_child: 2, nth_of_type: 1 },
    ]);
    expect(out.$elements_chain).toBe(bareChain);
    for (const k of ['$el_text', '$external_click_url', '$selected_content', '$input_value']) expect(out).not.toHaveProperty(k);
    // Still a click, on the same page.
    expect(out).toMatchObject({ $event_type: 'click', $pathname: '/household', $current_url: 'https://site.test/household' });
  });

  it('reads the chain even when the text holds quotes and semicolons', () => {
    const chain = 'button.x:attr__aria-label="Maya \\"M\\"; age 6"nth-child="2"nth-of-type="1"text="Maya;\\";Peanuts";div:nth-child="1"nth-of-type="1"';
    expect(bareElementsChain(chain)).toBe('button:nth-child="2"nth-of-type="1";div:nth-child="1"nth-of-type="1"');
    expect(bareElementsChain('')).toBe('');
  });

  it('gives an empty chain rather than any text when the chain is not readable', () => {
    for (const chain of ['Peanuts', 'div:text="Peanuts', 'div:text', 'Maya Smith:nth-child="1"', 'div:nth-child="Peanuts"']) {
      expect(leaks(bareElementsChain(chain))).toEqual([]);
    }
    // A tag that isn't one is dropped; a value that isn't a number is dropped.
    expect(bareElementsChain('Maya Smith:nth-child="1"')).toBe(':nth-child="1"');
    expect(bareElementsChain('div:nth-child="Peanuts"')).toBe('div:');
    // Not a string or array at all: nothing.
    expect(stripElementText({ $elements: 'Peanuts', $elements_chain: ['Peanuts'] })).toEqual({ $elements: [], $elements_chain: '' });
  });

  it('strips phone touches (posthog-react-native) the same way', () => {
    // posthog-react-native's touch autocapture: component names, testID, accessibilityLabel
    // and the text children of each element up the tree.
    const touch = {
      $event_type: 'touch',
      $touch_x: 10,
      $touch_y: 20,
      $screen_name: '/household',
      $elements: [
        { tag_name: 'Text', $el_text: 'Peanuts', attr__testID: 'chip-text', attr__style: 'color:red' },
        { tag_name: 'Pressable', attr__accessibilityLabel: 'Remove peanuts' },
        { tag_name: 'Maya Smith', attr__accessibilityLabel: 'Maya' },
      ],
    };
    const out = stripElementText(touch);
    expect(leaks(out)).toEqual([]);
    expect(out.$elements).toEqual([{ tag_name: 'Text' }, { tag_name: 'Pressable' }, { tag_name: '' }]);
    expect(out).toMatchObject({ $event_type: 'touch', $touch_x: 10, $screen_name: '/household' });
  });

  it("leaves the app's own events and page views alone, apart from emails", () => {
    const named = { recipe_id: 'r1', how: 'copied', $current_url: 'https://site.test/recipe/r1?u=a@b.com' };
    expect(scrubEventProperties(named, 'https://site.test')).toEqual({ ...named, $current_url: 'https://site.test/recipe/r1' });
    const pageview = { $current_url: 'https://site.test/household', $pathname: '/household', title: 'Already Dinner' };
    expect(scrubEventProperties(pageview, 'https://site.test')).toEqual(pageview);
  });
});

describe('web client (posthog-js)', () => {
  type Init = { mask_all_text?: boolean; mask_all_element_attributes?: boolean; before_send: (e: unknown) => any };
  let init: Init;
  const g = globalThis as { window?: unknown };

  beforeAll(() => {
    jest.resetModules();
    jest.doMock('posthog-js', () => ({
      posthog: {
        init: (_key: string, options: Init) => {
          init = options;
        },
        capture: jest.fn(),
        identify: jest.fn(),
        reset: jest.fn(),
      },
    }));
    const { createClient } = require('../src/lib/analytics/client.web') as typeof import('../src/lib/analytics/client.web');
    const setup: AnalyticsSetup = { key: 'phc_test', host: 'https://us.i.posthog.com', allow: () => true };
    createClient(setup);
    g.window = { location: { pathname: '/household', origin: 'https://site.test' } };
  });

  afterAll(() => {
    delete g.window;
    jest.dontMock('posthog-js');
  });

  it('asks posthog-js to mask element text and attributes on clicks', () => {
    expect(init.mask_all_text).toBe(true);
    expect(init.mask_all_element_attributes).toBe(true);
  });

  it.each(CLICK_EVENTS)('%s leaves without any text or attributes', (event) => {
    const sent = init.before_send({ event, properties: clickProps() });
    expect(sent.event).toBe(event);
    expect(leaks(sent.properties)).toEqual([]);
    expect(sent.properties.$elements_chain).toBe(bareChain);
  });

  it('still sends page views and named events as they were', () => {
    const pageview = { event: '$pageview', properties: { $current_url: 'https://site.test/household', $pathname: '/household' } };
    expect(init.before_send(pageview)).toEqual(pageview);
    const named = { event: 'recipe_shared', properties: { recipe_id: 'r1', how: 'copied' } };
    expect(init.before_send(named)).toEqual(named);
  });

  it('leaves session replay data to its own masking', () => {
    const snapshot = { event: '$snapshot', properties: { $snapshot_data: 'compressed' } };
    expect(init.before_send(snapshot)).toBe(snapshot);
  });
});

describe('phone client (posthog-react-native)', () => {
  type Options = { before_send: (e: unknown) => any };
  let options: Options;

  beforeAll(() => {
    jest.resetModules();
    jest.doMock('posthog-react-native', () => ({
      __esModule: true,
      default: class {
        constructor(_key: string, o: Options) {
          options = o;
        }
      },
    }));
    const { createClient } = require('../src/lib/analytics/client') as typeof import('../src/lib/analytics/client');
    createClient({ key: 'phc_test', host: 'https://us.i.posthog.com', allow: () => true });
  });

  afterAll(() => {
    jest.dontMock('posthog-react-native');
  });

  it('a touch leaves without any text or labels', () => {
    const sent = options.before_send({
      event: '$autocapture',
      properties: {
        $event_type: 'touch',
        $elements: [
          { tag_name: 'Text', $el_text: 'Peanuts', attr__testID: 'chip' },
          { tag_name: 'Pressable', attr__accessibilityLabel: 'Maya' },
        ],
      },
    });
    expect(leaks(sent)).toEqual([]);
    expect(sent.properties.$elements).toEqual([{ tag_name: 'Text' }, { tag_name: 'Pressable' }]);
  });

  it('still sends named events as they were', () => {
    const named = { event: 'checkout_started', properties: { period: 'month', tier: 'plus' } };
    expect(options.before_send(named)).toEqual(named);
  });
});
