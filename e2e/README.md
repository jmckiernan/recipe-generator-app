# End-to-end tests

Playwright tests for Already Dinner's web build. Everything runs on this machine against local
fakes: Supabase, the Netlify functions, the Claude API, Stripe, and every other outside
site. Nothing reaches the internet, and the live Supabase project is refused outright.
What is covered and what isn't: [COVERAGE.md](COVERAGE.md).

## Set up once

```bash
npm install
npx playwright install chromium     # downloads the browser Playwright drives
```

On a fresh Linux machine, also run `npx playwright install-deps chromium` (system libraries).

## Run

```bash
npm run e2e              # build the web app for the fakes, then run logic + mobile + desktop + es
npm run e2e:full         # the same, plus the slow exhaustive @full tests
npm run e2e:logic        # only the pure-logic tests (no browser, build or servers; a few seconds)
npm run e2e:build        # only the build
npm run e2e:typecheck    # type-check the suite (it's excluded from the app's tsconfig)
```

Day to day:

```bash
E2E_SKIP_BUILD=1 npm run e2e                                    # reuse dist/ if it's an e2e build with the same settings
npx playwright test e2e/tests/plan.spec.ts --project=mobile     # one file, one project (needs a build in dist/)
npx playwright test -g "swap, skip" --project=mobile --headed   # one test, with a visible browser
npx playwright test --project=mobile --debug                    # step through
```

With the default 3 workers on a 4-core machine, `npm run e2e` (547 tests) and `npm run e2e:full` (567) each take about 9–10 minutes, build included. `npm run e2e:logic` takes a few seconds.

| Variable | What it does |
|---|---|
| `E2E_SKIP_BUILD=1` | Don't rebuild `dist/` when it was built for e2e with the same settings (`dist/.e2e-build.json`). |
| `E2E_FULL=1` | Add the `full` project (tests tagged `@full`). |
| `E2E_WORKERS=n` | Parallel workers (default 3). |
| `E2E_SHOW_BUGS=1` | Run the tests marked `bug('E2E-0xx')` as ordinary tests, to see the failure itself. |
| `CI=1` | No reuse of a running harness, `test.only` refused, HTML report in `e2e/.report`. |

## Projects

| Project | What | Viewport, language |
|---|---|---|
| `logic` | `e2e/logic`: domain code from `src/domain`, with seeded random inputs | no browser |
| `mobile` | `e2e/tests`: every UI and API test except `@full` | 390×844, English |
| `desktop` | tests tagged `@desktop` (sidebar layout) | 1280×800, English |
| `es` | tests tagged `@es` | 390×844, `es-MX` |
| `full` | tests tagged `@full`, with `E2E_FULL=1` | 390×844, English |

All run in the America/New_York time zone.

## How it fits together

- **`e2e/build.ts`** runs `expo export --platform web` with every `EXPO_PUBLIC_` value pointed at the fakes. They are baked in at build time, so `.env` files are ignored. It then fails if a production address made it into `dist/` (the live Supabase project, or the live site's `/api`).
- **`e2e/server/main.ts`** is the harness. Playwright's `webServer` starts it (except when `logic` is the only project asked for); when one is already running, it's reused (outside CI).
  - **Port 8100:** the built app (with the SPA fallback), the real Netlify functions run in-process (`/api/*`, `/r/<id>`), and the fake Stripe checkout and portal pages.
  - **Port 8101:** a fake Supabase (REST, RPC, auth with email codes, realtime over WebSocket) and the control API under `/__e2e`.
  - The functions call fakes of the Claude API (`anthropic.ts`), Stripe (`stripe.ts`), and recipe sites, YouTube, Instagram and Instacart (`outside.ts`).
  - The functions are loaded as ES modules, so they get their own copy of `server/*.ts`, apart from the one the harness imports. To clear the server's settings and account-switch caches when a test changes them, the harness goes through `caches.mts`, which loads the functions' copy.
  - After changing anything in `e2e/server`, stop the running harness so the next run starts a fresh one.
- **Namespaces.** Each test gets its own namespace (the `x-e2e-ns` header on every request from its browser). Tests run in parallel without seeing each other's users, households, settings or scripted AI answers.
- **`e2e/support/control.ts`** is the test side of the control API. It can:
  - make users, sessions, admins and plans;
  - read and write tables;
  - queue AI answers or failures;
  - fail or delay Supabase requests;
  - take Stripe down;
  - set function env vars;
  - read the one-time email codes.
- **`e2e/support/fixtures.ts`** gives every test:
  - `app` (helpers in `app.ts`: `start`, `open`, `nav`, `addFood`, `addTaste`, `signIn`, `injectSession`, `createHousehold`, `joinHousehold`, …);
  - `t` (the app's own translations, in the project's language);
  - `control`, `newDevice` (another browser in the same namespace), `allow` and `watch`.

## Rules the fixture enforces

- **No errors in the browser.** A test fails on:
  - an uncaught error or unhandled promise rejection;
  - a console error or warning;
  - a failed request.

  The only exceptions:
  - `KNOWN_NOISE` in `fixtures.ts`, where each entry names its finding;
  - messages a test provokes on purpose and allows with `allow(/…/)`, with a comment saying why.
- **No outside requests.** Requests to anything but ports 8100/8101 are answered by the fixture (images, linked pages, Open Food Facts) and recorded in `watch.external`. A request to the live Supabase project fails the test.
- **Dialogs** are answered yes and recorded in `watch.dialogs`. That covers the app's own yes/no dialog on the web (`components/ConfirmHost`, recorded as `confirm: <title>\n\n<message>`) and any browser `window.alert`/`confirm`/`prompt`. Set `watch.dialogAnswer = 'dismiss'` to say no, or `'leave'` to answer the app's dialog in the test. The app's dialog is answered as soon as it shows, so check `watch.dialogs` with `expect.poll` or after what the answer changes.

## Writing tests

- Find elements the way a person does: `getByRole`, `getByText`, `getByLabel`, `getByPlaceholder`. Take the words from `t('key')`, so a test works in both languages. Don't add `testID`s to the app for a test.
- No fixed sleeps. Wait for what the person would see (`expect(…).toBeVisible()`, `expect.poll`).
- react-native-web drops `accessibilityState`; only `aria-*` props reach the page. Chips say whether they're on with `aria-pressed`, the sidebar marks the open screen with `aria-current="page"`, checkboxes use `aria-checked` and expanders `aria-expanded` (`src/components/a11yState.ts`). `setting()` in `settings.spec.ts` waits for `aria-pressed`.
- Inactive tab screens stay mounted, so their text counts in `getByText` and in `document.body.innerText`. Scope locators to the card or screen you mean.
- On the web those screens are marked `inert`, which Playwright's role queries don't skip: `app.button`, `app.link`, `app.heading` and `app.foodRows` leave them out, and `locator.and(page.locator(LIVE))` does the same for any locator.
- **Before a reload or `page.goto`:**
  - wait for the app to confirm a save ("Added 1 to your shopping list"); a reload can cut off a write still in flight;
  - wait for the address after a click that navigates (`toHaveURL`). Going back to a tab steps back through the browser history a moment after the screen draws, and a `page.goto` started before then is cancelled (`net::ERR_ABORTED`). `app.nav()` already waits.
- **Dates.** `page.clock.setFixedTime(date)` before the first navigation fixes the browser's clock (`food.spec.ts` › dates, `plan.spec.ts`). A clock ahead of real time makes every session look expired, so supabase-js refreshes it on each page load. As with Supabase, the fake keeps the old access token valid until it expires, and a used refresh token still works for 10 seconds (GoTrue's reuse interval), so a reload in the middle of a refresh doesn't sign anyone out.
- **Scripted AI ideas for Tonight.** Tonight's Meal chip starts on the time of day (breakfast before 11 am, lunch until 3 pm, then dinner, New York time) and hides AI ideas that don't suit it. Tag the recipes in a `control.ai('recipes', …)` answer with `MEAL_ASKED` (`support/control.ts`): the fake puts in the meal the app asked for, as its own answers do. Fixed meal tags make a test pass or fail by the hour.
- **A test that shows an open bug** calls `bug('E2E-0xx')` (or `bug('E2E-0xx', condition)`). That's `test.fail()` naming the finding. When the bug is fixed, Playwright reports the test as "unexpectedly passed": delete the `bug()` line. Never use `bug()` for a flaky test.
- **Logic tests** import from `src/domain` directly. Use `e2e/logic/seeded.ts` for random inputs, so a failure can be replayed from its seed.

## Output

Screenshots of failures and the `browser-problems.txt` attachments go in `e2e/.results/`; the CI HTML report goes in `e2e/.report/`. Both are git-ignored.
