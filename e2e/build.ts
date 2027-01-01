// Builds the web app for the e2e suite: `npx expo export --platform web` with every
// EXPO_PUBLIC_ value pointed at the local fakes (they're baked in at build time),
// .env files ignored, then checks that no production address made it into dist/.
//
//   npm run e2e:build            build
//   E2E_SKIP_BUILD=1 npm run e2e reuse dist/ if it was built for e2e with these values

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '..');
const DIST = join(ROOT, 'dist');
const STAMP = join(DIST, '.e2e-build.json');

export const E2E_PUBLIC_ENV: Record<string, string> = {
  EXPO_PUBLIC_AI_URL: '/api',
  EXPO_PUBLIC_SUPABASE_URL: 'http://localhost:8101',
  EXPO_PUBLIC_SUPABASE_ANON_KEY: 'e2e-anon-key',
  EXPO_PUBLIC_SITE_URL: 'http://localhost:8100',
  EXPO_PUBLIC_PAID_PLAN_PRICE: '$3.99/month',
};

/** Hosts that must never be in the e2e build. */
const FORBIDDEN = ['zmniyjspojmgrxslxxsp', 'fridgechef-0791.netlify.app/api', 'alreadydinner.com/api'];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

function check() {
  const bad: string[] = [];
  for (const f of files(DIST)) {
    if (!/\.(js|html|json|map)$/.test(f)) continue;
    const text = readFileSync(f, 'utf8');
    for (const host of FORBIDDEN) if (text.includes(host)) bad.push(`${f.slice(ROOT.length + 1)}: ${host}`);
  }
  if (bad.length) {
    console.error(`[e2e:build] the build points at a live service:\n  ${bad.join('\n  ')}`);
    process.exit(1);
  }
}

function upToDate(): boolean {
  if (!process.env.E2E_SKIP_BUILD || !existsSync(STAMP) || !existsSync(join(DIST, 'index.html'))) return false;
  try {
    return JSON.stringify(JSON.parse(readFileSync(STAMP, 'utf8')).env) === JSON.stringify(E2E_PUBLIC_ENV);
  } catch {
    return false;
  }
}

if (upToDate()) {
  console.log('[e2e:build] dist/ is an e2e build with the same settings; skipping (E2E_SKIP_BUILD).');
} else {
  // Only the variables the build needs: nothing from the developer's shell or .env
  // files can point the build at a live project.
  const env: NodeJS.ProcessEnv = {};
  for (const k of ['PATH', 'HOME', 'TMPDIR', 'LANG', 'NODE_OPTIONS', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE']) {
    if (process.env[k]) env[k] = process.env[k];
  }
  Object.assign(env, E2E_PUBLIC_ENV, { EXPO_NO_DOTENV: '1', EXPO_OFFLINE: '1', CI: '1', NODE_ENV: 'production', EXPO_NO_TELEMETRY: '1' });
  const started = Date.now();
  const r = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', 'dist', '--clear'], { cwd: ROOT, env, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('[e2e:build] expo export failed');
    process.exit(r.status ?? 1);
  }
  writeFileSync(STAMP, JSON.stringify({ env: E2E_PUBLIC_ENV, builtAt: new Date().toISOString() }, null, 2));
  console.log(`[e2e:build] built in ${Math.round((Date.now() - started) / 1000)} s`);
}
check();
