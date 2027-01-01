// Already Dinner AI server for local use: a plain Node HTTP server around core.ts.
// The hosted web app uses the same core through netlify/functions instead.
//
//   ANTHROPIC_API_KEY=... npm start        # listens on PORT (default 8787)
//   Optional: SUPABASE_URL and SUPABASE_SECRET_KEY save AI recipes to the
//   recipe bank as drafts (server/bank.ts).
//
// Endpoints (all POST, JSON): /recipes, /high-protein, /receipt, /find-recipes, /fetch-recipe, /parse-items,
// /youtube-search, /youtube-channels, /youtube-video, /instagram-post, /read-recipe-text
// YOUTUBE_API_KEY turns on the YouTube routes.
// "Find on your sites" uses Claude's web search here; Brave Search (BRAVE_SEARCH_API_KEY)
// is picked under Admin → Features, which only the hosted app reads (server/siteSearch.ts).
// AI_MODEL_RECIPES / AI_MODEL_READING pick the Claude model (default claude-haiku-5-5;
// see aiModels.ts). Each AI request prints a line with its tokens and cost.

import http from 'node:http';
import { consoleLedger } from './aiCost.js';
import { BODY_LIMIT, handleApi, HttpError, ROUTES, type Route } from './core.js';
import { originAllowed } from './localAccess.js';

const PORT = Number(process.env.PORT ?? 8787);
/** Optional shared secret so random people on your network can't spend your API credits. */
const APP_TOKEN = process.env.APP_TOKEN;

function send(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'content-type': 'application/json',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type, authorization, x-app-language',
  });
  res.end(JSON.stringify(body));
}

async function readJson(req: http.IncomingMessage, limit: number): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new HttpError(413, 'Request too large');
    chunks.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (req.method === 'GET' && req.url === '/health') return send(res, 200, { ok: true });
  const route = (req.url ?? '').replace(/^\//, '') as Route;
  if (req.method !== 'POST' || !ROUTES.includes(route)) return send(res, 404, { error: 'Not found' });
  if (APP_TOKEN && req.headers.authorization !== `Bearer ${APP_TOKEN}`) {
    return send(res, 401, { error: 'Unauthorized' });
  }
  if (!originAllowed(req.headers.origin, APP_TOKEN)) {
    return send(res, 403, { error: 'Set APP_TOKEN on the server to use it from a web page that is not on this computer.' });
  }
  let body: unknown;
  try {
    body = await readJson(req, BODY_LIMIT[route]);
  } catch (err) {
    if (err instanceof HttpError) return send(res, err.status, { error: err.message });
    return send(res, 400, { error: 'Invalid JSON' });
  }
  // Prints what each AI request cost (model, tokens, dollars).
  const out = await handleApi(route, body, { ledger: consoleLedger() });
  send(res, out.status, out.body);
});

server.listen(PORT, () => {
  console.log(`Already Dinner AI server on :${PORT}`);
  if (!APP_TOKEN) {
    console.warn(
      'APP_TOKEN is not set: anyone on your network can use this server and your Claude key. ' +
        'Set APP_TOKEN here and EXPO_PUBLIC_AI_TOKEN in the app. Web pages can only use it from this computer.',
    );
  }
});
