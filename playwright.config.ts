// End-to-end tests of the web build against local fakes. See e2e/README.md.
//
//   npm run e2e           build the web app for the fakes, then run every project but "full"
//   npm run e2e:full      also run the slow exhaustive combinations (@full)
//
// Projects: "logic" (pure domain logic, no browser), "mobile" (390×844, English: the
// whole UI suite), "desktop" (1280×800 sidebar layout: tests tagged @desktop), "es"
// (Spanish: tests tagged @es) and, with E2E_FULL=1, "full" (tests tagged @full).

import { defineConfig, devices } from '@playwright/test';

const full = !!process.env.E2E_FULL;
// "logic" needs no servers and no build: skip them when it's the only project asked for
// (--project=logic, or --project logic).
const projectsAsked = process.argv.flatMap((arg, i, all) => {
  if (arg.startsWith('--project=')) return [arg.slice('--project='.length)];
  if (arg !== '--project') return [];
  const rest = all.slice(i + 1);
  const end = rest.findIndex((a) => a.startsWith('-'));
  return end === -1 ? rest : rest.slice(0, end);
});
const logicOnly = projectsAsked.length > 0 && projectsAsked.every((p) => p === 'logic');
const chrome = devices['Desktop Chrome'];
const phone = { ...chrome, viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 };

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  outputDir: './e2e/.results',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  workers: Number(process.env.E2E_WORKERS ?? 3),
  reporter: process.env.CI ? [['list'], ['html', { open: 'never', outputFolder: 'e2e/.report' }]] : [['list']],
  use: {
    baseURL: 'http://localhost:8100',
    timezoneId: 'America/New_York',
    locale: 'en-US',
    trace: 'off',
    screenshot: 'only-on-failure',
    serviceWorkers: 'block',
  },
  webServer: logicOnly
    ? undefined
    : {
        command: 'npx tsx e2e/server/main.ts',
        url: 'http://localhost:8101/__e2e/health',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        stdout: 'ignore',
        stderr: 'pipe',
      },
  projects: [
    { name: 'logic', testDir: './e2e/logic' },
    { name: 'mobile', testDir: './e2e/tests', use: phone, grepInvert: /@full/ },
    { name: 'desktop', testDir: './e2e/tests', use: { ...chrome, viewport: { width: 1280, height: 800 } }, grep: /@desktop/, grepInvert: /@full/ },
    { name: 'es', testDir: './e2e/tests', use: { ...phone, locale: 'es-MX' }, grep: /@es\b/, grepInvert: /@full/ },
    ...(full ? [{ name: 'full', testDir: './e2e/tests', use: phone, grep: /@full/ }] : []),
  ],
});
