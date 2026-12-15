// Headers for calling Supabase's REST API with the server's secret key. Its own
// file so every server module can use it without import cycles (limits.ts
// re-exports it for the older imports).

/**
 * PostgREST headers for a server key. New secret keys (sb_secret_…) go only in
 * `apikey`; sending one as a Bearer token is rejected as an invalid JWT. The
 * legacy service_role key is a JWT, so it goes in both.
 */
export function supabaseHeaders(key: string): Record<string, string> {
  return {
    apikey: key,
    ...(key.startsWith('eyJ') ? { authorization: `Bearer ${key}` } : {}),
    'content-type': 'application/json',
  };
}
