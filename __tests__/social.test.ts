import {
  amountOf,
  captionIngredients,
  cleanVideoTitle,
  normalizeInstagramHandle,
  parseCaption,
  parseSocialUrl,
  parseYoutubeChannelInput,
  recipeFromCaption,
  recipeLinks,
  recipeSourceLabel,
  titleFromCaption,
  withVideo,
} from '../src/domain/social';
import { instagramPost, parseInstagramHtml, youtubeChannels, youtubeSearch, youtubeVideo } from '../server/social';
import type { Recipe } from '../src/domain/types';

describe('social links', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/live/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('YouTube %s', (url, id) => {
    expect(parseSocialUrl(url)).toEqual({ platform: 'youtube', videoId: id });
  });

  it.each([
    ['https://www.instagram.com/p/C1a2B3c4D5e/', 'C1a2B3c4D5e', 'p'],
    ['https://instagram.com/reel/C1a2B3c4D5e/?igsh=xyz', 'C1a2B3c4D5e', 'reel'],
    ['https://www.instagram.com/reels/C1a2B3c4D5e', 'C1a2B3c4D5e', 'reel'],
    ['https://www.instagram.com/somecook/p/C1a2B3c4D5e/', 'C1a2B3c4D5e', 'p'],
  ])('Instagram %s', (url, code, kind) => {
    expect(parseSocialUrl(url)).toEqual({ platform: 'instagram', code, kind });
  });

  it('ignores other links', () => {
    expect(parseSocialUrl('https://www.seriouseats.com/recipe')).toBeNull();
    expect(parseSocialUrl('https://www.youtube.com/@joshuaweissman')).toBeNull();
    expect(parseSocialUrl('https://www.instagram.com/somecook/')).toBeNull();
    expect(parseSocialUrl('not a link')).toBeNull();
  });

  it('reads Instagram handles', () => {
    expect(normalizeInstagramHandle('@Half.Baked_Harvest')).toBe('half.baked_harvest');
    expect(normalizeInstagramHandle('https://www.instagram.com/someone/')).toBe('someone');
    expect(normalizeInstagramHandle('two words')).toBeNull();
    expect(normalizeInstagramHandle('.dot')).toBeNull();
  });

  it('reads YouTube channel input', () => {
    expect(parseYoutubeChannelInput('@JoshuaWeissman')).toEqual({ handle: 'JoshuaWeissman' });
    expect(parseYoutubeChannelInput('https://www.youtube.com/@babish/videos')).toEqual({ handle: 'babish' });
    expect(parseYoutubeChannelInput('https://www.youtube.com/channel/UCJHA_jMfCvEnv-3kRjTCQXw')).toEqual({
      channelId: 'UCJHA_jMfCvEnv-3kRjTCQXw',
    });
    expect(parseYoutubeChannelInput('Kenji Lopez-Alt')).toEqual({ query: 'Kenji Lopez-Alt' });
    expect(parseYoutubeChannelInput('  ')).toBeNull();
  });
});

const YT_DESCRIPTION = `These garlic butter noodles take 15 minutes and use stuff you already have!

🔪 GET MY COOKBOOK: https://amzn.to/abc123

INGREDIENTS (serves 2)
▢ 8 oz spaghetti
▢ 4 tbsp butter
▢ 6 cloves garlic, minced
▢ 1/2 cup parmesan, grated
▢ 1 tsp red pepper flakes (optional)
▢ Salt to taste

INSTRUCTIONS
1. Boil the spaghetti in salted water until al dente. Save 1 cup of pasta water.
2. Melt the butter in a pan and cook the garlic for 1 minute.
3. Toss the noodles with the garlic butter, parmesan and a splash of pasta water.

Prep time: 5 min
Cook time: 10 min

0:00 Intro
1:12 Garlic butter

FOLLOW ME
Instagram: https://instagram.com/cook
#pasta #garlicnoodles`;

const IG_CAPTION = `Crispy chickpea salad 🥗 my lunch all week!!

Ingredients:
- 1 can chickpeas, drained
- 1 cucumber, diced
- 2 tbsp olive oil
- 1 lemon, juiced
- ½ red onion

Toss the chickpeas with oil and roast at 425°F for 20 min. Mix everything with the lemon. Done!

#mealprep #salad #healthyrecipes`;

describe('reading recipes from descriptions and captions', () => {
  it('finds ingredients, steps, servings, and time in a YouTube description', () => {
    const p = parseCaption(YT_DESCRIPTION);
    expect(p.ingredientLines).toEqual([
      '8 oz spaghetti',
      '4 tbsp butter',
      '6 cloves garlic, minced',
      '1/2 cup parmesan, grated',
      '1 tsp red pepper flakes (optional)',
      'Salt to taste',
    ]);
    expect(p.steps).toHaveLength(3);
    expect(p.steps[0]).toMatch(/^Boil the spaghetti/);
    expect(p.servings).toBe(2);
    expect(p.minutes).toBe(15);
    expect(p.links).toEqual([]); // amazon and instagram are never the recipe
  });

  it('finds a recipe in an Instagram caption with a paragraph method', () => {
    const p = parseCaption(IG_CAPTION);
    expect(p.ingredientLines).toHaveLength(5);
    expect(p.steps.join(' ')).toMatch(/roast at 425°F/);
    expect(p.steps.join(' ')).not.toMatch(/#mealprep/);
  });

  it('reads a one-line ingredient list', () => {
    const p = parseCaption('Ingredients: 2 eggs, 1 cup flour, a pinch of salt, 1 cup milk\nWhisk and fry.');
    expect(p.ingredientLines).toEqual(['2 eggs', '1 cup flour', 'a pinch of salt', '1 cup milk']);
  });

  it('picks up measured lines without a heading', () => {
    const p = parseCaption('Easy tacos tonight\n1 lb ground beef\n8 tortillas\n1 cup salsa\n\nSubscribe for more!');
    expect(p.ingredientLines).toEqual(['1 lb ground beef', '8 tortillas', '1 cup salsa']);
  });

  it('finds the link to the written recipe', () => {
    const text = `Shop my knives: https://mystore.com/knives
Get the full written recipe here: https://www.cookblog.com/recipes/garlic-noodles/
Business: https://twitter.com/me`;
    expect(recipeLinks(text)[0]).toBe('https://www.cookblog.com/recipes/garlic-noodles/');
    expect(recipeLinks(text)).not.toContain('https://mystore.com/knives');
  });

  it('keeps amounts as written', () => {
    expect(amountOf('2 cups flour, sifted')).toBe('2 cups');
    expect(amountOf('6 cloves garlic')).toBe('6 cloves');
    expect(amountOf('½ red onion')).toBe('½');
    expect(amountOf('Salt to taste')).toBeUndefined();
    const ings = captionIngredients(['8 oz spaghetti', '6 cloves garlic, minced', 'Salt to taste']);
    expect(ings.map((i) => [i.name, i.amount])).toEqual([
      ['spaghetti', '8 oz'],
      ['garlic', '6 cloves'],
      ['salt', undefined],
    ]);
  });

  it('builds a recipe that links to the video', () => {
    const r = recipeFromCaption(YT_DESCRIPTION, {
      platform: 'youtube',
      id: 'dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Garlic Butter Noodles',
      creator: 'Some Cook',
    })!;
    expect(r.id).toBe('yt-dqw4w9wgxcq');
    expect(r.ingredients.map((i) => i.name)).toEqual(expect.arrayContaining(['spaghetti', 'butter', 'garlic', 'parmesan']));
    expect(r.ingredients.find((i) => i.name === 'red pepper flake')?.optional).toBe(true);
    expect(r.sourceUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(r.video).toMatchObject({ platform: 'youtube', creator: 'Some Cook', recipeFrom: 'caption' });
    expect(r.servings).toBe(2);
    expect(recipeSourceLabel(r)).toBe('Some Cook · YouTube');
  });

  it('returns null when there is no recipe', () => {
    expect(recipeFromCaption('New video every Tuesday! Link in bio 🔗 #food', { platform: 'instagram', id: 'abc12', url: 'x', title: 't' })).toBeNull();
  });

  it('keeps the creator site as the source when the recipe came from there', () => {
    const site: Recipe = {
      id: 'web-cookblog-com-noodles',
      title: 'Noodles',
      minutes: 15,
      kind: 'recipe',
      tags: ['imported'],
      ingredients: [],
      steps: [],
      sourceUrl: 'https://cookblog.com/noodles',
    };
    const r = withVideo(site, { platform: 'youtube', id: 'dQw4w9WgXcQ', url: 'https://youtu.be/dQw4w9WgXcQ', title: 'N' }, 'site');
    expect(r.sourceUrl).toBe('https://cookblog.com/noodles');
    expect(r.video?.url).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(r.tags).toContain('youtube');
  });

  it('cleans up titles', () => {
    expect(cleanVideoTitle('The BEST Garlic Noodles | Easy 15 Minute Recipe #shorts')).toBe('The BEST Garlic Noodles');
    expect(cleanVideoTitle('Pho #shorts')).toBe('Pho');
    expect(titleFromCaption(IG_CAPTION, 'x')).toBe('Crispy chickpea salad 🥗 my lunch all week');
    expect(titleFromCaption('#food\nIngredients:\n2 eggs', 'Recipe from @me')).toBe('Recipe from @me');
  });
});

// ---------- Server: YouTube and Instagram, with the network faked ----------

type Call = { url: string };
function fakeFetch(routes: Record<string, unknown>, calls: Call[] = [], status = 200): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    calls.push({ url });
    const key = Object.keys(routes).find((k) => url.includes(k));
    const body = key ? routes[key] : { error: { errors: [{ reason: 'notFound' }] } };
    const ok = key ? status : 404;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status: ok });
  }) as typeof fetch;
}

describe('server: YouTube', () => {
  const OLD = process.env.YOUTUBE_API_KEY;
  beforeAll(() => {
    process.env.YOUTUBE_API_KEY = 'test-key';
  });
  afterAll(() => {
    process.env.YOUTUBE_API_KEY = OLD;
  });

  const snippet = (title: string, channel = 'Cook', published = '2026-12-01T00:00:00Z') => ({
    title,
    channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
    channelTitle: channel,
    publishedAt: published,
    thumbnails: { medium: { url: 'https://i.ytimg.com/vi/x/mqdefault.jpg' } },
  });

  it('searches all of YouTube for recipes', async () => {
    const calls: Call[] = [];
    const f = fakeFetch({ '/search?': { items: [{ id: { videoId: 'aaaaaaaaaaa' }, snippet: snippet('Mac &amp; Cheese') }] } }, calls);
    const r = await youtubeSearch({ query: 'mac and cheese one-pot' }, f);
    expect(r.videos).toEqual([expect.objectContaining({ id: 'aaaaaaaaaaa', title: 'Mac & Cheese', channelTitle: 'Cook' })]);
    expect(calls[0].url).toContain('q=mac+and+cheese+one-pot+recipe');
    expect(calls[0].url).toContain('type=video');
    expect(calls[0].url).toContain('key=test-key');
  });

  it("lists creators' latest uploads without spending search quota", async () => {
    const calls: Call[] = [];
    const f = fakeFetch(
      {
        'playlistId=UUaaaaaaaaaaaaaaaaaaaaaa': {
          items: [{ snippet: { ...snippet('Old', 'A', '2026-11-01T00:00:00Z'), resourceId: { videoId: 'bbbbbbbbbbb' } } }],
        },
        'playlistId=UUbbbbbbbbbbbbbbbbbbbbbb': {
          items: [{ snippet: { ...snippet('New', 'B', '2026-12-05T00:00:00Z'), resourceId: { videoId: 'ccccccccccc' } } }],
        },
      },
      calls,
    );
    const r = await youtubeSearch({ channelIds: ['UCaaaaaaaaaaaaaaaaaaaaaa', 'UCbbbbbbbbbbbbbbbbbbbbbb'] }, f);
    expect(r.videos.map((v) => v.title)).toEqual(['New', 'Old']);
    expect(calls.every((c) => c.url.includes('/playlistItems?'))).toBe(true);
  });

  it('finds a channel by handle', async () => {
    const calls: Call[] = [];
    const f = fakeFetch(
      { '/channels?': { items: [{ id: 'UCcccccccccccccccccccccc', snippet: { title: 'Joshua', customUrl: '@joshua', thumbnails: {} } }] } },
      calls,
    );
    const r = await youtubeChannels({ handle: 'joshua' }, f);
    expect(r.channels).toEqual([{ id: 'UCcccccccccccccccccccccc', title: 'Joshua', handle: 'joshua', thumbnail: undefined }]);
    expect(decodeURIComponent(calls[0].url)).toContain('forHandle=@joshua');
  });

  it('gets the full description of a video', async () => {
    const f = fakeFetch({
      '/videos?': {
        items: [{ id: 'ddddddddddd', snippet: { ...snippet('Tacos'), description: 'INGREDIENTS\n1 lb beef' }, contentDetails: { duration: 'PT12M40S' } }],
      },
    });
    const v = await youtubeVideo({ videoId: 'ddddddddddd' }, f);
    expect(v.description).toBe('INGREDIENTS\n1 lb beef');
    expect(v.minutes).toBe(13);
  });

  it('explains a used-up quota', async () => {
    const f = fakeFetch({ '/search?': { error: { errors: [{ reason: 'quotaExceeded' }] } } }, [], 403);
    await expect(youtubeSearch({ query: 'soup quota' }, f)).rejects.toMatchObject({ status: 429 });
  });

  it('says when the key is missing', async () => {
    delete process.env.YOUTUBE_API_KEY;
    await expect(youtubeVideo({ videoId: 'eeeeeeeeeee' }, fakeFetch({}))).rejects.toMatchObject({ status: 503 });
    process.env.YOUTUBE_API_KEY = 'test-key';
  });
});

describe('server: Instagram', () => {
  it('reads the caption from link preview tags', () => {
    const html = `<html><head>
      <meta property="og:title" content="Some Cook on Instagram: &quot;Crispy chickpea salad&quot;" />
      <meta property="og:description" content="1,234 likes, 56 comments - somecook on March 3, 2026: &quot;Crispy chickpea salad&#x1f957;&#10;&#10;Ingredients:&#10;1 can chickpeas&#10;2 tbsp olive oil&quot;." />
      <meta property="og:image" content="https://scontent.cdninstagram.com/x.jpg" />
    </head></html>`;
    const p = parseInstagramHtml(html, 'https://www.instagram.com/p/abcde/');
    expect(p.author).toBe('somecook');
    expect(p.caption).toBe('Crispy chickpea salad🥗\n\nIngredients:\n1 can chickpeas\n2 tbsp olive oil');
    expect(p.thumbnail).toBe('https://scontent.cdninstagram.com/x.jpg');
  });

  it('returns an empty caption when Instagram asks to log in', async () => {
    const f = fakeFetch({ 'instagram.com/reel/abcde': '<html><head><title>Login • Instagram</title></head></html>' });
    const p = await instagramPost({ code: 'abcde', kind: 'reel' }, f);
    expect(p).toEqual({ url: 'https://www.instagram.com/reel/abcde/', caption: '', author: undefined, thumbnail: undefined });
  });
});
