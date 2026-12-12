// Creator posts: reading YouTube feeds and link previews, following channels by link or
// @handle, the merged feed, and spotting store names in post titles. Also the scan page's
// "Easy dinners with this" helpers.

import {
  buildFeed,
  decodeEntities,
  detectPlatform,
  extractChannelId,
  fallbackPreview,
  handleFromUrl,
  parseChannelInput,
  parseOpenGraph,
  parseYouTubeFeed,
  type CreatorData,
} from '../src/domain/creators';
import { STORE_MEALS, listStores, storeForBrand, storesMentioned } from '../src/data/storeMeals';
import { mealsUsing } from '../src/domain/storeMeals';

const CHANNEL = 'UCabcdefghijklmnopqrstuv';

const FEED = `<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
 <link rel="self" href="http://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL}"/>
 <id>yt:channel:abcdefghijklmnopqrstuv</id>
 <yt:channelId>abcdefghijklmnopqrstuv</yt:channelId>
 <title>Easy Eats &amp; Co</title>
 <author><name>Easy Eats &amp; Co</name></author>
 <entry>
  <id>yt:video:vid111</id>
  <yt:videoId>vid111</yt:videoId>
  <title>3-Ingredient Trader Joe&#39;s Dinners</title>
  <link rel="alternate" href="https://www.youtube.com/watch?v=vid111"/>
  <published>2026-12-01T15:00:00+00:00</published>
  <media:group><media:thumbnail url="https://i1.ytimg.com/vi/vid111/hqdefault.jpg" width="480" height="360"/></media:group>
 </entry>
 <entry>
  <id>yt:video:vid222</id>
  <yt:videoId>vid222</yt:videoId>
  <title>Crispy Brussels Sprouts</title>
  <link rel="alternate" href="https://www.youtube.com/shorts/vid222"/>
  <published>2026-12-05T15:00:00+00:00</published>
 </entry>
</feed>`;

describe('YouTube channel feed', () => {
  it('reads the channel name and each video', () => {
    const f = parseYouTubeFeed(FEED, CHANNEL);
    expect(f.channelName).toBe('Easy Eats & Co');
    expect(f.channelId).toBe(CHANNEL);
    expect(f.videos).toHaveLength(2);
    expect(f.videos[0]).toEqual({
      id: 'vid111',
      title: "3-Ingredient Trader Joe's Dinners",
      url: 'https://www.youtube.com/watch?v=vid111',
      published: '2026-12-01T15:00:00+00:00',
      thumbnail: 'https://i1.ytimg.com/vi/vid111/hqdefault.jpg',
    });
    expect(f.videos[1].url).toBe('https://www.youtube.com/shorts/vid222');
  });

  it('copes with an empty or broken feed', () => {
    expect(parseYouTubeFeed('', CHANNEL)).toEqual({ channelId: CHANNEL, channelName: 'YouTube channel', videos: [] });
    expect(parseYouTubeFeed('<feed><title>X</title><entry><title>no id</title></entry></feed>', CHANNEL).videos).toEqual([]);
  });
});

describe('following a channel', () => {
  it('accepts channel ids, channel links, @handles and handle links', () => {
    expect(parseChannelInput(CHANNEL)).toEqual({ channelId: CHANNEL });
    expect(parseChannelInput(`https://www.youtube.com/channel/${CHANNEL}/videos`)).toEqual({ channelId: CHANNEL });
    expect(parseChannelInput('@easyeats')).toEqual({ pageUrl: 'https://www.youtube.com/@easyeats' });
    expect(parseChannelInput('youtube.com/@easy.eats')).toEqual({ pageUrl: 'https://www.youtube.com/@easy.eats' });
    expect(parseChannelInput('https://m.youtube.com/c/EasyEats')).toEqual({ pageUrl: 'https://www.youtube.com/c/EasyEats' });
  });

  it('rejects things that are not a YouTube channel', () => {
    expect(parseChannelInput('https://www.tiktok.com/@easyeats')).toBeNull();
    expect(parseChannelInput('https://www.youtube.com/watch?v=vid111')).toBeNull();
    expect(parseChannelInput('pasta')).toBeNull();
  });

  it('finds the channel id on a channel page', () => {
    expect(extractChannelId(`<link rel="canonical" href="https://www.youtube.com/channel/${CHANNEL}">`)).toBe(CHANNEL);
    expect(extractChannelId(`{"externalId":"${CHANNEL}","title":"x"}`)).toBe(CHANNEL);
    expect(extractChannelId('<html>nothing</html>')).toBeUndefined();
  });
});

describe('saved post links', () => {
  it('knows the platform', () => {
    expect(detectPlatform('https://www.tiktok.com/@cook/video/1')).toBe('tiktok');
    expect(detectPlatform('https://vm.tiktok.com/ZM123/')).toBe('tiktok');
    expect(detectPlatform('https://youtu.be/vid111')).toBe('youtube');
    expect(detectPlatform('https://www.instagram.com/reel/abc/')).toBe('instagram');
    expect(detectPlatform('https://example.com/recipe')).toBe('web');
    expect(detectPlatform('not a url')).toBe('web');
  });

  it('names a post from its link when the server is not there', () => {
    expect(handleFromUrl('https://www.tiktok.com/@cook.with.me/video/1')).toBe('@cook.with.me');
    expect(fallbackPreview('https://www.tiktok.com/@cook/video/1')).toEqual({
      url: 'https://www.tiktok.com/@cook/video/1',
      platform: 'tiktok',
      title: 'TikTok post by @cook',
      author: '@cook',
    });
    expect(fallbackPreview('https://youtu.be/vid111').title).toBe('YouTube video');
    expect(fallbackPreview('https://www.example.com/x').title).toBe('example.com');
  });

  it('reads a page’s preview tags in either attribute order', () => {
    const html = `<head><title>Fallback</title>
      <meta property="og:title" content="Pesto Pasta &amp; Shrimp">
      <meta content="https://img.example.com/a.jpg" property="og:image">
      <meta property="og:site_name" content="Instagram"></head>`;
    expect(parseOpenGraph(html)).toEqual({ title: 'Pesto Pasta & Shrimp', image: 'https://img.example.com/a.jpg', site: 'Instagram' });
    expect(parseOpenGraph('<title>Only &#x27;title&#39;</title>').title).toBe("Only 'title'");
  });

  it('decodes entities', () => {
    expect(decodeEntities('a &amp; b &lt;c&gt; &quot;d&quot; &#8217;')).toBe('a & b <c> "d" ’');
  });
});

describe('the feed', () => {
  const data: CreatorData = {
    channels: [{ ...parseYouTubeFeed(FEED, CHANNEL), fetchedAt: '2026-12-06T00:00:00Z' }],
    posts: [
      { id: 'p1', url: 'https://www.tiktok.com/@cook/video/1', platform: 'tiktok', title: 'Costco dinner haul', author: '@cook', addedAt: '2026-12-03T00:00:00Z' },
      // The same video saved by hand and in a followed channel shows once.
      { id: 'p2', url: 'https://www.youtube.com/watch?v=vid111', platform: 'youtube', title: 'dupe', addedAt: '2026-11-01T00:00:00Z' },
    ],
  };

  it('puts saved posts and channel videos together, newest first, without repeats', () => {
    const f = buildFeed(data, storesMentioned);
    expect(f.map((i) => i.title)).toEqual(['Crispy Brussels Sprouts', 'Costco dinner haul', 'dupe']);
    expect(f[1].savedId).toBe('p1');
    expect(f[0].savedId).toBeUndefined();
    expect(f[0].author).toBe('Easy Eats & Co');
  });

  it('filters to posts that mention a store, or your stores', () => {
    const noDupe = { ...data, posts: data.posts.slice(0, 1) };
    expect(buildFeed(noDupe, storesMentioned, 'stores').map((i) => i.title)).toEqual([
      'Costco dinner haul',
      "3-Ingredient Trader Joe's Dinners",
    ]);
    expect(buildFeed(noDupe, storesMentioned, ['trader-joes']).map((i) => i.stores)).toEqual([['trader-joes']]);
    expect(buildFeed(noDupe, storesMentioned, ['aldi'])).toEqual([]);
  });
});

describe('store names in titles and brands', () => {
  it('spots stores in post titles', () => {
    expect(storesMentioned('5 Trader Joe’s dinners under $20')).toEqual(['trader-joes']);
    expect(storesMentioned('TRADER JOES vs COSTCO: Kirkland edition')).toEqual(['trader-joes', 'costco']);
    expect(storesMentioned('Aldi meal prep')).toEqual(['aldi']);
    expect(storesMentioned('Target Good & Gather taste test')).toEqual(['target']);
    expect(storesMentioned('Walmart grocery haul')).toEqual(['walmart']);
    expect(storesMentioned('What I buy at Sprouts')).toEqual(['sprouts']);
  });

  it('does not mistake food words for stores', () => {
    expect(storesMentioned('Crispy Brussels Sprouts')).toEqual([]);
    expect(storesMentioned('bean sprouts stir fry')).toEqual([]);
    expect(storesMentioned('How to Hit Your Protein Target')).toEqual([]);
    expect(storesMentioned('emerald green kale salad')).toEqual([]);
    expect(storesMentioned('great value dinners that are never any trouble')).toEqual([]);
  });

  it('finds the store from a product’s brand', () => {
    expect(storeForBrand("Trader Joe's")).toBe('trader-joes');
    expect(storeForBrand('Kirkland Signature')).toBe('costco');
    expect(storeForBrand('Simply Nature')).toBe('aldi');
    expect(storeForBrand('Good & Gather')).toBe('target');
    expect(storeForBrand('Great Value')).toBe('walmart');
    expect(storeForBrand('Sprouts Farmers Market')).toBe('sprouts');
    expect(storeForBrand('Barilla')).toBeUndefined();
    expect(storeForBrand(undefined)).toBeUndefined();
  });

  it('lists store names in a sentence', () => {
    expect(listStores(['costco'])).toBe('Costco');
    expect(listStores(['trader-joes', 'costco'])).toBe("Trader Joe's and Costco");
    expect(listStores(['aldi', 'target', 'sprouts'])).toBe('Aldi, Target, and Sprouts');
  });
});

describe('meals that use a scanned product', () => {
  it('finds store meals with the product, its own store first', () => {
    const meals = mealsUsing(['pesto'], STORE_MEALS, { store: 'trader-joes' });
    expect(meals.length).toBeGreaterThan(0);
    expect(meals[0].store).toBe('trader-joes');
    expect(meals.every((r) => r.ingredients.some((i) => /pesto/i.test(i.name)))).toBe(true);
  });

  it('skips meals that break an allergy and respects the limit', () => {
    const all = mealsUsing(['pesto'], STORE_MEALS, { limit: 50 });
    const safe = mealsUsing(['pesto'], STORE_MEALS, { allergies: ['tree nuts'], limit: 50 });
    expect(safe.length).toBeLessThan(all.length);
    expect(mealsUsing(['pesto'], STORE_MEALS, { limit: 1 })).toHaveLength(1);
    expect(mealsUsing(['   '], STORE_MEALS)).toEqual([]);
  });
});
