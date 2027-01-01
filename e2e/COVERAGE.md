# E2E coverage matrix

What the Playwright suite drives, where, and what it doesn't. Checked against be47024.

**Status:**
- **✓** covered, passing.
- **✓ (was E2E-0xx)** covered by a test that found that bug; the bug is fixed and the test stays as a regression test.
- **✗ E2E-0xx** covered by a test that fails today because of that finding. The test calls `bug('E2E-0xx')`, which is `test.fail()`, and its comment says what's wrong. None are open now.
- **~** partly covered (the note says what's missing).
- **–** not covered (the note says why).

**Projects** (`playwright.config.ts`):

| Project | What runs | Tests |
|---|---|---|
| `logic` | Pure domain code from `src/domain`, no browser (`e2e/logic`) | 158 |
| `mobile` | Every UI and API test, 390×844, English (`e2e/tests`, all but `@full`) | 352 |
| `desktop` | Tests tagged `@desktop`, 1280×800 sidebar layout | 64 |
| `es` | Tests tagged `@es`, phone, `es-MX` browser | 62 |
| `full` | Tests tagged `@full`, only with `E2E_FULL=1` (`npm run e2e:full`) | 20 |

Every browser test fails on:
- an uncaught error or unhandled rejection;
- a console error or warning;
- a failed request;
- any request to the live Supabase project.

The only exceptions are `KNOWN_NOISE` in `e2e/support/fixtures.ts` (empty now; E2E-020 is fixed), and messages a test provokes on purpose, which it allows with `allow(re)` and a comment saying why.

Fixed settings:
- Time zone: America/New_York.
- Date: tests that depend on it fix the clock with `page.clock.setFixedTime`; the plan, dates and Who's cooking tests do.

---

## 1. App shell, navigation, deep links (`navigation`, `smoke`)

| Workflow / state | Spec › test | Projects | Status |
|---|---|---|---|
| First launch opens setup; Skip lands on Tonight | smoke › first launch… | mobile, desktop, es | ✓ |
| A link opened on a first launch (a shared recipe) shows its page; setup waits until you go back to Tonight | smoke › a link opened on a first launch… | mobile, desktop, es | ✓ (was a regression from Tonight being mounted under linked screens) |
| README quick-add line fills My Food and survives a reload | smoke | mobile | ✓ |
| Every route by URL draws its screen: the tab screens, `/recipe/<id>`, meal prep, scan, import, videos, household, recipes, new-recipe, import-list, cook-with, report, spending, all 12 admin pages (Recipe bank aside), store-meals, simple-meals, drinks, collections, my-plan, setup, `/i/<code>` | navigation › routes by URL (35 tests) | mobile, desktop, es | ✓ |
| `/cook/<id>` opens cook mode, and Exit leaves it; `/cook/<bad id>` says not found and Back works | navigation | mobile | ✓ |
| `/recipe/<id>` for unknown, emoji, `<b>`, quoted, `../..`, Arabic and very long ids: waits, then says not found with a way to Tonight | navigation (6 tests) | mobile | ✓ (was E2E-023) |
| Unknown route: an in-app not-found screen | navigation | mobile, es | ✓ (was E2E-006) |
| Each tab opens its screen and keeps its place; sidebar entries on wide screens | navigation › getting around | mobile, desktop | ✓ |
| Sidebar's Spending item opens Spending and is marked current there; switched off in Admin → Features, it goes | navigation › getting around | desktop, es | ✓ |
| Stack screens opened from Taste go back to Taste; header back button names its target | navigation | mobile | ✓ (was E2E-022) |
| A stack screen opened by URL in a new tab (the first still open) has a way back | navigation | mobile | ✓ (was E2E-005) |
| Wide screens: headings and tab titles | navigation | desktop | ✓ (was E2E-021) |
| Tab buttons named once, without emoji | navigation | mobile | ✓ (was E2E-024) |
| Chips, tabs and sidebar say which one is chosen; steppers say when they can't go further | navigation, settings | mobile, desktop | ✓ (was E2E-051) |
| Resizing across 900 px switches tab bar ⇄ sidebar | navigation | mobile | ✓ |
| Deep-link parameters: `?ask=` (runs once, signed in), `?servings=` / `?batch=` (clamped), `?count=` / `?kind=` on Simple meals (odd values ignored), `?q=` on Collections, `?checkout=success/cancelled` on My plan, `/i/<code>` | ai, settings, library, allergies, billing | mobile | ✓ |

## 2. First-run setup

| Workflow | Spec | Status |
|---|---|---|
| Skip setup | smoke | ✓ |
| Several allergies chosen in setup (dairy + shellfish + peanuts chips), then every surface checked | allergies › several allergies at once… | ✓ |
| Staples step, Add food step, Back between steps, "Run setup again" | – | – Not driven (time). Their results are covered through Taste (allergies) and My Food (quick add). |

## 3. My Food (`food`, `data-safety`, `smoke`, `offline`)

| Workflow / input | Spec | Status |
|---|---|---|
| Add stays off for empty and whitespace-only text | food | ✓ (mobile, es) |
| Quick add: 21 inputs (lists, "and", case, spaces, emoji, "2 dozen", Spanish, Arabic, ghee, eggplant, decimals with `.` and `,`, ½, 1/2, 1 1/2, negative, "½ dozen", "a dozen and a half", "use by tomorrow", `<b>`) | food › quick add | ✓ (was E2E-030) |
| Script tags shown as text, never run | food | ✓ |
| Very long names | food | ✓ (was E2E-033) |
| The same food twice in one go | food | ✓ (was E2E-031) |
| Double-click Add | food | ✓ (was E2E-034) |
| Enter adds; the chosen place is used (Freezer) | food | ✓ |
| Pasting a multi-line list | food | ✓ (was E2E-032) |
| Food bought again is one entry with the total; opened, each purchase has its day and its own date, and is used up on its own | food › changing food | ✓ (mobile, desktop, es) |
| Used it, Tossed, Delete stay off after a reload; move to freezer pushes the date out; search by part of a name, and no match | food › changing food | ✓ |
| Yes/no questions on the web use the app's own dialog, never the browser's: Delete on a food asks; Escape and a tap outside keep it; the dialog's Delete deletes it | food › changing food | ✓ (mobile) |
| Dates: "use by Jan 9", "best by 1/20" with a fixed clock | food › dates | ✓ |
| A date just before New Year | food › dates | ✓ (was E2E-047) |
| After Tossed, "What happened?": a reason, Skip; the Food report's Why food gets tossed (past/before its date, where it was, how much was left, what you said), by kind of food, and History | food › Food report | ✓ (mobile, desktop, es) |
| Food report's Use these soon: food near its date only, and Find recipes that use them opens Cook with these | food › Food report | ✓ |
| Spending page: locked on the free plan with See plans; a paid account types a price, sees it this month and on the Food report, fixes it and takes it out | food › Spending page | ✓ (mobile, desktop, es) |
| Spending report: a year of household prices (synced in) → bars by month with the usual month and a table, this month by kind against the usual month (more / less), a kind's groups, another month by tapping its bar, the last 12 months, in-store vs delivery with trips and a trip's cost, top foods, habits, a price in another currency named as not counted, the coverage note | food › Spending report | ✓ (mobile, desktop, es) |
| Which store is cheaper (last 12 months): milk by the gallon at two stores (2 prices each) → the cheaper store, both middle prices and how much less; ground beef per lb against the store's own Instacart orders, marked delivery; eggs with one Aldi price → Too few prices to say, based on 1 price; bread with no size not compared; the store most money goes to, and online orders as their own store | food › Spending report | ✓ (mobile, desktop, es) |
| Groceries vs eating out: on the free plan the card and Add a meal out stay open while the rest of Spending is locked; a meal out is added (kind and how), shows this month at 100%, its total is fixed and it's taken out | food › Spending page | ✓ (mobile, desktop, es) |
| Eating out made paid in Admin → Features hides the card on the free plan, a paid account sees it; switched off, the card goes live | food › Spending page | ✓ (mobile, desktop, es) |
| A price and a meal out typed on a paid account → this month's eating-out share and the tax-and-tip note | food › Spending page | ✓ (mobile, desktop, es) |
| Four months of household prices and meals out (synced in) → this month's share, "down from" the earlier months' average, the chart read out, the month table, recent meals with how many each fed | food › Spending report | ✓ (mobile, desktop, es) |
| My food → Not groceries on a food from a receipt: the food and its price go (Spending shows 2 lines); plain Delete keeps the price | food › Receipt saved | ✓ (mobile) |
| Where it went: eating out: restaurants by spend and share (12 months: Chipotle 79% over 3 visits, Thai Basil 21%); a restaurant opens to its visits, a visit to what was bought, its total fix and Remove; a scanned receipt's lines show with their prices | food › Spending report, Spending page, Restaurant receipt | ✓ (mobile, desktop, es) |
| Restaurant receipt: the Chipotle receipt → Eating out card with $34.95 (tax included), no Add to My food; saved; the same receipt again warns it's saved; My food stays empty | food › Restaurant receipt | ✓ (mobile) |
| Two screenshots of an emailed receipt → one AI request with both | food › Restaurant receipt | ✓ (mobile) |
| AI not sure → asks groceries or eating out; switches both ways in one tap | food › Restaurant receipt | ✓ (mobile) |
| Online order: Spending → Read an online order, pick 2 screenshots → one AI request with both, store "Safeway · Instacart", prices and food total to check, add → "Added 3 items", See spending back to Spending with one trip, 3 foods on My food | food › Online order | ✓ (mobile, es) |
| Receipt saved: the Scan screen stays, says how many were added and offers See spending (free plan: Spending shows its lock); Spending switched off: no link, Go to My food opens the 3 foods | food › Receipt saved | ✓ (mobile, es) |
| Food added just before a reload is kept | data-safety | ✓ (mobile, es) |
| Food added while the first launch is still saving the recipe bank | data-safety | ✓ (was E2E-045) |
| Used up / tossed survive a reload | data-safety | ✓ |
| Works with no connection | offline | ✓ |
| Select → Cook with these → `/cook-with?ids=` → Dinner | allergies (sweep) | ✓ |
| Share what's in my kitchen, edit an item's amount/date/place by hand, group by place, Running low | – | – Not driven (time). |

## 4. Tonight (`ai`, `allergies`, `settings`, `offline`)

| Workflow / state | Spec | Status |
|---|---|---|
| Empty kitchen (seasonal picks) vs stocked | allergies (each sweep checks both) | ✓ |
| Search box: top matches, Enter → Collections `?q=` | allergies, offline | ✓ |
| "Get fresh ideas" (AI) signed in: ideas show and use one of the day's requests | ai | ✓ (mobile, desktop, es) |
| AI signed out: asks you to sign in, nothing sent | ai | ✓ |
| Free plan's 3 a day: the 4th is refused, not counted, and Your plan shows 3 of 3 | ai | ✓ |
| Every failure of the Claude API (10 kinds) and of our server (13 kinds), each followed by a working retry | ai (23 tests) | ✓ (was E2E-038, 039, 041) |
| Network failure while asking; the error shows once | ai | ✓ (was E2E-040) |
| "Thinking…" state; a double click sends one request | ai | ✓ |
| Typed request is sent; odd text is safe | ai | ✓ |
| AI ideas the app drops (all had an allergen) are explained | ai | ✓ (was E2E-042) |
| Admin controls reach Tonight: Pause AI (with the Spanish message in Spanish), default message, spending cap reached / not reached, AI made paid → lock with a way to plans, paid account keeps it | ai › admin controls reach the app | ✓ (mobile, es) |
| A feature switched off, then testers only, while Tonight is open: the lock says why without a reload; a tester gets it after the next start | ai › admin controls reach the app | ✓ (mobile, es) |
| An account the admin blocked from AI: the lock says why, the admin's note never shows, nothing is sent | ai › admin controls reach the app | ✓ |
| A dislike ranks dishes with that food lower (dinner) | settings | ✓ |
| Filters (meal, time, ingredient count, Buy up to N, kind of recipe, Made with…), Lighter/Classic/Hearty on Tonight, leftovers, Want to cook card | – | ~ Each is on screen during the allergy sweeps (no allergen may show), but their own effect isn't checked. |

## 5. Recipe page and cook mode (`settings`, `navigation`, `offline`, `library`)

| Workflow | Spec | Status |
|---|---|---|
| Servings stepper: scales amounts (¼ → ½ cup), stays at 1 or more | settings | ✓ |
| `?servings=` 100 → 48; 0, -3, abc → 2; 2.6 → 3; `?batch=99` → 24 | settings | ✓ |
| US ⇄ metric amounts and oven temperature (425°F ⇄ 220°C) | settings | ✓ |
| Version a recipe opens with: goal Cut → Lighter, Bulk → Hearty, Maintain → Classic | settings | ✓ |
| Protein first: opens a not-yet-high-protein recipe at its high-protein version; high-protein dishes stay Classic | settings | ✓ |
| "Add N missing to shopping list" (recipe, drink, store meal, simple meal) | offline, library | ✓ |
| Allergen notice on a saved recipe with an allergen | allergies | ✓ (was E2E-053) |
| Cook mode open / Exit | navigation | ✓ |
| Share opens Already Dinner's own share menu: a bank recipe's public link (Copy link, Facebook opens with the link; Messages and More hidden on Linux Chromium), a built-in recipe as text (Copy, no social sites), Escape closes | sharing | ✓ |
| Rate, favorite, Want to cook, notes, "I made this", swaps, AI high-protein rewrite in the UI, cook mode steps and timers | – | – Not driven (time). The high-protein route is covered at the API (§12). |

## 6. Week plan (`plan`), daytime plans, Who's cooking

All plan tests run with the clock fixed at Wed 2027-03-10 15:00 UTC.

| Workflow / state | Spec | Status |
|---|---|---|
| "Plan my week" waits for food, and says so | plan | ✓ (mobile, desktop, es) |
| Dinners for 7 nights, kept after a reload | plan | ✓ (mobile, desktop) |
| The last meal left on stays on; leftovers for lunch needs lunch and dinner; meal-times text | plan | ✓ |
| Breakfast + lunch + dinner with leftovers: "Leftovers: X" is the night before's dinner, cooked double; kept after a reload | plan | ✓ |
| Swap, skip, plan this meal, night off, plan this night; kept after a reload | plan | ✓ |
| Turning lunch off drops lunches and double batches; on again brings them back | plan | ✓ |
| Re-plan starts over with the same meals | plan | ✓ |
| Two days later the past days are gone ("Today" is Friday's); a week later it offers a new plan with the same meals | plan | ✓ |
| To buy this week goes on the list once ("Up to 3") | plan | ✓ |
| Who's cooking: a person you cook for can be picked ("Cook: Mia"), kept after a reload, and the other household member sees it within 20 s | plan › who's cooking | ✓ |
| The plan never shows an allergen | allergies (sweep) | ✓ |

## 7. Library: Simple meals, Drinks, Store meals, Collections, Meal prep, Trip mode (`library`, `allergies`, `collections`, `meal-prep`, `trip`)

| Workflow | Spec | Status |
|---|---|---|
| Simple meals: the count chips add up (50 = 16 + 25 + 9), and each kind and count filter shows only its dishes | library | ✓ (mobile, desktop, es) |
| Simple meals: filters stay after opening a dish and coming back; odd `?count=`/`?kind=` ignored | library | ✓ |
| Simple meals with food: makeable now, "Worth picking up" unlock → + List → list → the dish becomes ready | library | ✓ |
| Drinks off by default; turning them on in Taste | library | ✓ (mobile, desktop, es) |
| Zero-proof: make now, one away ("Just need grenadine"), no cocktails, a cocktail link says "Not shown here", add missing → list | library | ✓ |
| All drinks asks your age: No keeps zero-proof, Yes adds cocktails, never as an unlock, Zero-proof filter, kept after a reload | library | ✓ |
| Drinks never show as food (Tonight, search, collections, plan) | library | ✓ |
| A dairy allergy hides drinks with milk or cream | library | ✓ |
| Store meals: "I shop here" → "✓", "+ List (n)" adds under that store, kept, list shows the store | library | ✓ |
| Store meals: add your own Trader Joe's meal (needs a product), recipe shows each product's store, edit keeps the boxes, it shows under "Your Trader Joe's meals" after a reload, "+ List (3)" adds under the store | library | ✓ |
| Store meals for every store, Collections, Meal prep, Simple meals with each allergy | allergies (sweep) | ✓ |
| Opened by address: no allergen even for a moment | allergies | ✓ (was E2E-052) |
| Your own collections: make one, add from search, ✕ out and Undo, rename and change icon, kept after a reload, delete (asked first; the recipe stays) | collections | ✓ (mobile, desktop, es) |
| Your own collections: add from a built-in one; the built-in one offers no add, edit, delete or ✕ | collections | ✓ |
| "Add to collection" on a recipe: a meal-prep dish is already in 🥡 Meal prep ("In 1 collection"); make one there ("In 2 collections"), take it out again | collections | ✓ (mobile, desktop) |
| "Write a recipe" from a collection: it's picked on the form, Want to cook isn't, and the saved recipe is in it | collections | ✓ |
| "Ideas with AI" on a collection: the prompt names it and what you asked; an added idea is saved to My recipes and stays after a reload | collections | ✓ |
| Meal prep plans from the 🥡 Meal prep collection (it says so); ✕ on a dish takes it out and the plan picks another, Undo puts it back | meal-prep | ✓ (mobile, desktop, es) |
| Meal prep page: search the collection card, a dish already in shows as in, add one ("Added by you (1)"), kept after a reload; See all opens it on Collections with no Edit or Delete; take it out there; Plan a prep day goes back | meal-prep | ✓ (mobile, desktop, es) |
| Collections: 🥡 Meal prep leads Your collections and the "Make your own" invitation stays; a recipe page puts a dish in it from Add to collection | meal-prep | ✓ |
| Trip mode: leave today for 7 nights with chicken, lettuce, mushrooms and rice; the day you're back shows 7 days on, and picking 9 days on sets 9 nights → chicken under Freeze it with its how-to, mushrooms under Cook it then freeze, lettuce under Give it away, 3 won't last; Freeze it moves the chicken (2 left); Save my trip → Tonight shows the trip | trip | ✓ (mobile, desktop, es) |
| Web recipes, Find on my sites: the two foods expiring soonest start on; each food chip turns only itself on and off, down to none ("Using: anything") | library | ✓ (mobile, es) |

## 8. Shopping list

| Workflow | Spec | Status |
|---|---|---|
| Items arrive from a recipe, a drink, a simple meal's unlock, a store meal (under the store), and the plan's To buy (once) | library, plan, offline | ✓ |
| Typed items (with budget mode: the budget bar "of $100") | settings | ✓ |
| Check off, clear checked, move to My Food, Running low, Send to (Walmart, Instacart, Copy, Share) | – | – Not driven (time). The Instacart/Walmart fakes exist in the harness (`control.social`). |

## 9. Taste & settings (`settings`, `allergies`)

| Setting | Spec | Status |
|---|---|---|
| Language: Spanish at once and after a reload, on other screens; Automatic follows the browser; English chosen in a Spanish browser | settings | ✓ (mobile, desktop, es) |
| Appearance: Dark at once and after a reload; System follows the browser's light/dark | settings | ✓ |
| Units: Metric / US | settings | ✓ |
| Goal: Cut / Bulk / Maintain | settings | ✓ |
| Protein first | settings | ✓ |
| Budget mode on/off, weekly budget, Cheap eats | settings | ✓ |
| Allergies typed and by group, with other names and sound-alikes | allergies, ai, logic | ✓ (was E2E-043, 044, 048) |
| Dislikes (ranking) | settings | ✓ |
| Cooking for: a person with an allergy brings it along; removing a person asks first | allergies | ✓ (was E2E-035) |
| Drinks: Off / Zero-proof / All drinks | library | ✓ |
| Likes, staples, restaurants, sites, creators, kitchen gear, reminders, takeout cost, protein target, weigh when baking | – | – Not driven (time). |

## 10. Accounts, households, sync (`household`, `offline`, `plan`, `data-safety`)

| Workflow / state | Spec | Status |
|---|---|---|
| Email code sign-in, kept after a reload, sign out | household | ✓ (mobile, desktop, es) |
| Wrong code; a second code right away (throttled) explains the wait; malformed email; "Use a different email" | household | ✓ |
| Create with a blank name ("Our kitchen"), 6-character code, kept after a reload | household | ✓ (mobile, es) |
| Names capped at 40 / 60 | household | ✓ |
| Join: wrong code; right code in any case and with a dash | household | ✓ |
| Food added on one device shows on the other without a reload, both ways | household | ✓ |
| Create during the first launch's recipe bank save | household | ✓ (was E2E-037) |
| Leave asks first (the last one out deletes everything shared) | household | ✓ (was E2E-035) |
| Share invite without the Web Share API | household | ✓ (was E2E-036) |
| Portion sizes: a very large adult (you) and a smaller adult without an account need 2.3 servings on a recipe; the other member sees both sizes | household › portion sizes | ✓ |
| Size helper: 6'5", 250 lb, 35, light exercise → about 3,000 calories, Very large adult; Use picks it and it's kept after a reload (what was typed isn't); losing weight → 2,500, Adult; an average-size man (5'10", 180 lb) → 2,400, Adult; a typo is questioned; metric asks for cm and kg | settings | ✓ |
| Owner and member: cook assignments sync | plan | ✓ |
| Offline in a household: nothing lost, the next change uploads it | offline | ✓ (mobile, desktop) |
| Offline in a household: uploads when the connection comes back | offline | ✓ (was E2E-054) |
| Two tabs at once: both work, food added in either shows in the other without a reload; the first closes and the second carries on with everything | data-safety | ✓ |
| Sharing toggles, kids' portions, "your turn" rotation, joining a second household, sessions expiring mid-use | – | ~ Token refresh runs in the plan tests (a fixed clock ahead of the session makes supabase-js refresh at once); the rest isn't driven. |

## 11. Plans, billing, invites (`billing`, `ai`)

| Workflow / state | Spec | Status |
|---|---|---|
| Signed out: My plan asks you to sign in, links to Household | billing | ✓ |
| Free → Yearly → Start 7-day free trial → fake Stripe Checkout → Back: "cancelled", still free, no subscription | billing | ✓ (mobile, desktop) |
| … → Pay: webhook through the real billing code, "Individual plan · ✓ Free trial", yearly price | billing | ✓ |
| Manage subscription → portal → Cancel: free again, and no second trial ("Upgrade") | billing | ✓ |
| Stripe down: a message, and Upgrade works once it's back | billing | ✓ (mobile, es) |
| Stripe down, in Spanish | billing | ✓ (was E2E-055) |
| Invite a friend: link on My plan; the friend opens it signed out, signs up, and gets a free week; the host gets one too ("1 free week earned"); a second use and your own link are refused | billing | ✓ (mobile, es) |
| An invite the server applies after My plan has loaded (held 3.5 s): My plan loads the plan again and shows the free week, not "Free plan" | billing | ✓ (mobile, es) |
| A broken invite link says so and still opens the app | billing | ✓ |
| Free-plan AI quota; paid-only features (lock, 402) | ai | ✓ |
| Family plan checkout, gift time, invite caps per year, past_due | – | ~ Family and gifts are covered from the admin side (admin › an account); the rest isn't driven. |

## 12. AI routes: every route's error shapes (`ai-routes`, `ai`)

Each of the 7 AI routes is called with a valid request from a paid account: recipes, high-protein, receipt, food-photo, find-recipes, parse-items and read-recipe-text.

For each route, the tests check:
- a success, which counts against the allowance;
- the AI declining: a 422 with words for that screen; it counts, since the AI read the request;
- each failure of the Claude API: 429, 500, 529, timeout, dropped connection, text that isn't JSON, empty text, and JSON of the wrong shape (find-recipes only for the first five; its answer is a tool call). Each must give a message a person understands and no raw programming text. A request the API turned away or that never reached it (429, 500, 529, dropped connection) is given back; one the AI answered or timed out on counts, because it was paid for.

For each route, also: an account the admin blocked from AI is refused (403) before anything is counted or sent to the AI; switched off it's refused for everyone; testers only, it's refused for all but testers, and a tester's request works and counts.

81 tests. ✓ (was E2E-039 in 7 of them, E2E-041 in 32). Tonight's screen shows the same messages for /api/recipes (ai.spec).

Not covered at the API: the non-AI outside routes (fetch-recipe, youtube-search, youtube-channels, youtube-video, instagram-post). The harness can fake their sites (`control.site`, `control.social`). youtube-search and youtube-video are driven from the Recipe videos screen (`videos`, 2 tests): results say which videos have a written recipe, and a video without one (found up front, or after "Get recipe") gets an AI-written recipe for its dish, saved with the AI-written label.

## 13. Allergies: a hard filter (`allergies`, `ai`, `logic`)

| Surface / case | Spec | Status |
|---|---|---|
| Dairy, peanuts, shellfish, eggs and gluten, each on its own, on these surfaces: Tonight (empty and stocked), Tonight's search, Collections' search, Simple meals, Collections, Meal prep, Store meals at every store, Cook with (dinner) and the week plan | allergies (5 sweeps) | ✓ |
| Several allergies at once, chosen in setup | allergies | ✓ |
| Every other group (tree nuts, nuts, fish, soy, sesame, wheat) and the Spanish names (lácteos, mariscos, cacahuate, huevo, pescado, soya, ajonjolí, trigo, frutos secos), the same sweep | allergies `@full` (15) | ✓ |
| The 5 main groups on a wide screen | allergies `@full` (5) | ✓ |
| A screen opened by its address, watched with a MutationObserver from the first paint | allergies | ✓ (was E2E-052) |
| Saved recipes (Liked, Favorites, the recipe page) say they have an allergen | allergies | ✓ (was E2E-053) |
| A person you cook for brings their allergy; removing them asks first | allergies | ✓ (was E2E-035) |
| Typed "milk"; plurals ("almonds", "cashews"); "shrimp" vs prawns | allergies, ai | ✓ (was E2E-044, E2E-043) |
| AI ideas: an idea with an allergen is never shown, even when the AI ignores the rule; other names (ghee, paneer, orzo, couscous, prawns, miso, hummus, mayonnaise, satay, anchovies) are hidden; sound-alikes (butternut squash, coconut milk, eggplant, buckwheat, nutmeg) still show; all ideas unsafe → Tonight says so | ai › allergies and AI (17) | ✓ (was E2E-042) |
| Drinks with milk or cream under a dairy allergy | library | ✓ |
| Pure logic: groups, Spanish names, free-from labels, typed allergies (35 rows), whole-food matching, seeded random properties, the hard filter over the whole library (6 seeded kitchens × every group) | logic › allergy, hardFilter | ✓ (was E2E-043, 044; E2E-048 for names typed in the plural or in Spanish, while a name typed alone still matches anywhere) |

## 14. States, persistence, time

| Case | Spec | Status |
|---|---|---|
| Signed out / signed in / admin / not admin / household owner and member / free, trial, paid, free week | household, admin, billing, ai, plan | ✓ |
| Offline: My Food, Tonight, search, a recipe, the list; AI says it can't reach the AI; everything kept after reconnecting and reloading | offline | ✓ (mobile, desktop) |
| Reload after writes: food, settings (language, appearance, drinks, store), plan, cook assignment, sign-in, household | food, settings, library, plan, household, data-safety | ✓ |
| Two tabs | data-safety | ✓ |
| Fixed clocks: days away, expired across New Year, the plan two days and a week later | food, plan | ✓ (was E2E-047) |
| Time zones other than America/New_York, DST changes | – | ~ The logic tests for dates take the date as an argument; the UI runs in one zone. |

## 15. Admin (`admin`)

| Workflow | Status |
|---|---|
| Signed out: asks to sign in, shows nothing else (mobile, desktop) | ✓ |
| Not the admin: "Not available", and the database refuses too | ✓ |
| Overview stats, opens every section but Recipe bank (mobile, desktop) | ~ Recipe bank isn't opened: the fake Supabase has no `admin_bank_*` functions |
| People: newest first, search by part of an email, odd searches, no match | ✓ |
| An account: give paid time (number checks) and end it, shown in the log; reset today's AI requests; unknown or non-id account | ✓ |
| An account: Tester and AI block saved (blocking asks first), both in the log; unblocking doesn't ask; an admin can't be blocked | ✓ |
| Delete account: typed email (any case), asked first; their subscription cancelled and Stripe customer deleted; they leave a shared household; sign-in, billing row and switches gone; the log line has no email | ✓ |
| Delete account isn't offered for yourself or another admin; the server refuses both, a wrong email, someone who isn't an admin, and no sign-in | ✓ |
| Plans & limits: a bad number is refused with where it is; a good one is saved | ✓ |
| Features → Free and paid: making AI ideas paid is saved for the server | ✓ |
| Features → Free and paid and "When to offer AI ideas" opened directly | ✓ (was E2E-050) |
| Features → On, testers only, or off: opened directly it shows what's saved; switching one off asks first and keeps the rest | ✓ (was a bug in the new page: it showed everything On) |
| AI: pause asks first and shows the state; the cap checks its number | ✓ |
| Invites: a bad number is refused; turning invites off is saved | ✓ |
| Billing and Revenue load from (fake) Stripe (mobile, desktop) | ✓ |
| Activity log: empty, then lists a change with who made it | ✓ |
| Stats → What people look for (`interest`): a search that finds nothing is counted once it stays on screen, not the words typed on the way, nothing with a digit, and the stored row has no account id or email; the card shows a term 3 people asked for and hides one 2 people did | ✓ |
| Stats → What people look for before migration 0025: the app asks once, then stops for the session; the card says to run it | ✓ |

Switches reaching the app and the server are in §4 and §12: a feature switched off or open to testers only while the app is open (it updates without a reload), a blocked account, and every AI route refusing each before anything is counted.

## 16. Pure logic (`logic` project, no browser)

| File | What | Tests |
|---|---|---|
| `allergy.spec.ts` | Groups, Spanish names, free-from labels, typed allergies (with E2E-043/044/048 rows), whole-food matching, recipes, seeded random properties | 67 |
| `hardFilter.spec.ts` | Every built-in recipe that passes an allergy names none of its obvious foods (an independent word list); every group hides some recipes, never all; 6 seeded random kitchens × every allergy group: Tonight's suggestions, the week plan (dinners, breakfasts, lunches, treat), list suggestions and unlocks break no allergy | 8 |
| `foodText.spec.ts` | Quick add (36 inputs, with E2E-030/031/033/046 rows), amounts and units (E2E-049), dates on food (E2E-047), money, limits and restocking | 55 |
| `simpleMeals.spec.ts` | What counts as free food (19 rows); optional and free not counted; 8 seeded kitchens: sections add up, counts and kinds sum, missing items consistent, unlocks ≥ 2 and in "one away", no allergen, filters partition | 28 |

`e2e/logic/seeded.ts` is the seeded random generator. A failing seed is printed, so it can be replayed.

---

## Not covered, and why

- **Native builds (iOS/Android).** The suite runs the web export. Native-only paths aren't exercised: camera and barcode scanning, the share sheet, notifications, "manage on the web" notices, SQLite on device.
- **Scan.** Barcode (needs a camera), receipt photo, food photo: the screen opens. The receipt and food-photo routes are covered at the API (§12). A food photo (Replace, Combine, Undo), online order screenshots and a receipt photo are driven end to end (food › Food photo, food › Online order, food › Receipt saved).
- **Web recipes and videos.** Find on my sites, fetch a recipe page, YouTube and Instagram: the screens open, Find on my sites' food chips are driven (§7), and find-recipes is covered at the API. YouTube search, its written-recipe hints and the AI-written fallback are driven (`videos`, §12). The site search itself, page-fetching, a successful "Get recipe" and Instagram aren't driven.
- **Import a list, the rest of the Food report** (trend, money, cooking, tips: unit-tested in `__tests__/insights.test.ts`), **New recipe, Meal prep's servings, buy-per-dish and treat options, cook mode steps and timers, recipe actions** (rate, favorite, notes, I made this, swaps). Not driven (time). Their screens open by URL and from the sidebar.
- **Shopping list actions** (check off, clear, move to My Food, Send to…) and **Running low**. Not driven (time).
- **Taste settings without a visible effect elsewhere**: likes, staples, restaurants, sites, creators, gear, reminders, takeout cost, protein target, weigh when baking. Not driven.
- **Setup's other steps.** Not driven.
- **Real outside services** (Claude, Stripe, Supabase, Netlify, YouTube, Instagram, Instacart, Open Food Facts). Always faked: the suite is hermetic by design.
- **Newer admin and analytics features.** Admin → Recipe bank and the Testers list on Admin → Features aren't driven, and Admin → Content only opens. Feature counts (0018) are recorded by the fake Supabase but not checked. Analytics is off in the test build (no PostHog key), so the app's own pages don't send to PostHog here. `analytics-privacy.spec.ts` instead runs the app's real web client with the installed posthog-js on a page of its own, answers PostHog's endpoints itself, and checks that page views, `$identify` and session replay (its page addresses, recorded links and network requests) never carry a search, a restaurant, a pasted link or an invite code. `__tests__/analytics.test.ts` covers the scrubbing and `__tests__/analyticsClicks.test.ts` that clicks never send element text or attributes.
- **Visual regressions, performance, and a full accessibility audit.** Not in scope. Accessibility findings came from what the tests needed to find (E2E-021, 022, 024, 051).
