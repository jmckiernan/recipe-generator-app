// Public recipe pages, the sitemap and robots.txt: GET /r/<id>, /sitemap.xml, /robots.txt.
// Server-rendered HTML from the shared recipe bank (logic and tests: server/share.ts).
// A function with a `path` runs before netlify.toml's SPA catch-all redirect, so
// these paths never load the app.
//
// Environment variables (scope must include Functions), the same ones api.mts uses:
//   SUPABASE_URL       https://<project>.supabase.co
//   SUPABASE_ANON_KEY  the project's publishable / anon key (public; read-only here)

import type { Config } from '@netlify/functions';
import { handleSharePath } from '../../server/share.js';

const ENV_NAMES = ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'];

export default async (req: Request) => {
  const url = new URL(req.url);
  const env = Object.fromEntries(ENV_NAMES.map((n) => [n, Netlify.env.get(n)]));
  // The pages' own words follow the browser's language (recipes stay English).
  const out = await handleSharePath(url.pathname, url.origin, env, fetch, req.headers.get('accept-language'));
  return new Response(req.method === 'HEAD' ? null : out.body, {
    status: out.status,
    headers: {
      ...out.headers,
      'x-content-type-options': 'nosniff',
    },
  });
};

export const config: Config = {
  path: ['/r/:id', '/sitemap.xml', '/robots.txt'],
  method: 'GET',
};
