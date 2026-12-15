// TEMPORARY TEST, NEVER TO BE MERGED. Can Netlify's servers fetch YouTube captions?
//
// Open /.netlify/functions/caption-probe on a deploy preview (the site's team login
// applies). It finds a few real cooking videos with one YouTube Data API search (100 of
// the free 10,000 daily units), then for each asks YouTube's player endpoint as the
// Android app (then the iOS app) for its caption tracks and downloads one. No AI calls.
// It answers with a summary and logs the same line, tagged CAPTION_PROBE.
// Refuses to run on production.
//
//   ?q=garlic+noodles+recipe   search words (default: chicken stir fry recipe)
//   ?ids=abc...,def...         test these video ids too

import type { Context } from '@netlify/functions';

const CLIENTS = {
  ANDROID: {
    client: { clientName: 'ANDROID', clientVersion: '20.10.38', androidSdkVersion: 30, hl: 'en', gl: 'US' },
    ua: 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip',
  },
  IOS: {
    client: { clientName: 'IOS', clientVersion: '20.10.4', deviceModel: 'iPhone16,2', hl: 'en', gl: 'US' },
    ua: 'com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)',
  },
} as const;

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const CONTROL = 'dQw4w9WgXcQ'; // a video with human-made captions, worked from a cloud machine

interface Track {
  baseUrl: string;
  languageCode?: string;
  kind?: string;
}

async function tryClient(videoId: string, name: keyof typeof CLIENTS) {
  const c = CLIENTS[name];
  const started = Date.now();
  const res = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': c.ua },
    body: JSON.stringify({ context: { client: c.client }, videoId }),
    signal: AbortSignal.timeout(8_000),
  });
  const j = (await res.json().catch(() => ({}))) as {
    playabilityStatus?: { status?: string; reason?: string };
    captions?: { playerCaptionsTracklistRenderer?: { captionTracks?: Track[] } };
  };
  const tracks = j.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const track =
    tracks.find((t) => t.languageCode?.startsWith('en') && t.kind !== 'asr') ??
    tracks.find((t) => t.languageCode?.startsWith('en')) ??
    tracks[0];
  let chars = 0;
  let sample = '';
  let captionStatus: number | undefined;
  if (track) {
    const r = await fetch(`${track.baseUrl.replace(/&fmt=[^&]*/, '')}&fmt=json3`, {
      headers: { 'User-Agent': c.ua },
      signal: AbortSignal.timeout(8_000),
    });
    captionStatus = r.status;
    const body = await r.text();
    try {
      const events = (JSON.parse(body) as { events?: { segs?: { utf8?: string }[] }[] }).events ?? [];
      const text = events
        .flatMap((e) => e.segs?.map((s) => s.utf8 ?? '') ?? [])
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      chars = text.length;
      sample = text.slice(0, 120);
    } catch {
      sample = `(not JSON, ${body.length} bytes)`;
    }
  }
  return {
    client: name,
    playerStatus: res.status,
    playability: j.playabilityStatus?.status,
    reason: j.playabilityStatus?.reason,
    tracks: tracks.map((t) => `${t.languageCode}${t.kind === 'asr' ? '(auto)' : ''}`),
    captionStatus,
    chars,
    sample,
    ms: Date.now() - started,
  };
}

async function probe(videoId: string, title?: string) {
  const attempts = [];
  for (const name of Object.keys(CLIENTS) as (keyof typeof CLIENTS)[]) {
    try {
      const a = await tryClient(videoId, name);
      attempts.push(a);
      if (a.chars > 200) break;
    } catch (e) {
      attempts.push({ client: name, error: e instanceof Error ? e.message : String(e) });
    }
  }
  const ok = attempts.some((a) => 'chars' in a && a.chars > 200);
  return { videoId, title, ok, attempts };
}

async function searchCookingVideos(q: string): Promise<{ id: string; title: string }[]> {
  const key = process.env.YOUTUBE_API_KEY;
  if (!key) return [];
  const qs = new URLSearchParams({ part: 'snippet', type: 'video', q, maxResults: '6', videoCategoryId: '26', key });
  const res = await fetch(`https://www.googleapis.com/youtube/v3/search?${qs}`, { signal: AbortSignal.timeout(8_000) });
  if (!res.ok) return [];
  const j = (await res.json()) as { items?: { id?: { videoId?: string }; snippet?: { title?: string } }[] };
  return (j.items ?? [])
    .filter((i) => i.id?.videoId && VIDEO_ID.test(i.id.videoId))
    .map((i) => ({ id: i.id!.videoId!, title: i.snippet?.title ?? '' }));
}

export default async (req: Request, context: Context) => {
  if (context.deploy.context === 'production') return new Response('Not here.', { status: 404 });
  const url = new URL(req.url);
  const q = (url.searchParams.get('q') || 'chicken stir fry recipe').slice(0, 100);
  const extra = (url.searchParams.get('ids') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter((s) => VIDEO_ID.test(s))
    .slice(0, 6);
  const found = await searchCookingVideos(q).catch(() => []);
  const videos = [{ id: CONTROL, title: 'control' }, ...found, ...extra.map((id) => ({ id, title: 'asked for' }))];
  const results = await Promise.all(videos.map((v) => probe(v.id, v.title)));
  const summary = {
    probe: 'caption-probe',
    deployContext: context.deploy.context,
    region: process.env.AWS_REGION,
    query: q,
    searched: found.length,
    worked: results.filter((r) => r.ok).length,
    of: results.length,
    results,
  };
  console.log(`CAPTION_PROBE ${JSON.stringify(summary)}`);
  return Response.json(summary);
};
