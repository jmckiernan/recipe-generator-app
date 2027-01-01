# Already Dinner

Called FridgeChef until January 2027. The on-device database, browser storage keys, package
names and the Netlify project (`fridgechef-0791`) keep the old name on purpose: renaming the
storage would lose people's saved data.

A mobile app that takes away the daily "what do I make?" decision. It knows what's in your
fridge, what's about to expire, and what you like, and tells you what you can cook tonight.

Built with **React Native + Expo** (iOS and Android from one codebase), on-device SQLite,
and Claude for fresh recipe ideas.

## What works today (Phase 1)

- **Quick add:** type `2 onions, milk, half a bag of spinach, a dozen eggs` and it's parsed.
- **Estimated expiry dates:** based on the type of food and where it's stored (fridge,
  freezer, or pantry). Shown as `~3 days`. Tap an item to enter the printed date instead.
- **Partial amounts:** "used half" an onion leaves ½ onion, and suggestions favor finishing it.
- **Tonight screen:**
  - Ranks what you can make, putting food that's about to expire first.
  - Filters: 15/30/45 minutes, 2- or 3-ingredient recipes, and "can buy 1–3 more" ingredients.
  - "No recipe needed" ideas (sandwiches, quesadillas, and so on).
  - "Freeze it" for meat that's about to turn.
  - "Worth picking up": the one ingredient that unlocks the most recipes.
  - "You might like": like onions → try shallots, with the reason.
- **I made this:** removes the ingredients from your food list after you confirm.
- **Cook mode** (recipe page → Start cooking): full screen, one big step at a time, an
  ingredient checklist scaled to your batch, tap-to-start timers for the times a step
  mentions, and the screen stays awake. It ends with "I made this".
- **Ingredient swaps:** a missing ingredient suggests a swap from food you have ("Out of
  buttermilk? Use milk + lemon"), never one with an allergen or something you dislike.
- **Star ratings, likes, dislikes:** these shape the ranking. **Allergies** are a hard filter,
  and groups like dairy, gluten, and nuts are expanded to the foods that contain them, under
  their other names too (ghee, orzo, prawns, miso, hummus). Food that only sounds like an
  allergen doesn't count: butternut squash and coconut milk aren't dairy, eggplant isn't egg,
  and buckwheat isn't wheat. "Gluten-free" clears a food for a gluten allergy but not a wheat
  allergy (it can be made with wheat starch); "vegan" clears it for dairy and egg. The lists
  are in `src/domain/taste.ts`.
- **Staples** (salt, oil, ...) are assumed on hand and don't count toward ingredient limits.
- **Nightly reminder** at a time you choose, listing food within your X-day window.
- **Weekly plan reminder** (off by default; Taste & settings): "Plan next week: 5 dinners ready
  from what you have; 4 things to buy" on the day and time you choose. A notification on phones
  (tap it to open the week plan), a dismissible card on Tonight on the web. When you plan
  breakfast or lunch too, it counts meals ("12 meals ready from what you have").
- **AI ideas (optional):** "Get fresh ideas" sends your food list and taste profile to Claude
  through the server in `server/`. It suggests creative combinations and cheaper versions of
  your favorite restaurants' dishes, then checks the results against your allergies again.

## Phase 2

- **Shopping list tab:**
  - Add items by typing, from a recipe ("Add 2 missing to shopping list"), from Tonight's
    "Worth picking up", or from meal prep.
  - Suggestions explain themselves: foods you regularly use up and are out of, ingredients
    that unlock the most recipes, and new foods you'd likely enjoy. Allergens are never suggested.
  - Check items off at the store, then tap **Home from the store** to move them into My Food.
- **Lighter / Classic / Hearty** on every recipe, with rough calories per serving:
  - Lighter swaps ingredients (beef → turkey, cream → Greek yogurt, and so on), cuts cheese
    back, and bulks the dish up with vegetables.
  - Hearty doubles the protein and adds toppings.
  - It never adds an allergen. It never sends you shopping for a swap: if you have the
    original ingredient, it keeps it and suggests a smaller portion.
- **Restaurant and bakery copycats:** cheaper homemade takes on dishes from Chipotle,
  Panera, Chick-fil-A, Taco Bell, Panda Express, and Starbucks, and on treats from
  Starbucks, Panera, Cinnabon, Crumbl, Magnolia Bakery, The Cheesecake Factory, and
  Auntie Anne's. When a restaurant or bakery is in your favorites, they rank higher and
  show the savings per serving. The "Copycats" collection gathers them all.
- **Leftovers:** after "I made this," say how many servings are left. Tonight shows
  "Eat your leftovers first" with a 4-day expiry and an "Ate one" button. Leftovers never
  count as raw ingredients.
- **Bakes keep on their own clock** (`src/domain/bakeKeeping.ts`): cookies 5 days on the
  counter, banana bread 4, muffins 3, cheesecake 5 in the fridge, cream pies and puddings 3.
  Cream cheese frosting or whipped cream moves a bake to the fridge. "Any leftovers?" says
  how long they keep, "❄️ Freeze them" saves them to the freezer instead (most bakes 3
  months, cheesecake 2; cream pies, custards and whipped cream aren't offered it), and drop
  cookies offer "Froze some dough for later?" (dough balls, 3 months, with how to bake them
  from frozen). A bake about to go shows "Freeze it" on Tonight, from the counter too, and so
  do bread, muffins and pastries.
- **Leftover remix:** Tonight's "Or turn it into…" offers 2-3 new dishes per leftover
  (roast chicken → chicken fried rice, chili → chili mac), from recipes the leftover covers
  an ingredient of, fewest extras first. Bakes count too: leftover cake → trifle or cake
  truffles, cookies → ice cream sandwiches, bread, banana bread or cinnamon rolls → bread
  pudding or French toast, plain rice → rice pudding. Sweet leftovers only go into sweet
  dishes and savory ones never into desserts. Allergies are respected; "I made this" uses
  it up.
- **Meal prep planner** ("Cooking for the week?" on Tonight):
  - Choose 2–5 dishes, how much you're willing to buy, and whether to make double batches.
  - It picks dishes with different proteins that use up expiring food, without counting the
    same food twice.
  - It shows total servings, a cooking order (longest dish first), and a combined shopping
    list.
  - **🧁 Make-ahead treat** (off unless you turn it on) adds one dessert or sweet bake,
    picked after the dishes from what they leave. Only treats that last as long as the
    prep (4 days) qualify: cookies, brownies, banana bread, bars, energy bites, cheesecake,
    frozen treats. Muffins, cakes and scones, which go sooner, come with "Freeze half on
    prep day and thaw it midweek". Puddings, cream pies, toppings and treats made to eat at
    once (sundaes, mug cakes) never qualify. The card says how it keeps, Swap offers
    another, and its shopping joins the list. Desserts are never one of the dishes.
- **Trip mode** (going out of town: "🧳 Going away?" on Tonight, **Going away** in the
  sidebar, or "Going away? Plan your food →" on My food). Pick the day you leave (a chip for
  today or the next six days, or a date up to 90 days ahead) and the day you're back (a date,
  or − and + for nights away, up to 60). Food in the fridge or pantry that
  won't last until the day after you're back (or is marked Use soon) is sorted; the freezer
  is left alone.
  - **Dinners before you go** are planned like the week plan, using that food first. A line
    lists what to buy for them, and "Add to shopping list" says what it added, with a link to
    the list.
  - The rest goes under **Freeze it** (with how: blanch, slice, portion, wrap flat),
    **Cook it, then freeze** (mushrooms, potatoes, sour cream), **Give it away** (lettuce,
    cucumbers, mayo, dips), **Past its date** (check it first) or **Fine until you're back**.
    **Freeze it** and **Freeze all** move food to the freezer with a new date, **Gave it
    away** and **Tossed** take it off My food, and **Recipes** opens recipes that use it.
  - How each food freezes is a hand-checked table (`src/domain/freezing.ts`), going by the
    last word of its name ("spinach dip" is a dip, "chicken broth" is broth). No AI: it's
    food-safety advice, so it's the same every time.
  - **Save my trip** keeps the dates on this device only (not shared with your household).
    Tonight then shows "Trip Fri 12/19: 6 foods to use or freeze" until you're back.
- **AI ideas** take a Lighter/Classic/Hearty style too.
- **Running low soon** (List tab): learns how often you buy each food ("milk about every 6
  days") from this device's history and suggests it a day or two before you usually run out:
  "Milk: you usually buy it every 6 days; last bought 5 days ago". The interval is the median
  gap between purchases (at least 3 purchase days; unusually long or short gaps are ignored),
  shown with a confidence level. One tap to **Add**, **Dismiss** (until you next buy it) or
  **Never for this item**. Anything already on the list or in good supply in My Food is left
  out. "Add these to the list automatically" is off by default. Fully offline: purchase days
  are kept in a local-only table (`restock_purchases`), and nothing new is synced
  (`src/domain/restock.ts`, `src/db/restock.ts`).

## Phase 3

- **Scan groceries** (My Food → "Scan barcode, receipt or photo of food"):
  - **Barcode:** point the camera at the package (or type the number). The product is
    looked up in [Open Food Facts](https://world.openfoodfacts.org), a free food database
    that needs no API key. You get the product name, a better expiry estimate based on its
    category, and nutrition per 100 g.
  - **Receipt:** take a photo and Claude reads it on your server. It expands
    abbreviations ("BNLS CHKN BRST" → chicken breast) and skips non-food lines. You
    untick anything you don't want, then add the rest in one tap. It also reads each
    line's price (see [Prices and spending](#prices-and-spending-new)), which you can fix
    before adding. Once added, the Scan screen stays and says how many foods went to My
    Food, with **See spending ›** (to the Spending page) and **Go to My food**.
  - **Online order:** for groceries ordered on Instacart, Walmart, Amazon Fresh and the
    like. Screenshot the order's list of items and pick up to 6 screenshots at once; they
    may overlap. Claude lists what was delivered (a replacement with its own price; refunded
    and out-of-stock items, fees, tips and taxes left out), then it's the same review as a
    receipt. The store is saved as "Safeway · Instacart", so delivery prices stay apart from
    the store's shelf prices. One AI request, under the receipt-scanning switch.
  - **Photo of food:** photograph a fridge shelf, the pantry or a grocery haul. The photo
    is shrunk on the device, Claude lists the foods it sees (with rough amounts), and you
    review the list (untick, rename, set fridge/freezer/pantry) before anything is added.
    One AI request; shows "N of M AI requests left today".
- **Voice add** (🎤 next to the quick-add box on My Food): say "I just bought chicken, two
  peppers and rice" and it goes through the quick-add reader, then the same review step.
  Web uses the browser's speech recognition (hidden where unsupported); phones use the
  keyboard's dictation mic, since Expo has no built-in speech recognition.
- **Recipes from your favorite sites** ("Find recipes on your sites" on Tonight):
  - Import any recipe by pasting its link. Most recipe sites publish structured recipe
    data. The app saves a summary (ingredients matched against your fridge, steps,
    time, servings) and always links back to the original. Ingredient lines, there and in
    recipes you add, keep the food's whole name ("hot sauce", "whole milk", "cream of
    tartar") and drop amounts, prep and serving notes ("2 cups hot water" is water);
    "chicken or vegetable broth" is read as chicken broth.
  - Add favorite sites on the Taste tab. Each site's own search comes first, as plain
    links that work without AI: with two or more foods picked, a row for each food and one
    for all of them together.
  - **Search my sites for me** uses Claude web search, limited to only those sites, to
    find recipes that use what's expiring; foods that don't go together are searched one
    at a time. Results are checked so every link really points to one of your sites.
  - Many big recipe sites (allrecipes.com, seriouseats.com, bonappetit.com, epicurious.com
    and more) block AI search. The app knows them (`server/siteSearch.ts`), says so as
    soon as you add one, and leaves them out of the search, so there's no wait to find out.
    The suggested sites all allow it. An admin can switch to the paid **Brave Search** API
    instead (Admin → Features → Recipe site search, with `BRAVE_SEARCH_API_KEY` on the
    server), which searches every site.
- **Nutrition:** calories, protein, carbs, and fat per serving for every recipe and
  version: the recipe's own numbers when it has them, else an estimate (protein foods by
  their amounts, see [High protein](#high-protein-new)).
  - A **goal** (cut / maintain / bulk) on the Taste tab sets the default recipe version.
  - An optional daily **protein target**, plus a "Today: ≈1,450 kcal · 98 g protein of
    130 g" line on Tonight based on the meals you log with "I made this".
- **Money saved:** "Saved ≈$38 this month vs. takeout" on Tonight, from the meals you log
  with "I made this", plus cost per serving on recipes and dollars wasted on the Food report.
  Costs are rough estimates from a built-in US grocery price table (`src/domain/cost.ts`),
  or from what you paid where you've scanned receipts (see
  [Prices and spending](#prices-and-spending-new)); the takeout price (default ≈$15 a
  serving) is set on Taste & settings.
- **Food report** (My food → Food report), from what you mark Used it or Tossed and the
  meals you log (`src/domain/insights.ts`). Every window is the calendar month:
  - This month's used and tossed, and whether waste is up or down from last month.
  - **Use these soon:** food at or near its date (the same rule as My food's Expiring soon),
    what it's worth, and a button to recipes that use it.
  - **Net result:** money saved by cooking this month minus what tossed food cost.
  - **Why food gets tossed:** past its date vs. went bad before it, where it was kept,
    opened or sealed, how much was left, and the optional reason picked after tapping
    Tossed (Went bad, Forgot about it, Didn't like it, Bought too much). Tossed food is
    priced by how much was left, at what you paid when it came off a receipt. Food tossed
    before this was saved has no details.
  - **Spending:** this month's receipts, and a link to the Spending page.
  - What you toss by kind of food, Tossed most, Cooking (meals this month and last, made
    most, average calories and protein), tips, and the full history.
  - Sharing the details with the household needs `supabase/migrations/0022_food_report_details.sql`;
    until it runs, the history is shared without them.
- **Share** your shopping list, or what's in your kitchen, through the phone's share menu
  (text, email, and so on).

## US or metric units, and any number of servings (new)

- **Units** (Taste & settings → Units): US (cups, oz, lb, °F) or Metric (g, ml, °C).
  Until you choose, it follows the device's region (US, Liberia and Myanmar get US units).
- The recipe page and cook mode show amounts and step text in your units. Volume converts
  to volume and weight to weight; cups become grams only for foods in the density table in
  `src/domain/units.ts` (flour, sugars, butter, uncooked rice, oats, cocoa, cheese...).
  Spoons stay spoons up to a quarter cup. Oven temperatures in steps convert too
  ("350°F" → "175°C").
- **Servings:** next to the batch stepper (2x, 3x...) a servings stepper picks any number,
  fewer than the recipe makes included. Amounts round to kitchen measures (¼, ⅓, ½ cups,
  whole eggs, sensible grams); "to taste" and "a handful" stay as written.
- Display only: stored recipes never change, and matching against My Food uses the
  original ingredients (`__tests__/units.test.ts` checks this).

## Spanish (new)

- **Language** (Taste & settings → Language): Automatic, English or Español. Automatic
  follows the phone's or browser's language (`expo-localization`): Spanish when it starts
  with `es`, English otherwise. The choice is stored on the device with the rest of your
  profile, like Units, and switching takes effect at once. Spanish is Latin American,
  neutral, with "tú".
- **Everything you read is translated:** screens, tabs and headers, alerts, empty states and
  errors, labels built in `src/domain` (times, cost and budget, restock, seasonal and
  collection names, units and quantities), notifications, the feature guide, first-run
  setup, Your plan, invites, and the public invite and shared-recipe pages (those follow
  the browser's language; `/r/<id>` reads `Accept-Language`).
- **AI answers in Spanish:** the app sends `lang` with each AI request
  (`src/ai/client.ts`); the server (`server/language.ts`) adds a "write in Spanish" rule to
  the prompt and answers its own errors in Spanish. Ingredient names and amounts stay in
  English so matching and unit conversion keep working. Spanish answers are not saved to
  the (English) recipe bank, and YouTube searches are cached per language
  (`relevanceLanguage=es`).
- **Food you type stays as typed.** Spanish names ("pimientos", "pechuga de pollo",
  "jitomate") match recipes, food groups and shelf life through a Spanish→English map
  (`src/domain/spanishFood.ts`). Quick add and voice add understand Spanish numbers,
  packages and places ("dos pimientos, 1 kilo de arroz y el helado en el congelador"), and
  voice add listens in Spanish on the web (phones use the keyboard's dictation language).
- **Still in English, on purpose:** the recipe bank and the built-in recipes
  (`src/data/recipes.ts`), the Admin screen, and Supabase's sign-in email.
- **How it works:** `src/i18n` holds typed dictionaries, one file per area in
  `src/i18n/locales/`. Components call `const { t } = useT()`, other code calls `t()`.
  Plurals are `{ one, other }`, placeholders `{name}`. A missing Spanish key fails
  typecheck; `__tests__/i18n.test.ts` checks placeholders match and runs
  `scripts/i18n-scan.ts`, which fails on any text in `src/app` or `src/components` that
  skips `t()` (`npx tsx scripts/i18n-scan.ts <files>` lists them).

## Dark mode (new)

- **Appearance** (Taste & settings → Appearance): System, Light or Dark. System (the default)
  follows the phone or browser, and changes with it while the app is open. Switching is instant.
- Saved with your profile on this device only (no household sync, no Supabase change). On the
  web the choice is also kept in the browser, so the page opens in the right colors with no
  white flash (`public/index.html`).
- Colors live in `src/components/theme.ts` (a light and a dark palette with the same names).
  Components read the active one with `const C = useColors();`, and style sheets use
  `makeStyles((C) => ({ ... }))` from `src/components/useTheme.tsx`, built once per scheme.
  Don't hard-code colors in screens; add a token to both palettes instead.
- Headers, the tab bar, the status bar, native pop-ups and the window background follow the
  theme (`src/components/ThemeChrome.tsx`, `expo-system-ui`, `userInterfaceStyle: "automatic"`).
  The public recipe page (`/r/…`) follows the visitor's browser setting.
- `__tests__/theme.test.ts` checks the System/Light/Dark logic, the saved setting, and WCAG AA
  contrast for every dark text color.

## Seasonal picks (new)

- **Tonight → 🍃 In season now:** 4–8 recipes from the local recipe bank (bank, built-in, and
  saved recipes) that use produce in season this month. Recipes you can mostly make from My Food
  come first (the existing matcher decides what you have), then the most seasonal. It also leans
  toward seasonal comfort food: soups and stews in winter (Nov–Feb), grilling and salads in
  summer (Jun–Aug), fall baking (apples, pears, pumpkin) from September to Nov 19, and holiday
  baking from Nov 20 through December. Baking themes use the same dessert and bake tests as the
  rest of the app, so "Chicken pot pie" is soup-and-stew weather, not holiday baking. Allergies
  of whoever you're cooking for are a hard filter, as everywhere else.
- **Collections → 🍃 Seasonal** chip filters every collection to seasonal recipes
  (`/collections?seasonal=1`; "See all" on the home card opens it).
- **Recipe page:** a small 🍃 next to in-season ingredients.
- Offline and static: the produce-by-month table (US, temperate Northern Hemisphere) and the
  scoring live in `src/domain/seasonal.ts`, matched with the usual ingredient normalization
  (`src/domain/normalize.ts`). No AI calls, no network, nothing stored, no migration.
  Tests inject the date (`__tests__/seasonal.test.ts`).

## Desserts and baking (new)

Desserts and baked goods are a meal like breakfast, lunch and dinner, not a side.
The plan, and what's still to do, is in [docs/desserts-and-baking.md](docs/desserts-and-baking.md).

- **Tonight:** the meal switch has **Dessert** (Breakfast / Lunch / Dinner / Dessert / Any).
  "Kind of recipe" follows the meal: Dessert adds **Cookies & bars**, **Cakes & cupcakes**,
  **Pies, tarts & crisps**, **Breads & muffins** and **No-bake** and hides soup, salad, pasta,
  bowls, handhelds and seafood; Dinner hides the baking chips. Switching meals drops chips the
  new meal hides. AI ideas get the meal too, with baking rules (exact amounts, oven
  temperature, pan size, a doneness cue, cooling as its own step).
- **🧁 Sweet ways to use it up** (Tonight): desserts and bakes that use what's about to expire,
  like banana bread for soft bananas or a crisp for the last apples. Same ranking as Tonight
  (allergies, taste, budget); hidden while the meal is Dessert, since the list already shows them.
- **Week plan → 🧁 Weekly treat:** one dessert or bake on the week's first Saturday or Sunday
  (the last day if there's no weekend), or sooner when a dessert can save food that won't last
  that long (Tuesday's banana bread for bananas going soft Tuesday). It's picked after the
  dinners, from what they leave, so it never takes a dinner's ingredients; what it needs joins
  the shopping list, and what it saves comes off "Won't get used in time". It keeps its day once
  chosen; swap it like a dinner. The dinner-kind chips hide the baking chips.
- **Collections:** Desserts, Baking day, and Cookies & bars / Cakes & cupcakes / Pies, tarts &
  crisps / Breads & muffins once each has 8 recipes. Searching "dessert", "cookies", "pastel" or
  "baking" finds them. "Under 500 calories" is for meals, so desserts and bakes are left out.
- **Built-in recipes** (`src/data/bakeRecipes.ts`): banana bread, chocolate chip cookies, cocoa
  brownies, apple crisp, blueberry muffins, lemon yogurt loaf cake, strawberry shortcake, a
  chocolate mug cake and frozen yogurt bark, chosen to use up what goes soft first.
- **Staples:** baking soda, baking powder and vanilla extract are default staples (next to flour
  and sugar). Profile → Staples has **🧁 Add baking basics** (brown sugar, baking soda, baking
  powder, vanilla, cinnamon), and first-run setup offers them too.
- **Recipe page:** desserts and bakes don't get Lighter / Hearty versions (those swapped butter
  for olive oil and added spinach or a fried egg to brownies); the switch becomes a plain
  "Per serving" heading.
- **Money saved** compares a dessert or bake with a bakery treat (35% of your takeout price), not
  a takeout dinner, so a batch of 36 cookies no longer claims 36 dinners' worth of savings.
- **How a recipe counts as a dessert or bake** (`src/domain/recipeTypes.ts`): its tags first
  (`dessert`, `baking`, `lunch`/`dinner`), then its title, read for the dish's form, not its
  flavor: "Cookies and cream ice cream" is ice cream, "Key lime pie bars" are bars, "Banana bread
  pudding" is a pudding. Savory look-alikes stay dinners: crab cakes, pot pie, shepherd's pie,
  egg muffins, English muffins, Yorkshire pudding, biscuits and gravy. Savory bakes (focaccia,
  cornbread, dinner rolls) are **Breads & muffins** but never desserts. Tested in
  `__tests__/desserts.test.ts`.
- **Recipe bank:** desserts are a meal of their own in the generator, with a "sweet" protein
  family, baking rules in the prompts, and batch servings up to 48. See "Desserts and baking"
  in `scripts/recipe-bank/README.md` for adding them to the existing bank.

## First-run setup

New users don't land in an empty app. On a fresh start, a four-step setup (about a minute)
opens on top of Tonight: **staples** you always have, **allergies and dislikes** (plus people
you cook for, from Household), **add food** (tap common foods, quick add, 🎤 voice, Import a
list, or Photo of food — the only step that uses AI, one request, and only if you pick it),
then **Done**, which lands on Tonight → "You can make". Every step can be skipped.

- Saved in the usual profile and My Food; its own state is one `first_run` row in the
  settings table (`src/db/firstRun.ts`).
- It opens by itself only once, and only with no food ever added, no saved profile, no other
  history, and not signed in (`src/domain/firstRun.ts`). Existing users never see it
  automatically (`__tests__/firstRun.test.ts`). **Taste & settings → Run setup again** opens it.

## Budget mode (new)

Off by default (Taste & settings → **Budget mode**), with an optional **weekly grocery budget**.
When it's on:

- Tonight's suggestions and the week plan put cheaper dinners first. Only the ingredients you'd
  still have to buy count, so using up what's in the fridge counts as cheaper. The nudge is
  capped, so food about to expire still comes first.
- **💵 Cheap eats** on Tonight and My recipes sorts by cost per serving, low to high.
- Recipe cards show "about $2.40/serving (est.)".
- The week plan's "To buy this week" and the shopping list show "About $32 of $75 this week
  (est.)" with a calm bar. Going over turns it amber; there are no warnings.
- **Real spending:** with receipts scanned this week (the week starts on Sunday), the bar
  starts from what you actually paid: "Spent $62 of $75 this week · about $18 more on the
  list". The darker part of the bar is spent, the lighter part still to buy.
- Every other figure is an estimate from the price table in `src/domain/cost.ts`, using your
  own prices where you have them; the budget logic is in `src/domain/budget.ts`
  (`__tests__/budget.test.ts`). The budget setting is saved in the profile on this device
  only; receipt prices are shared with the household (below).

## Prices and spending (new)

Scanning a receipt now saves what you paid, and the app's money figures use it. Prices stay
off My food and the recipe screens: they live on their own **Spending** page.

- **Reading prices.** The receipt reader returns each line's price (after a coupon on that
  line, before tax: groceries are mostly untaxed, so the printed prices are used), the
  weight and price for food sold by the pound, and the brand and pack size when printed.
  Whole-order discounts are left out. The review list shows each price in a box to fix a
  misread; an unreadable price is left empty and the food is still added. A receipt in
  another currency is saved but left out of every figure for now.
- **Online orders.** Screenshots of an online order go to the same `/receipt` route with
  `kind: 'order'` (up to 6 images, shrunk on the device, one AI request). An order is one
  shopping trip, saved under the store and the delivery app ("Safeway · Instacart").
- **Price history.** One row per line bought, in the `prices` table (`src/db/prices.ts`,
  `src/domain/prices.ts`). Food added from a receipt remembers its line (`price_id`), so
  tossing half of it counts half of what you actually paid. Brand and size stay with the
  price, so My food looks the same.
- **Your price for a food** (`src/domain/cost.ts`, "Your prices"): each purchase is
  compared with what the typical-price table charges for the same amount, and your price is
  the middle of your last 3 purchases from the past 6 months: the same brand and size first,
  then the same store, then any. Recipe costs, food values, tossed food and the budget bar
  multiply by it; foods without one use the typical price. Matching is strict, by what the
  food is (`matchName`), so a chicken breast price never prices rotisserie chicken. A price
  far from typical (under a third or over 3×) is taken as a misread pack size and skipped.
- **Recipe cards** no longer show a cost all the time (budget mode still does). The recipe
  page keeps its "≈$2.40 a serving" line.
- **The Spending page** (the sidebar's **Spending** on wide screens; Food report → See
  spending; or See spending on the Scan screen after adding a receipt or online order) is a
  report on grocery money, worked out on the device from the prices (`src/domain/spendingReport.ts`, no AI):
  - **This month:** spent, things bought and shopping trips, what tossed food cost and its
    share of what you spent, last month's total.
  - **Month by month:** a bar for each of the last 12 months (from the first with prices),
    with a dashed line at your usual month: the average of past months that have prices
    (empty months and this unfinished one are left out). Tap a bar to see that month below;
    "Show as a table" lists the figures.
  - **Where it went:** spend and share by section of My food (Meat & seafood, Dairy &
    eggs, …, the same sections and groups as the Food report) for the chosen month or the
    last 3 / 12 months. For one month each section says how it compares with your usual
    month ("$42.00 more than your usual month") once there are 2 other past months with
    prices; for 3 / 12 months, what it comes to a month. Tap a section for its groups.
    This month isn't over, so it's never called less than usual (only more, or about the
    same), and Month by month never names it the least.
  - **What you spend the most on** (foods) and **Where you shop**: the store most of the
    money goes to, then each store with its trips and what a trip comes to, in-store and
    delivery apart. An online order is a store of its own ("Safeway · Instacart", or a
    delivery app's name) under Delivery.
  - **Which store is cheaper**, by kind of food, for the period chosen under Where it
    went: for each food bought at two or more stores, each store's price (the middle of its
    prices) and how much less the cheapest is, and per kind which store was cheapest for
    how many of the foods bought at more than one store. Like with like only: the same food
    (`matchName`) in the same pack size (`parseSize`, so "2 lb" and "32 oz" match) or per
    pound, any brand. Stores match as in Where you shop (case and punctuation don't
    matter). A store's figure from a single price says "based on 1 price", and a cheaper
    store is named only when the two cheapest both have 2 or more prices ("Too few prices
    to say" until then); within 5% reads "About the same". Prices with no store or no known
    size aren't compared, and online orders are compared as their own store, marked
    delivery.
  - **Habits worth a look:** up to 4 plain observations from your own data: the section
    that grew the most lately (last 3 past months against before), a food bought and tossed
    again and again, a food whose latest price is well above what you usually pay for the
    same size (or per pound), delivery's share of the year, and the section most money
    goes to. Each needs enough data behind it before it shows.
  - **What tossed food cost, by kind** (the last 3 months, from the used/tossed log, the
    same costs as the Food report) and **Meals you cooked this month** with their cost a
    serving.
  - **Your prices** by food, where you can fix a price, take one out, or type one in for
    food bought without a receipt.
  - **About these figures:** only what was scanned or typed counts, before tax; how many
    prices were typed; prices in other currencies are named and left out.
  It's a paid feature by default (Admin → Features); receipt prices are saved, and the
  budget bar uses them, on every plan. The figures are built in one pass over the prices
  per change, so a year of receipts stays quick.
- **Shared with the household** along with My food (the Food sharing choice covers both). It
  needs `supabase/migrations/0023_prices.sql`; until it's run, prices stay on the phone they
  were added on, and food syncs without its `price_id`.
- **Groceries vs eating out** (Spending): meals out typed in with **Add a meal out** (where,
  what you paid with tax and tip, the day, the kind of place, and optionally dine-in,
  takeout or delivery), next to grocery money this month and for each month since there was
  any, with the share of food money that went to eating out and whether it's heading down
  against your earlier months. **Where it went: eating out** groups meals out by restaurant
  (this month, 3 or 12 months); a restaurant opens to its visits, and a visit to what was
  on the receipt with each line's price, where its total can be fixed or the visit taken out.
  Scan → Receipt also reads restaurant receipts (a paper one, or up to 6 screenshots of an
  emailed or texted one): the AI says whether it's groceries or a meal out, and a meal out
  gets its own review card (place, total with tax and tip, kind, how, people) and is saved
  to Eating out, never to My food. When the AI isn't sure it asks, and either way can be
  switched in one tap. Delivery orders from a restaurant go the same way. Accuracy set:
  `scripts/evals/receipts.ts` (needs an API key; photos are kept out of git).
  Meals out live in their own `meals_out` table (`src/db/mealsOut.ts`,
  `src/domain/mealsOut.ts`), never in prices: they're never food on My food, never a
  recipe's cost, and never count toward the weekly grocery budget. Its own feature
  (`eating_out`, Admin → Features), free by default: a free account sees this card and the
  form while the rest of Spending shows its lock. Shared with the household along with My
  food; needs `supabase/migrations/0024_meals_out.sql`, and until it's run meals out stay on
  the phone they were added on. Scanning restaurant receipts (paper, email or text
  screenshots, delivery orders) comes next.
- Later: forwarding order emails and comparing stores, in
  [docs/growth-and-revenue-ideas.md](docs/growth-and-revenue-ideas.md).

## High protein (new)

High protein means **30 g or more a serving (25 g at breakfast)**, from the recipe's own
nutrition (bank recipes, sites that publish it, AI ideas) or else the estimate. Tags and
titles don't count (`src/domain/recipeTypes.ts`).

**Protein first** is off by default (Taste & settings, and step 1 of first-run setup). When
it's on:

- Tonight, the week plan and meal prep put high-protein dishes first. It ranks, it never
  hides: the nudge is capped below one food that expires today, so that still comes first.
  The strict filter is still the "High protein" kind on Tonight and Week plan
  (`src/domain/protein.ts`).
- Bank dishes under the bar use their high-protein version when the bank has one, and the
  High-protein collection comes first.
- Suggestion cards show the protein: "38 g protein", or "≈38 g protein" for the estimate.
- Recipes open on their high-protein version when it adds 8 g a serving or more.
- AI ideas aim for the bar and send back their nutrition (`server/core.ts`).

**The estimate** reads the amounts of protein foods ("1 lb", "2 (6 oz) fillets", "1½ cups,
shredded", "4 large", "1 can (15 oz)") against the servings. It counts the drained weight of
cans and only the meat on bone-in cuts, and uses the rough table for everything else
(`src/domain/nutrition.ts`). Against the bank's real nutrition, its median error is 3 g of
protein, and it agrees on 30 g or more for 90% of dishes.

**A high-protein version of any recipe**, with no AI (the "High protein · 38 g" chip under
the recipe's versions, `src/domain/proteinVersion.ts`):

1. Half again as much of the dish's own protein, with the new amount written out.
2. Swaps that add protein: Greek yogurt for sour cream or mayo, chickpea pasta for pasta.
3. Add-ins that suit the dish: egg whites or cottage cheese in eggs, Greek yogurt or protein
   powder in oats, edamame in a stir-fry, beans in soups and chili, an egg on a rice bowl.
   Most protein powder is whey, so with a dairy allergy it's plant protein powder instead.

It never adds an allergen or a dislike, and a swap never sends you shopping: if you have the
original and not the swap, it's a tip instead. Sides and desserts get none, and the chip only
shows when the version adds 8 g a serving or more.

**A high-protein version written by the AI** (paid plan by default; see "Free and paid
features" under Admin). On a main dish under the bar, "High-protein version with AI" asks
Claude to rewrite the recipe to reach 30 g a serving (25 g at breakfast). It keeps the same
dish, puts allergies first, avoids dislikes, and uses foods you have for any extras. The new
recipe is saved to your recipes, bookmarked, and opens. Its note says which recipe it came
from and what changed (`POST /api/high-protein`, `src/components/AiHighProtein.tsx`). On the
free plan the button is a lock with "See plans", and the server refuses it either way.

Protein first and the rule-based version are saved in the profile on this device: no
migration, no Supabase writes (`__tests__/highProtein.test.ts`,
`__tests__/proteinServer.test.ts`, `__tests__/paidFeatures.test.ts`).

## Baby-friendly (new)

Baby-friendly dishes are ones a family can cook and share with a **baby 6 months or older
who already eats solids**. It's one set of rules for babies and toddlers: the strictest one,
so it covers toddlers too. The rules read the recipe's ingredients, amounts, title and steps
(`src/domain/baby.ts`). A dish is not baby-friendly if it has:

- honey (botulism risk under 12 months), even cooked;
- heat: chili, jalapeño, hot sauce, curry paste, hot blends like berbere, suya spice and
  shichimi togarashi… (mild spices and herbs are fine, and so is a little plain chili powder;
  see below);
- something a baby can choke on that can't be cut or mashed: whole nuts and seeds,
  popcorn, hot dogs, candy, chips;
- something that stays raw: sushi, ceviche, carpaccio, or raw-egg sauces like
  hollandaise or carbonara;
- fish high in mercury (swordfish, shark, king mackerel…);
- alcohol or caffeine;
- dessert or sweets, or more than a teaspoon a serving of added sugar or syrup;
- salty processed food (bacon, ham, sausage, deli meat, pickles…), or more than a
  teaspoon a serving of soy sauce, fish sauce, tsuyu, miso, olives or capers;
- a salad of raw leaves, which babies can't chew.

Drinks never count (juice before 1 and sweet drinks before 2 aren't for babies); they have
their own page anyway. When the rules can't tell, they say no.

**A little plain chili powder.** American chili powder is a mild blend, mostly ground ancho
with cumin, garlic and oregano. Less than ½ teaspoon a serving (all of the dish's chili powder
together) can stay in a dish, with the tip "Set aside the baby's portion before you add the
chili powder", when all of these hold:

- the ingredient is plain "chili powder". "Chile powder" (pure ground chile in US usage),
  "chilli powder" (British and Indian), Spanish "chile en polvo" and named kinds (Kashmiri,
  red, hot, ancho, chipotle) still count as heat, and so does chili powder a step adds
  without the ingredient list naming it;
- the cuisine says American, Mexican, Tex-Mex, Southwestern or Southern ("Mexican-inspired"
  counts), or isn't given. Never Indian or other Asian dishes, where chili powder is often
  straight ground chili: not by their cuisine, nor by a name or spice like curry, masala,
  tikka, dal or turmeric;
- nothing else in it is hot, not even something optional or on top: no jalapeño, hot sauce
  or chili flakes, and no "spicy" in the title or tags;
- the recipe says how much. "To taste" is a no.

In the bank this labels 58 more recipes, 25 dishes and their variants (tacos, fajitas,
burrito bowls, black bean burgers), mostly with 1 to 2 teaspoons for 4. The bank's one-time review (below) reads them too, and can
still say no.

**Spanish recipes.** The rules read Spanish too: your own recipes written in Spanish, and
the AI's when the app runs in Spanish (Spanish titles and steps, English ingredient names).
Every list has its Spanish words, with look-alikes kept apart: "nuez moscada" is nutmeg,
"vinagre de vino" isn't wine, "miel de agave" is a syrup, not honey. Spanish amounts count
("media cucharadita", "1/4 de taza", "al gusto" says nothing), and ingredient names are also
read through the app's Spanish dictionary (`src/domain/spanishFood.ts`). A food the rules
can't read is a no in a recipe written in Spanish, and most of them are a no in any recipe.

**Small changes are fine.** They become tips in the recipe's "Baby-friendly" note, under the
ingredients (`src/components/BabyNote.tsx`). Examples: set the baby's portion aside before
salting, leave off the optional chili flakes, quarter the grapes, shred the chicken, grate or
cook raw carrots. Something only served on top ("for serving", "to garnish") can stay off
the baby's plate, so it's a tip, not a no. **Common allergens** (egg, dairy, peanut, tree
nuts, sesame, wheat, soy, fish, shellfish) don't count against a dish: pediatricians suggest
offering them early, one new food at a time, so the note lists them instead. The note ends:
"Cut food into small, soft pieces your baby can handle. Ask your pediatrician if you're
unsure."

Where it shows:

- "Baby-friendly" under "Kind of recipe" on Tonight and Week plan. It narrows like
  Vegetarian: with other diets picked, a dish has to be all of them. It isn't offered with
  Dessert, since the rules leave sweets out. Simple dishes pass more often: about half of
  the 2- to 4-ingredient dishes (as Simple meals counts them) against 30% of the rest
  (bank and built-ins, December 2026).
- The Baby-friendly collection, simplest dishes first: fewest ingredients (staples don't
  count), then quickest, after your table preferences as in other sets. It's also a chip
  on Collections.
- Search: "baby", "babies", "toddler", "baby-led weaning", "BLW", "bebé", "para bebés",
  "alimentación complementaria". Search only uses the rules for this, never a recipe that
  happens to mention a baby. "Baby spinach" and "baby carrots" are still just food.
- AI ideas with Baby-friendly picked are told the rules (`babyGoal` in `server/core.ts`),
  and the rules check what comes back.

**The bank's one-time review.** Recipe-bank dishes can also carry a review by Claude
(`recipe.baby`, from `npm run bank -- baby`; see `scripts/recipe-bank/README.md`). It reads
each published recipe the rules pass, as a pediatric dietitian would. A "no" there takes
the label off, and a "yes" still has to pass the rules: AI proposes, rules check. It can add
up to three tips of its own in English and Spanish. Phones that downloaded the bank before
this field existed download it once more, in the background (`BANK_FIELDS` in
`src/sync/bank.ts`). Your own recipes are checked by the rules alone, and editing a recipe
drops its review.

Sources: CDC, "Foods and Drinks to Avoid or Limit" (honey, added sugars, salt, choking
hazards); the American Academy of Pediatrics on HealthyChildren.org (choking hazards,
starting allergens early); FDA/EPA advice about eating fish (mercury). Tests:
`__tests__/baby.test.ts`, `__tests__/bankBaby.test.ts`.

## Shared household (new)

A household can share **My Food, the shopping list, saved recipes, food history, and the
Want to cook list** (your bookmarks). Changes show up on the other phones within seconds.
Likes, ratings, nutrition, and the week plan stay personal.

- **You choose what you share** (Taste & settings, or Household → "Share with your
  household"). Each category is on or off for you. Shared things go both ways: yours go to
  the household and you see what others share. Something you don't share stays on this
  device, and you don't get the household's. Turning one on later adds what's on your
  device to the household. Food, the list, recipes, and history are on by default; the
  Want to cook list is off until you turn it on.

- **Sign in** with a 6-digit code emailed to you (Taste → Household). No password needed.
- **Create** a household, or **join** one with a 6-character invite code like `K7Q-2MX`.
  Food already on your phone is added to the household. After 10 wrong codes in an hour,
  joining waits until the hour is up (`0020_household_join_guard.sql`).
- **Works offline:** changes are saved on the phone and sync when you're back online. If two
  people edit the same item, the change that reaches the server last wins.
- **Cooking for** (on Tonight): **Everyone** avoids every member's allergies, **Just me**
  avoids only yours, or pick specific people. The "Avoiding: …" line shows what's in effect.
- **People without an account** (Household): add kids and others without an account, with
  allergies, dislikes, portion size and "prefers mild". They appear in Cooking for, and can
  be picked as a meal's cook on Plan (your phone gets their reminder). Your own portion and
  "prefers mild" are on Taste → Your portion. Allergies are always avoided; dislikes and spice
  only rank recipes lower, with a note ("Sam doesn't like mushrooms"). Portions set a recipe's
  default batch size and the leftovers estimate. Sharing them (and members' dislikes) needs
  `supabase/migrations/0010_household_people.sql`; until then they stay on each device.
- **Portion sizes**, in servings (one serving is an average-size woman's or man's): adults by
  size, since a 6'5", 250 lb adult eats far more than a 110 lb one — smaller adult 0.75
  (under 1,700 calories a day), adult 1 (1,700 to 2,650: most women and men), larger adult
  1.25 (2,650 to 3,000), very large adult 1.5 (3,000 or more) — and kids by age: teen 1.25,
  child 0.6, small child 0.4 (`src/domain/household.ts`). **Not sure? Work it out** under the
  sizes suggests one from height, weight, age, sex (optional), how active and the goal
  (maintain, lose or gain): Mifflin-St Jeor resting calories × activity (1.2 / 1.375 / 1.55 /
  1.725), 500 a day less to lose or more to gain, never under 1,200, then the size for those
  calories (`src/domain/portionEstimate.ts`). With light exercise, a 5'4" 170 lb woman (about
  2,000), a 5'10" 180 lb man (about 2,400) and a 6'0" 200 lb man (about 2,600) are Adult; a
  6'5" 250 lb man (about 3,000) is Very
  large. Feet, inches and pounds or centimeters and kilograms, by
  your units; on Your portion the goal starts from Your goal. Nothing typed there is saved.
  Sharing the adult sizes needs
  `supabase/migrations/0021_adult_portions.sql`; until it runs they reach the household as
  "Adult".
- Each household's data is private, enforced by Supabase row-level security
  (`supabase/migrations/0001_household.sql`).

### Set up Supabase (one time)

1. In your Supabase dashboard, open **SQL Editor**, paste the whole of
   `supabase/migrations/0001_household.sql`, and click **Run**. Do the same, in order, for
   each later file in `supabase/migrations/`, by number (`0002_…`, `0003_…`, `0004_usage_limits.sql`,
   `0005_app_settings.sql`, `0006_shopping_store.sql`, `0007_recipe_bank.sql`,
   `0008_bookmarks.sql` for the shared Want to cook list, … `0010_household_people.sql`,
   `0011_meal_plan_cooks.sql` for shared cooks, … `0015_meal_plan_daytime_cooks.sql` for
   breakfast and lunch cooks, `0020_household_join_guard.sql` for invite codes and the
   activity log, … `0022_food_report_details.sql` for the Food report's details,
   `0023_prices.sql` for receipt prices, `0024_meals_out.sql` for meals out,
   `0025_search_interest.sql` for Admin → Stats' What people look for). Each is safe
   to run again, except that running `0014_family_plan.sql` again puts the plan limits back
   to its numbers. Run `0020_household_join_guard.sql` only once the app version that comes
   with it is live: it answers a wrong invite code in a way older versions don't expect.
   Until a file is run, the app keeps that kind of data on the phone and shares it once
   the table exists.
2. Go to **Authentication → Emails → Templates**. In both **Magic Link** and
   **Confirm signup**, add the code to the message, for example
   `Your Already Dinner code is {{ .Token }}`. Without this, Supabase emails a link instead
   of a code.
3. Go to **Project Settings → API**. Copy the project URL and the `anon` (publishable)
   key into `.env.local`:
   ```
   EXPO_PUBLIC_SUPABASE_URL=https://YOUR-PROJECT.supabase.co
   EXPO_PUBLIC_SUPABASE_ANON_KEY=eyJ...
   ```
   The anon key is designed to be in apps. Never put the `service_role` key in the app.
4. Restart `npm start`.

Supabase's built-in email sender only allows a few emails per hour. That's fine for
testing; set up your own email provider (Authentication → SMTP) before launch.

## Breakfast, lunch and dinner on the week plan (new)

The week plan plans dinners by default. Turn on breakfast and lunch to plan those too.

- **Meals: Breakfast · Lunch · Dinner** (Plan, start card and side card). Dinner only is the
  default. Any mix works, even breakfast alone; the last meal on can't be turned off. Turning a
  meal on mid-week plans it from today; turning it off drops it (and its cooks) from today on.
- **Each day, breakfast first.** The planner fills breakfast, then lunch, then dinner, all from
  one running count of your food, so the same eggs aren't planned twice. "To buy this week"
  covers every meal.
- **Quick by design.** Breakfasts take up to 25 minutes and lunches up to 30
  (`MEAL_MINUTES` in `src/domain/weekPlan.ts`). The weeknight time limit is for dinner.
- **Kinds.** High protein, vegetarian and light apply to every meal. The other kinds, "Made
  with" and "Breakfast for dinner" are for dinner only. Changing kinds re-plans the dinners
  ahead, and breakfasts and lunches only when a kind for every meal changed.
- **Leftovers for lunch** (when lunch and dinner are both on): a dinner that keeps is cooked
  as a double batch, and the next day's lunch is its leftovers, with nothing to cook or buy.
  Salads, sandwiches, tacos and breakfasts don't keep, so the lunch after them is cooked. The
  dinner says "Cook a double batch" and its recipe opens at twice the usual batches. Each
  lunch can still be swapped for a cooked one or skipped; a cooked lunch can go back to
  **Leftovers instead**.
- **Each meal** can be swapped, skipped and given a cook. With dinner only, the plan looks
  and works as it always has.

## Who's cooking tonight (new)

Give each meal on the week plan a cook, and the cook gets a reminder the day before.

- **Assign a cook** (Plan): every planned meal (dinner, and breakfast and lunch when the plan
  has them) has a **Cook: Anyone** chip. Tap it to pick **Anyone** (the default), **Me**,
  another household member, or someone without an account. The chosen cook shows as a
  small initial on the plan. Leftovers lunches have nothing to cook, so they have no cook.
- **Rotate cooks this week** (Plan, side card): shares the meals nobody has yet between
  whoever takes turns: fewest of that meal first (so one person doesn't get every breakfast),
  then fewest meals in all, so nobody cooks two in a row if it can be helped. Meals that
  already have a cook stay put. Tap the names above the button to choose who takes turns, for
  example to put a child in or leave someone out for a week. The choice is saved on the device
  (`Profile.cookRotation`). Until you change it, everyone but young children (Child and Small
  child portions) takes turns.
- **Tonight** shows "Tonight: Sam is cooking Chicken tikka" or "You're cooking … tonight"
  when tonight's planned dinner has a cook, and "Breakfast: …" / "You're cooking … for lunch"
  lines for the meals still ahead today (breakfast until 11, lunch until 3).
- **Reminder the day before** (phones): "You're cooking Chicken tikka tomorrow. Ingredients
  missing: 2", at 6 pm by default. One a day, naming every meal you cook ("You're cooking
  Pancakes for breakfast and Chili for dinner tomorrow."). Change the time or turn it off in
  Taste & settings → **Your turn to cook**, next to the weekly plan reminder. A phone reminds
  the person signed in on it ("Me" when nobody is signed in). People without an account
  (usually kids) have no phone to remind them, so their meals remind you instead: "Mia is
  cooking Chicken tikka tomorrow.", one a day for each of them. This is on by default and goes
  to every phone in the household that has **Also remind me when someone without an account is
  cooking** turned on, in the same settings card. Cook reminders use their own ids
  (`cook-reminder-…`) and changing a cook only touches those. Nothing is pushed to other
  people's phones; each phone schedules its own.
- **Works on one device without Supabase**: assignments are saved on the device.
- **In a household** the cooks are shared live once the household database has the tables:
  run **`supabase/migrations/0011_meal_plan_cooks.sql` after `0010_household_people.sql`**, and
  **`0015_meal_plan_daytime_cooks.sql`** for breakfast and lunch cooks, in the Supabase SQL
  Editor (paste the whole file, Run; safe to run again). Dinners stay in `meal_plan_cooks`,
  unchanged, so older versions of the app keep working; breakfasts and lunches have their own
  table, `meal_plan_daytime_cooks`. Until a table exists the app notices, quietly stops trying
  for that session, and keeps those cooks on each device; they upload once it exists. Each
  person's week plan stays their own; what's shared is who cooks each meal (and its name).

## Store meals (new)

Easy dinners from two or three things at one store, plus a protein you'd buy anyway. For
example: Trader Joe's Thai red curry sauce + their frozen stir-fry vegetables + chicken
thighs.

- **Store meals** (Tonight → "Store meals", or the sidebar): pick **Trader Joe's**,
  **Costco**, **Aldi**, **Target**, **Walmart**, or **Sprouts** and see 8–12 meals each.
  Each card lists the products by their shelf names (with the aisle), the extras you add,
  and how many you already have. Meals you're closest to making come first. Meals that break your allergies are hidden.
- **Stores you shop at** (Taste tab, or "I shop here"): those stores' meals also show up on
  Tonight, tagged "Trader Joe's meal", when you have part of one.
- **Shopping list by store:** "+ List" adds what's missing under that store, the chicken
  too, since you're shopping there. The list shows a section per store, then "Anywhere".
  When you bring the items home, they go into My Food with the store as the brand.
- **Add-ons:** some meals suggest an extra, like frozen shrimp for a high-protein pesto
  pasta, with its own "+ List" button.
- **Your own store meals:** "+ Add your own" on a store's page saves a meal you put
  together there ("Mandarin Orange Chicken + Vegetable Fried Rice" from Trader Joe's). List
  the products as they read on the shelf, then anything else. It's one of your recipes (edit
  it, share it with your household), and it shows first on that store's page, with the same
  "+ List" button that adds what's missing under the store. The store's name in front of a
  product ("Trader Joe's ...", "Kirkland Signature ...") is left out when matching it with
  My Food, the way My Food names it once you've bought it.
- **Allergies:** packaged products list allergens their names don't show (pesto has pine
  nuts and cheese, satay has peanuts, potstickers have wheat). The filter leans toward
  hiding too much, and every store meal reminds you to check the label.
- The meals live in `src/data/storeMeals.ts`. The product names come from general knowledge
  and haven't been checked in a store yet, and stores change their shelves often. A test
  makes sure every product counts as its ingredient once it's in My Food.
- **Scan → dinners:** scan a barcode (Scan groceries) and the app lists store meals that use
  that product. If the brand belongs to a store (Kirkland, Good & Gather, Great Value,
  Simply Nature...), that store's meals come first.

**Households:** run `supabase/migrations/0006_shopping_store.sql` once in the Supabase SQL
Editor so the list's stores are shared. Until then the list still syncs, without the store
sections on the other phones.

**Open Food Facts:** barcode lookups use their free product API, one barcode at a time, with
no account. Their full data download (openfoodfacts.org/data) needs no login either, but the
app doesn't use it. Only their search API asks for a free account now.

## Simple meals (new)

Dishes made from only **2, 3 or 4 ingredients**, on their own screen (`/simple-meals`): from
the sidebar, a card on Tonight and on Collections, and "More simple meals ›" on any recipe
that qualifies.

- **What counts:** every ingredient but salt, black pepper, plain cooking oil and water.
  Butter, sugar, flour, soy sauce and spices count, so "3 ingredients" means three things
  to buy or have. An optional garnish doesn't count. Recipes say "2 ingredients + salt,
  pepper and oil" (`src/domain/simpleMeals.ts`). Tonight's own "2 or 3 ingredients" filter
  still leaves your staples out of the count.
- **Filters:** Any, 2, 3 or 4 ingredients, and the kind of dish (Breakfast, Lunch & dinner,
  Snacks & sides, Sweets). Both stay in the link (`/simple-meals?count=3&kind=sweet`).
- **Sections:** You can make now (from My Food, with your staples counted as had), Worth
  picking up (the one food that finishes the most meals you're one thing away from), One
  thing away, and More simple meals. "+ List" adds what a dish is missing. Allergies and
  who's eating apply as on Tonight.
- **Brands are a tip:** a recipe names the kind of product ("garlic and herb cheese
  spread") and suggests a brand ("e.g. Boursin"). Packaged foods list the allergens their
  names don't show (Oreos have wheat, soy and milk). A brand typed into My Food counts as
  its food: Boursin, Nutella, Marmite, Spam, Velveeta, Old Bay, Biscoff and more
  (`src/domain/foodAliases.ts`).
- **The dishes:** 350 bank recipes written for this screen (137 with 2 ingredients, 163
  with 3, 50 with 4; breakfasts, dinners, sides, snacks and sweets), with high-protein
  versions for 56 of them that keep the same ingredients. Any other bank, built-in or saved
  recipe that fits the count shows up too. They're bank recipes, so Tonight and the week
  plan suggest them as well. To add more, see "Simple meals" in
  `scripts/recipe-bank/README.md`.

**Matching changed with it, everywhere in the app:**

- A staple covers its own food and its everyday kinds ("butter" covers "unsalted butter,
  softened"), never a food named after it: not peanut butter, butter beans, flour
  tortillas, almond flour, brown sugar, Dijon mustard, smoked paprika or cider vinegar. Those
  now go on shopping lists (`staplesCover` in `src/domain/normalize.ts`).
- A food named after another food isn't that food: lemon curd isn't lemons, potato chips
  aren't potatoes, egg noodles aren't eggs, and Boursin isn't garlic. A cut, part, form or
  kind still is: chicken thighs are chicken, garlic paste is garlic, and parmesan cheese is
  parmesan (`ingredientMatches`). Milk isn't condensed milk, honey isn't hot honey, and
  chicken thighs aren't a whole chicken.
- Dislikes still look for the food anywhere in a name, so someone who dislikes pork still
  sees "doesn't like pork" on a dish with pork sausage (`ingredientMentions`).

Tests: `__tests__/simpleMeals.test.ts`, and the matching in `__tests__/domain.test.ts`.

## Drinks (new)

Off by default. Taste & settings → **Drinks** turns it on; the choice is kept on this device
only (in the local profile, never synced).

- **Phone app: zero-proof only.** The choices are Off and **Zero-proof drinks**: 34 built-in
  drinks (`src/data/drinks.ts`), from a lime & agave cooler to agua de jamaica and a
  mangonada. A drink only counts as zero-proof when it says so and nothing in it is, or stands
  in for, alcohol (`hiddenAlcohol` in `src/domain/drinks.ts`): no spirits, wine or beer, no
  bitters (about 45% alcohol), no "non-alcoholic" beer or wine (up to 0.5% in the US), and no
  cocktail name in the title ("Virgin mojito"). That goes for every drink, whether it's built
  in, imported, from the AI or saved by someone in your household.
- **Web: all drinks, after an age question.** The web adds **All drinks**: 53 classic
  cocktails (`src/data/cocktails.web.ts`, from a margarita to mulled wine). Choosing it asks
  "Are you 21 or older?" in the US, and elsewhere whether you're of legal drinking age where you
  live. Metro puts `.web.ts` files in the web build only; the phone build gets
  `src/data/cocktails.ts`, which has no cocktails and `ALCOHOL_ALLOWED = false`, so a saved
  "All drinks" means zero-proof there.
- **Kept apart from food.** Drinks never show up in Tonight's suggestions, the week plan,
  search, collections or My recipes (`splitDrinks`, used in `src/state.tsx`). The **Drinks** screen
  (a Tonight shortcut and a sidebar link, once it's on) lists what you can make now, what's one
  thing away, single things to buy that each open up several drinks (never alcohol), and every
  drink. It knows brands ("Cointreau" is orange liqueur), mixers that are the same thing (club
  soda, seltzer) and what you can make (simple syrup from sugar, lime juice from limes).
- **A drink's page** shows bar measures (ounces in quarters, or ml at 30 ml to the ounce), the
  glass, the method and the garnish, what you have, and a button to add what's missing to your
  list. On the web with All drinks, a cocktail links to its zero-proof version and back, and says
  about how strong a serving is: US standard drinks (14 g of alcohol) and % alcohol once mixed,
  as estimates. No "I made this", ratings or totals: the app keeps no record of drinks.
- **A Bar section in My Food:** spirits, liqueurs, vermouth & aperitifs, wine, beer & cider and
  bitters (`src/domain/taxonomy.ts`), with brands (Tito's, Bacardi, Cointreau, Corona...) filed
  as what they are. Cooking wines (mirin, Shaoxing) stay condiments, ginger beer and root beer
  stay drinks, and beer nuts, wine gums and rum raisin ice cream stay out of the Bar. Bottles
  saved under Drinks before the Bar existed move there by themselves. Restock never suggests
  anything in the Bar.
- **Allergies:** beer counts as gluten (ginger beer doesn't), nut liqueurs and orgeat as nuts,
  cream liqueurs as dairy, and egg liqueurs (advocaat, rompope) as egg.
- **Bar gear** (shaker, jigger, muddler, mixing glass, bar spoon, Hawthorne strainer) is listed
  in My kitchen gear only while Drinks is on. The built-in drinks need none of it: a jar with a
  lid works as a shaker.

**App Store age rating.** The phone app has zero-proof drinks only, but many are versions of
cocktails and My Food can list spirits, so in App Store Connect's age rating questions answer
**Infrequent** for alcohol, tobacco or drug use or references. That gives the app a 13+ rating.
Answer Google Play's content rating questions the same way.

## Send the list to a delivery service (new)

List tab → To buy → **Send to…** hands the shopping list to a delivery service. It sends only
unchecked items, leaves out staples you always have, and keeps an amount at the start of a
name ("2 lb ground beef", "6 eggs").

**Works today, no sign-up:**
- **Walmart:** a search link per item (`https://www.walmart.com/search?q=<item>`).
- **Instacart:** Instacart has no documented search link, so the list is copied and
  instacart.com opens so you can paste it.
- **Copy list** and **Share…** (the phone's share menu).

**Instacart shoppable list page (when you sign up).** One tap makes a page on Instacart
with the whole list: the shopper picks a store and adds everything to their cart. It uses
the Instacart Developer Platform's
[Create shopping list page](https://docs.instacart.com/developer_platform_api/api/products/create_shopping_list_page)
endpoint, through `netlify/functions/delivery.mts` (`server/delivery.ts`). Until the key
is set, the server answers 503 "not set up yet" and the app uses the copy-and-open option.
1. Apply for the Instacart Developer Platform
   ([get started](https://docs.instacart.com/developer_platform_api/get_started/overview)).
   Some of Instacart's docs say to contact an Instacart representative for a key.
2. In the Instacart Developer Dashboard, open **API Keys → Create New API Key**, choose
   **Development**, and copy the key (it's shown once).
3. In Netlify → Project configuration → Environment variables (scope: Functions), add
   `INSTACART_API_KEY` (mark it secret) and, for a Development key,
   `INSTACART_API_URL` = `https://connect.dev.instacart.tools`. Redeploy.
4. Try it on a deploy preview. Then request a **Production** key. Instacart reviews it:
   they ask for a screen recording of the button and a sample list link, and check the
   button follows their design rules (the wording "Shop on Instacart", their colors, and
   their logo, which still has to be added from their
   [logos page](https://docs.instacart.com/developer_platform_api/guide/concepts/design/logos)).
   Once approved, swap in the production key and delete `INSTACART_API_URL`.

**Walmart affiliate links (optional).** Join the Walmart affiliate program at
[affiliates.walmart.com](https://affiliates.walmart.com/) (run through Impact). From your
Impact dashboard's Walmart link, copy your publisher id, ad id and campaign id into
`EXPO_PUBLIC_WALMART_AFFILIATE_ID`, `EXPO_PUBLIC_WALMART_AFFILIATE_AD_ID` and
`EXPO_PUBLIC_WALMART_AFFILIATE_CAMPAIGN_ID` (Netlify environment variables, and
`.env.local` for phone builds). They're public and end up in the links. Search links then
go through `https://goto.walmart.com/c/<publisher>/<ad>/<campaign>?veh=aff&u=<search url>`.
With any of the three missing, the links are plain Walmart links.

## Kitchen gear and affiliate links (new)

**My kitchen gear.** Taste & settings → **My kitchen gear** (also an optional, folded-away
card on the first step of the setup) lists about 50 special tools (`src/domain/equipment.ts`):
- **Appliances:** air fryer, slow cooker, Instant Pot / pressure cooker, rice cooker, blender,
  high-speed blender (Vitamix), immersion blender, food processor, stand mixer, hand mixer,
  waffle iron, panini press, deep fryer, sous vide, ice cream maker, Ninja Creami, bread
  machine, food dehydrator, toaster oven.
- **Outdoor:** grill, smoker / pellet grill, flat-top griddle (Blackstone), pizza oven.
- **Pans and bakeware:** cast iron skillet, Dutch oven, wok, grill pan, griddle, sheet pan,
  9x13 and 8x8 baking dishes, loaf pan, muffin tin, pie dish, cake, springform and bundt
  pans, ramekins, roasting pan, pizza stone.
- **Tools:** kitchen scale, meat and candy thermometers, mandoline, spiralizer, skewers,
  steamer basket, mortar and pestle, spice grinder, tortilla press, rolling pin, pasta
  machine, kitchen torch.

Pots, pans, knives, a cutting board, the oven, the microwave, a toaster and the stovetop
always count and are never flagged. Your picks are
saved on this device only (in the local profile; no Supabase table).

The app reads each recipe's title, steps and notes to work out the gear it needs, with
keyword rules and negatives: "a large skillet or wok" doesn't need a wok, "no skewers
needed" and "(cast iron is best)" don't count, and "a hand mixer or stand mixer" is met by
either. "High-speed blender" or "Vitamix" wins over the plain blender, and a flat-top
griddle over the stovetop griddle. "Smoked paprika" and "smoky" never count as a smoker,
and "the oven or toaster oven" needs neither. With no appliance named, "cook at high
pressure", "Manual/High Pressure" and "pressure-cooked" mean a pressure cooker, and "slow
cook on low for 8 hours" a slow cooker (not "on low heat"). Tests check it against real
recipe-bank recipes (`__tests__/equipment.test.ts`).

Once you've set your gear, Tonight shows **Only recipes I have the gear for** (on by
default), and recipes that need something you don't have show a small "needs: air fryer"
tag (Tonight and My recipes). Before you set it, nothing is filtered.

**"Get the gear" links.** At the bottom of a recipe, only when it needs gear you haven't
marked as owned, one quiet section: "Need a slow cooker?" with **View on Amazon** and a
text link **or Walmart**, plus the disclosure "As an Amazon Associate we earn from
qualifying purchases." No pop-ups, shown on every plan, US only (device region US or no
region). Before you've set your gear, the common bakeware (sheet pan, baking dishes)
counts as owned. Links open in the system browser (`rel="sponsored noopener"` on the web).
Amazon Fresh isn't used: groceries still go through Send to… (Instacart, Walmart).

- **Amazon tracking id (optional):** set `EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG` to your Amazon
  Associates tracking id (e.g. `yourname-20`) in Netlify's environment variables and
  `.env.local` for phone builds. It's added as `tag=` on amazon.com links.
- **Walmart:** the same three `EXPO_PUBLIC_WALMART_AFFILIATE_*` ids as the grocery links
  (above), read in one place (`src/lib/affiliateConfig.ts`).
- With no ids set, the links still work, just untagged.
- Every click on these links is counted, by store, placement and item (see "Analytics with
  PostHog").

**Hand-picked products.** Each tool in `src/domain/equipment.ts` has `amazonAsin` and
`walmartItemId`, both `null` for now. To recommend a specific product, fill them in:
- Amazon ASIN: the 10 characters after `/dp/` in the product URL
  (`amazon.com/dp/B0XXXXXXXX` → `'B0XXXXXXXX'`).
- Walmart item id: the number at the end of the product URL
  (`walmart.com/ip/Some-Name/123456789` → `'123456789'`).

A tool with an id links to that product; one without links to a store search for its
`query` (e.g. "cast iron skillet 12 inch"). Ids that don't look right are ignored.

**Protein powder options.** Every recipe with protein powder links to it under the
ingredient: **Protein powder options on Amazon**, an Amazon search for that powder
("vanilla protein powder"), with the disclosure right below. Same rules as the gear links:
US only, the tracking id above, `rel="sponsored noopener"`, every plan. It never links to
something you're allergic to. Most protein powder is whey or casein, so with a dairy
allergy it's **Plant protein powder options on Amazon** instead (a recipe's own pea or
plant protein stays as it is); with no safe choice, there's no link. That covers the 49
bank recipes with protein powder, the high-protein versions that add it, and AI or your
own recipes. The public recipe page (`/r/<id>`) doesn't have it: it's cached and served
the same to everyone, so it can't keep to US only.

## Analytics with PostHog (new)

[PostHog](https://posthog.com) shows how people use the app: visitors and where they came
from, page views, clicks, funnels, retention, and on the web session replays and heatmaps.
It's off until the build has a project key, and always off in development
(`npx expo start`), so your own testing never counts.

**Turn it on.**
1. Sign up at posthog.com and create a project. Pick US Cloud unless most of your users are
   in the EU (the region can't be changed later).
2. Copy the project's token from its settings. It starts with `phc_` and is public: it can
   only send events, not read them.
3. In Netlify's environment variables, set `EXPO_PUBLIC_POSTHOG_API_KEY` to it (for an EU
   project, also `EXPO_PUBLIC_POSTHOG_HOST=https://eu.i.posthog.com`), then redeploy. For
   phone builds, put the same lines in `.env.local`.
4. In PostHog's project settings, turn on Session replay and Heatmaps if you want them.
   Autocapture (clicks on the web) is on by default.

**Store link clicks.** Every tap on a link to an outside store sends `store_link_clicked`.
The links still go straight to amazon.com, walmart.com and instacart.com: nothing is
redirected through Already Dinner.

| Property | Values |
|---|---|
| `store` | `amazon`, `walmart`, `instacart` |
| `placement` | `recipe_gear` (bottom of a recipe), `gear_wishlist`, `kitchen_basics`, `protein_powder`, `grocery_list` (Send to… on the shopping list) |
| `destination` | `product` (a hand-picked product), `search`, `list` (an Instacart list page), `home` |
| `tagged` | `true` when the link carries your affiliate id |
| `item` | the gear item, e.g. `slow-cooker` (gear links only) |
| `recipe_id` | the recipe the link was shown on (recipe gear and protein powder) |

To see them: PostHog → Product analytics → new insight → Trends, event
`store_link_clicked`, broken down by `store` (or `placement` or `item`), by week.

*When to join Amazon Associates:* Amazon closes an application that doesn't make 3
qualifying sales within 180 days of applying, and your own orders don't count. As a rough
guide (not Amazon's figure), if a few percent of clicks become orders, about 100 Amazon
clicks over six months (15–20 a month) gives a good chance. Once you have the tracking id,
set it as described in "Kitchen gear and affiliate links"; `tagged` is `true` from then on.
The same numbers show whether the Walmart links get enough use to be worth joining
Walmart's program.

**Other events.**
- Page views on every route change (web); screen views on phones, grouped by route
  (`/recipe/[id]`), plus app opened and backgrounded.
- `recipe_ideas_generated`: `count`, `style`, `meal`, `typed_request` (they typed what
  they're in the mood for), `food_count`.
- `recipe_shared`: `recipe_id`, `how` (`share_sheet` or `copied`).
- `checkout_started`: `period`, `tier`.
- On the web, PostHog's autocapture records clicks with no code: the page, and which kind
  of element was clicked and where it sits on the page (e.g. "a `button`, 2nd child of a
  `div`"), never its words or attributes (see Privacy).

To add an event, add it to `AnalyticsEvents` in `src/domain/analytics.ts` and call
`track()` from `src/lib/analytics`.

PostHog is separate from Admin → Stats' own counts (the Desserts and baking card's
`feature_use` table, and What people look for's `interest_terms`). Those stay in Supabase
and keep working with or without PostHog.

**Privacy.**
- Signed-in people are known by their account id only, never their email. Signing out
  starts a new anonymous visitor. Anonymous visitors don't get a person profile.
- Email addresses are removed from every event and from session replay text. What's typed
  into fields is never recorded.
- Page addresses sent to PostHog have typed text, links and codes removed (`scrubUrl` in
  `src/domain/analytics.ts`): a search (`/collections?q=…`), a restaurant (`/?ask=…`), a
  pasted link (`/import?url=…`, `/videos?url=…`), recipe swaps and servings, and the invite
  code (`/i/<code>` becomes `/i/[code]`). An app address keeps its path and only
  fixed-choice parameters (`SAFE_QUERY`: e.g. `mode`, `meal`, `kind`, `count`, `from`);
  another site's address (a referrer) keeps only its origin, and a search engine's
  keywords are dropped. This covers every address posthog-js sends (`$current_url`,
  `$pathname`, `$referrer`, their `$initial_` and `$session_entry_` forms,
  `$prev_pageview_pathname`, in the event and in `$set` / `$set_once`, and heatmap data),
  session replay's page addresses and its links and forms (`maskCapturedNetworkRequestFn`,
  `maskAttributeFn`), and the network requests replay records, which keep their scrubbed
  address and timing but never headers or bodies. Phones send the screen's route
  (`/i/[code]`), never the raw path. `e2e/tests/analytics-privacy.spec.ts` runs the real
  posthog-js and checks that none of it leaves the browser.
- Feature flags are off on the web (`advanced_disable_feature_flags`): the app uses none,
  and posthog-js sends the first page's full address and referrer with the flags request,
  past `before_send`. Session replay's settings still come from the project. Don't give
  replay a "linked flag" in PostHog: it would never turn on.
- Clicks never record what was clicked on: no text (an allergy chip, a household member's
  name, a food) and no attributes (aria-label, title, alt, placeholder, value, link
  address, class, test id). Each click keeps only the page, the element types and their
  positions, which is enough to count clicks per page and for heatmaps, but not to tell
  two buttons apart by their label in PostHog. posthog-js is set to mask element text and
  attributes (`mask_all_text`, `mask_all_element_attributes` in `client.web.ts`), and
  `before_send` strips them again from every event (`scrubEventProperties`), so rage
  clicks, dead clicks and copy events are covered too. To count a particular button, add a
  named event rather than relying on its label. Phones don't autocapture taps; if that's
  ever turned on, the same stripping applies.
- In web session replays, all text is hidden on Taste & settings, Household and the setup
  screens (allergies, likes, household names, the invite code): pages with
  `<Page replayPrivate>`, or any element whose `testID` starts with `replay-private`.
- Other screens' text is recorded as shown, including food lists, shopping lists, recipes
  and household first names where they appear (e.g. "Cooking for"). The app's masking
  settings override PostHog's project "Privacy and masking" setting, so to hide more, mark
  it here rather than in PostHog.
- Nothing is sent from admin pages, or while an admin account is signed in (from the moment
  the app knows; the first page view of a visit can still count).
- Session replay on phones is off: it needs a development build and PostHog's native plugin.
- Before the App Store release, the privacy policy and the App Store privacy questions must
  mention analytics (usage data, linked to the account id, not used for advertising; page
  addresses have typed text, links and codes removed) and the anonymous counts on Admin →
  Stats (What people look for: searches that found nothing, restaurants asked about, and
  the sites of pasted links, never linked to the account and shown only once 3+ people
  asked). The line the owner approved for the privacy policy: "We count what people search
  for and which restaurants they ask about, without linking it to your account, to decide
  which recipes to add." If many visitors are in the EU, add a cookie banner or turn on
  PostHog's cookieless mode.

Code: `src/domain/analytics.ts` (events and scrubbing, tested in
`__tests__/analytics.test.ts`), `src/lib/analytics/` (`client.web.ts` is posthog-js,
`client.ts` is posthog-react-native), `src/components/AnalyticsSync.tsx` (sign-in, screens,
the admin pause).

## Recipe search, "Made with" and the gear wishlist (new)

**Search.** Collections has one search box at the top; Tonight and Week plan have a small
**Search recipes** box that uses the same search (`src/components/useRecipeSearch.ts` over
`src/domain/search.ts`) and links to the full results on Collections. It finds collections
and recipes by name, ingredient, cuisine, tag, kind of recipe and gear: "chicken",
"italian", "no cook", "microwave", "air fryer", "food processor". Brand names and
everyday words map to the tool: Vitamix / Blendtec / "high-speed" → high-speed blender,
Creami → Ninja Creami, Instant Pot / pressure cooker → pressure cooker, Crock-Pot → slow
cooker, Blackstone → flat-top griddle, KitchenAid → stand mixer (plus every tool's own name
in English and Spanish). Each word has to start a word in the recipe, and every word has to
match. It runs on the device over the recipes already downloaded: nothing goes to a server,
it works offline, and each recipe is read once and cached (by object and by id, so a
refreshed copy of the bank isn't re-read). A search over the ~2,200 bank recipes takes a few
milliseconds; the first index takes a fraction of a second.

**Made with.** A "Made with…" chip opens a dialog (centered, like the app's other dialogs) of the appliances that have recipes, each
with its count ("Ninja Creami · 15"), most first; picks show as removable chips and mean
"any of these". On Collections the top few are also chips in the row, and it combines with
search and the No-cook / No-bake / Microwave chips. On Tonight and Week plan it sits next to
"Kind of recipe". On Tonight, picking a tool you haven't marked as yours wins over "Only
recipes I have the gear for" (a note says so). Week plan re-plans the nights ahead, and a
night that can't use the tool says so. Tonight's picker only counts tonight's ideas, so its
dialog also links to every recipe by appliance on Collections. The **Search recipes** box on
Tonight and Week plan has its own "Browse by appliance" picker over every recipe (not
narrowed by meal, time, shopping or kind of recipe): the top 5 show, with a link to all of
them on Collections. Collections also gets a set per appliance with 8+
recipes (Air fryer, Instant Pot, Slow cooker, Vitamix & high-speed blender, Ninja Creami,
Food processor, Sous vide, Flat-top griddle, Waffle iron, Stand mixer, Smoker, Pizza oven,
Rice cooker, Toaster oven, Bread machine, Dehydrator). Never for pans and bakeware.

**Gear wishlist.** Under a recipe's "Need a …?" links, **☆ Save for later** puts the tool on
your gear wishlist; Taste & settings → My kitchen gear has a **Want this** mode too. The List
tab shows them in a separate **Kitchen gear** section: the tool, the recipes that wanted
it, View on Amazon / or Walmart (same rules as above: US only, `rel="sponsored noopener"`,
the disclosure once), **Got it ✓** (moves it to My kitchen gear, so those recipes stop
showing "needs") and remove. It's kept in the profile on this device only, like My kitchen
gear: it isn't part of the household's shared shopping list, isn't in the grocery
copy/share text or Send to…, and there's no server table. No badges or pop-ups.

## Recipe videos: YouTube and Instagram (new)

A lot of cooks post recipes as videos and write the recipe underneath. **Recipe videos**
(Tonight → "Recipe videos", or the sidebar) brings those in, and always links back to the video.

- **Favorite creators** (also on the Taste tab): add YouTube channels by name, @handle, or
  link, and Instagram accounts by @handle. Recipe videos opens on your YouTube creators'
  latest uploads.
- **Search YouTube**, either all of it or just your creators. Your expiring food is offered as
  search words.
- **Get recipe** on any video, or paste any YouTube or Instagram link into an import box
  (Recipe videos, Web recipes, or My recipes). Already Dinner finds the written recipe in this order:
  1. the video description or post caption ("Ingredients:", "Instructions:", numbered steps,
     or just a run of measured lines);
  2. a recipe page the creator links to ("Full recipe: https://…"), read like any recipe site;
  3. Claude reading the description or caption. It only copies what's written there and never
     invents amounts. The recipe is marked "AI copied this" so you know to check it.
- Saved video recipes match against your fridge like any other recipe, and show
  "▶ Watch … on YouTube ↗" with the thumbnail.
- **Instagram** has no public search, so we link to your Instagram creators' pages and a few
  hashtag pages. To import, copy a post's link (Share → Copy link) and paste it. The server tries
  to read the caption from the post's public link preview. Instagram often hides that from
  servers, so the app then asks you to paste the caption, which works every time.

YouTube needs a free **YouTube Data API v3** key on the server (`YOUTUBE_API_KEY`). In Google
Cloud Console, open **APIs & Services**, enable "YouTube Data API v3", and create an API key
under **Credentials**. Restrict the key to that API. The default quota is 10,000 units a day.
A search costs 100 units, so that's about 100 searches. Your creators' latest videos and
reading a video's description cost 1 unit each. Without the key, the app still offers a
"Search YouTube ↗" link, and Instagram import still works.

### Allowances and the shared cache

So a few people can't use up the YouTube quota (or your Claude credit) for everyone, the
hosted app gives each signed-in person an allowance. Daily ones reset at midnight UTC,
monthly ones on the 1st (UTC):

| | Free (everyone) | Individual ($3.99) | Family ($6.99, up to 6 people) |
|---|---|---|---|
| AI requests | 3 a day | 15 a day | 30 a day, shared |
| Recipe-site searches | 2 a month | 10 a month | 15 a month, shared |
| YouTube searches | 5 a day | 50 a day | 100 a day, shared |

- An **AI request** is any call to Claude except searching your sites: recipe ideas,
  AI high-protein versions, receipt reading, food photos, typed or spoken items, and reading
  a recipe from a video description.
- A **recipe-site search** is one "Find on your sites" search. It runs up to 5 web searches
  (1¢ each), about ten times the cost of a normal request, so it has its own monthly allowance.
- A **YouTube search** is one search of all of YouTube, or one per creator when searching
  "My creators". Creators' latest videos, a video's description, and pasted links aren't
  counted. Recipe videos shows "N of M YouTube searches left today".
- **Family**: the person who pays and the first 5 others to join their household share one
  allowance, counted on the payer's row. However many people join, a family can't cost more
  than that one allowance.
- A request that fails before the AI does any work (a bad request, a page that won't load,
  the AI service busy) is given back. Once the AI has answered, or run out of time while
  answering, the request counts even if its answer couldn't be used, because it was paid for.
- Each plan stays profitable even if every request is used, counting 0.5¢ per AI request and
  5¢ per site search (both above what they really cost on Haiku; see "What AI costs"):
  Individual at most about $2.75 a month against $3.20 after Stripe's fee on the yearly
  price; Family about $5.25 against $5.63; Free about $0.55.
- YouTube answers are saved in Supabase and shared, so a search anyone already made today
  is free: searches and video details for 24 hours, channels for 7 days, latest uploads for
  30 minutes.

To turn this on:

1. Run `supabase/migrations/0004_usage_limits.sql`, then `0014_family_plan.sql` (it needs
   0001 and 0012 too), in the Supabase SQL Editor. 0014 sets the numbers above; running it
   again puts them back. Run 0014 after 0004 and 0012, which have older versions of
   `use_quota` that don't know about Family. Running 0004 or 0012 again later leaves
   0014's version in place. 0014 keeps Admin controls' paid time.
2. In Supabase, open **Project Settings → API Keys** and create (or copy) a **secret key**
   (`sb_secret_…`). In Netlify, add it as `SUPABASE_SECRET_KEY`, marked secret, Functions
   scope only. This key can read and write everything, so it must never go in the app or in
   an `EXPO_PUBLIC_` variable. The legacy `service_role` key also works.
3. Redeploy.

Without the key, nothing is limited and answers are cached in memory only. If Supabase
can't be reached, requests are allowed rather than blocked (and the error is logged).

Change a limit, or make someone paid by hand, in the SQL Editor:

```sql
update public.plan_limits set daily_limit = 10 where plan = 'free' and kind = 'youtube_search';

insert into public.user_plans (user_id, plan)   -- 'paid' = Individual, or 'family'
  select id, 'paid' from auth.users where email = 'someone@example.com'
on conflict (user_id) do update set plan = 'paid', paid_until = null;
```

`daily_limit` is the limit per `period` (`day` or `month`). `paid_until`, if set, is when a
paid plan lapses back to free. The local server (`npm start`) has no limits.

### Individual and Family plans with Stripe

- **Your plan** (Taste & settings → Your plan): Free, Individual or Family, this period's
  use against each allowance, and what Individual and Family add. On Family it says who
  pays and how many of the 6 places are used; people covered by someone else's Family plan
  see no Upgrade or Manage buttons.
- **Individual or Family**: when `STRIPE_PRICE_ID_FAMILY` is set, Upgrade offers both. The
  webhook sets `user_plans.plan` to `family` for a Family price and `paid` for an
  Individual one, so switching plans in the Customer Portal switches it too. Someone already
  covered by their household's Family plan can't check out (no double charge).
- **Upgrade** (web only) opens Stripe Checkout for a monthly subscription, or yearly when
  `STRIPE_PRICE_ID_YEARLY` is set (a Monthly / Yearly toggle shows the savings, e.g.
  "2 months free", from the two Stripe prices). **Manage subscription** opens Stripe's
  Customer Portal to cancel or update the card.
- **Free trial** (optional; Admin → Plans & limits, or `STRIPE_TRIAL_DAYS` until you save
  one there): first-time subscribers see "Start 7-day free trial". A card is required up front (`payment_method_collection: "always"`); the
  first charge is when the trial ends, and cancelling before then costs nothing. Anyone who
  has had a subscription before (recorded on `billing_customers`) gets no second trial.
  A trial counts as paid; Your plan shows "Trial ends <date>".
- The app only sends `plan: "monthly" | "yearly"` and `tier: "individual" | "family"`; the
  server maps them to the price id.
- Phones show the plan and usage but no Upgrade button: the App Store and Google Play
  don't allow selling a digital subscription inside the app through Stripe.
- A Stripe webhook (`/api/billing/webhook`, `netlify/functions/billing.mts`) sets
  `user_plans.plan` and `paid_until` when someone pays, changes, cancels, or a payment
  fails (3 days' grace while Stripe retries, changeable in Admin → Billing). It always
  reads the subscription's current state from Stripe, so a repeated or late event can't set
  the wrong plan.
- **Admin → Billing** chooses which plans are on sale (monthly, yearly or both) and which
  is picked first, turns on promotion codes at Checkout, sets the grace days, and makes
  promotion codes. Prices stay as they are in Stripe. **Admin → Revenue** shows the money.

To turn it on (Stripe **test mode** first):

1. Run `supabase/migrations/0009_billing.sql` in the Supabase SQL Editor (needs 0004).
2. In Stripe → **Product catalog**, add a product "Already Dinner Paid" with a **recurring,
   monthly** price. Copy the price id (`price_…`). Optional: add a second, **yearly**
   price to the same product and copy its id too.
3. In Stripe → **Developers → Webhooks**, add an endpoint
   `https://<your-site>/api/billing/webhook` listening to `checkout.session.completed`,
   `customer.subscription.updated`, `customer.subscription.deleted`, and
   `invoice.payment_failed`. Copy its signing secret (`whsec_…`).
4. In Stripe → **Settings → Billing → Customer portal**, turn on: cancel subscriptions
   (at the end of the billing period), update payment methods, and view invoice history.
   Set the default return link to `https://<your-site>/my-plan`.
5. In Netlify, add (Functions scope; mark the first two secret): `STRIPE_SECRET_KEY`
   (`sk_test_…`), `STRIPE_WEBHOOK_SECRET` (`whsec_…`), `STRIPE_PRICE_ID` (`price_…`). Add
   `EXPO_PUBLIC_PAID_PLAN_PRICE`, e.g. `$3.99/month` (Builds scope), for the price shown on
   Your plan. `SUPABASE_SECRET_KEY` must be set too. Optional (Functions scope):
   `STRIPE_PRICE_ID_YEARLY` (`price_…` of the yearly price; unset hides yearly) and
   `STRIPE_TRIAL_DAYS` (e.g. `7`; unset or `0` = no trial). Optional (Builds scope):
   `EXPO_PUBLIC_PAID_PLAN_PRICE_YEARLY`, e.g. `$39.90/year`, shown only if Stripe's price
   can't be read. Redeploy.
   With yearly on, also allow switching between the two prices in the Customer portal
   (Products → add both prices) if you want people to change period themselves.
6. **Family plan** (optional): run `supabase/migrations/0014_family_plan.sql` first. Add a
   product "Already Dinner Family" with a monthly price (e.g. $6.99) and, optionally, a yearly
   one (e.g. $69.90). In Netlify (Functions scope) set `STRIPE_PRICE_ID_FAMILY` and
   `STRIPE_PRICE_ID_FAMILY_YEARLY`; optional fallback labels (Builds scope):
   `EXPO_PUBLIC_FAMILY_PLAN_PRICE`, `EXPO_PUBLIC_FAMILY_PLAN_PRICE_YEARLY`. To let people
   move between Individual and Family themselves, add both products to the Customer portal
   and allow switching plans. Redeploy.
7. Pay with test card `4242 4242 4242 4242`. When it works, repeat 2–6 in live mode.

### Invite a friend

Everyone signed in gets a personal invite link, `<site>/i/<code>`. When a friend signs up
through it, **both people get a free week of the paid plan**.

- **Where:** Taste & settings → Your plan → **Invite a friend**: the link, **Share** and
  **Copy link**, and "2 friends joined · 2 free weeks earned". While a free week runs, Your
  plan says "Paid plan ✓ Free week" and "Free week from inviting a friend: until <date>".
- **The link:** the code is 10 random characters (letters and digits without look-alikes,
  about 49 bits), made by the server the first time you open Your plan. The site is this
  site on the web, `EXPO_PUBLIC_SITE_URL` on phones (same as recipe share links). Opening it
  shows a small "A friend invited you" page and saves the code on that device; in the app,
  `alreadydinner://i/<code>` does the same. After the friend signs up (or signs in), the app
  sends the code to `POST /api/referral/redeem` (`netlify/functions/referral.mts`).
- **The rules** (checked on the server, `server/referral.ts`, and again inside the database
  by `redeem_referral()` in one transaction, so racing requests can't get round them).
  Who is redeeming comes from their Supabase login, never from the request:
  - the code exists, and it isn't your own;
  - your account is at most **7 days** old and has never used an invite (one per account);
  - your email is confirmed;
  - redeeming the same code again does nothing extra (idempotent); a second, different
    code is refused;
  - a referrer earns at most **10 free weeks a year**. Past that, the friend still gets
    their week; the referrer doesn't.
  Change the numbers, or turn invites off, in **Admin → Invites** (the defaults are
  `REFERRAL_RULES` in `server/referral.ts`).
- **Free weeks stack** (each starts when the current one ends) and live in
  `referral_rewards.bonus_until`, **not** `user_plans.paid_until`: the Stripe webhook
  rewrites `user_plans`, which would wipe them. "Paid" everywhere means `user_plans` says
  paid, paid time the admin gave is running, **or** a free week is: `use_quota()`
  (allowances; redefined in 0012 and 0014), Your plan, and the owner dashboard's Paid / free
  tile (counted once).
- **Subscribers:** someone already paying through Stripe still gets the week recorded, but
  it overlaps their subscription. Real Stripe credit (a free week added to a subscription)
  is **not** part of this feature.
- **Before 0012 is run** nothing changes: the Invite card stays hidden, the redeem endpoint
  answers 503, Your plan treats everyone as having no free week, and nothing is logged.

To turn it on: run `supabase/migrations/0012_referrals.sql` in the **Supabase SQL Editor**
(safe to run again; needs 0004, and it follows 0011 by number only). It uses the
`SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SECRET_KEY` Netlify variables already set
for `/api`; nothing new to add. Redeploy so the new function is live.

## Web app (new)

The same app runs as a website, hosted on Netlify. Your data lives in your browser and,
once you sign in, in Supabase, so it's the same on the web, your phone, and your
household's phones.

- **Plan** tab: dinners for the next 7 nights from what you have, using whatever expires
  first. Swap any night, take a night off, and add the week's shopping to your list.
- **My recipes** (Taste tab): **Want to cook** (bookmarks), **Liked** (feeds your taste
  profile), favorites (4–5 stars), recipes saved from websites or AI ideas, and everything
  you've rated. Every recipe page has Bookmark and Like buttons. **Add a recipe or idea**
  saves your own dish, even just a name ("avocado toast with pickled onions") with the
  ingredients you remember, and the AI can write the full recipe from it. Likes, ratings,
  and favorites shape what gets suggested; bookmarks don't.
- **Want to cook** shows what each bookmark still needs ("Ready now", "Need 2: bread,
  cheese"), puts the ones you can make now first, and flags (and sorts last) anything with
  an allergen for whoever you're cooking for. ✕ takes one off the list. **Tonight** shows
  up to three bookmarks you can make now or with one more thing, and tags bookmarked
  suggestions with 🔖.
- AI features (ideas, receipts, site search) run as Netlify functions under `/api/*`
  (`netlify/functions/api.mts`, sharing `server/core.ts` with the local server). They
  only answer signed-in users. Importing a recipe by link goes through the server too,
  because browsers can't read other sites' pages.
- **Desktop layout:** on wide screens (900 px and up) the app uses a sidebar instead of
  bottom tabs, a readable page width, and multiple columns: Tonight shows ideas as a card
  grid beside a side column; My food shows Fridge, Freezer, and Pantry side by side; the
  week plan is a grid of days. Phones keep the mobile layout. The building blocks are in
  `src/components/layout.tsx` and `src/components/Sidebar.tsx`.
- **Share a recipe** (↗ Share on any recipe page). A recipe bank dish shares a link to its
  public page, `/r/<id>` (for example `/r/spaghetti-bolognese`): plain server-rendered HTML
  with the title, time, servings, ingredients and steps, link previews (Open Graph / Twitter
  tags), schema.org `Recipe` data for search results, and a "Get Already Dinner · Open this
  recipe" button into the app. It loads without the app or its in-browser database.
  `/sitemap.xml` lists every published recipe page and `/robots.txt` points to it. All three
  come from `netlify/functions/share.mts` (logic and tests in `server/share.ts`), which reads
  published `recipe_bank` rows with `SUPABASE_URL` and `SUPABASE_ANON_KEY`; pages are cached
  for a day on Netlify's CDN and refreshed by each deploy. Your own recipes and AI ideas
  only exist on your device, so they're shared as text (ingredients, steps, the original
  link, and a link to Already Dinner), never uploaded. Phones open the share menu; the web uses
  the browser's share menu or copies the link. Links shared from phones point to
  `EXPO_PUBLIC_SITE_URL` (default `https://alreadydinner.com`).
- Reminders don't pop up on the web yet. Tonight's "Use these up soon" card shows the same
  warnings when you open the app.

### Netlify settings

`netlify.toml` builds the site (`npx expo export --platform web`) and serves it with the
headers the in-browser database needs. Set these under **Project configuration →
Environment variables**:

| Variable | Value | Notes |
|---|---|---|
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable / anon key | Public; baked into the site |
| `SUPABASE_URL` | `https://zmniyjspojmgrxslxxsp.supabase.co` | Lets functions check who's signed in |
| `SUPABASE_ANON_KEY` | same publishable / anon key | For functions |
| `ANTHROPIC_API_KEY` | your Claude API key | **Secret**, Functions scope only |
| `ALLOWED_EMAILS` | optional, comma-separated | Only these accounts can use AI |
| `YOUTUBE_API_KEY` | YouTube Data API v3 key | **Secret**, Functions scope only. Turns on recipe-video search |
| `BRAVE_SEARCH_API_KEY` | optional, paid: Brave Search API key | **Secret**, Functions scope only. Used by "Find on your sites" only once Admin → Features → Recipe site search is set to Brave Search |
| `SUPABASE_SECRET_KEY` | Supabase secret key (`sb_secret_…`) | **Secret**, Functions scope only. Turns on daily limits, the shared cache (see above) and the AI cost record (see "What AI costs") |
| `AI_MODEL_RECIPES` | optional, e.g. `claude-sonnet-5-5` | Functions scope. Model for recipe ideas and site search; default `claude-haiku-5-5` |
| `AI_MODEL_READING` | optional, e.g. `claude-sonnet-5-5` | Functions scope. Model for receipts, food photos, lists and video captions; default `claude-haiku-5-5` |
| `STRIPE_SECRET_KEY` | Stripe secret key (`sk_test_…` / `sk_live_…`) | **Secret**, Functions scope only. Paid plans (see "Individual and Family plans with Stripe") |
| `STRIPE_WEBHOOK_SECRET` | webhook signing secret (`whsec_…`) | **Secret**, Functions scope only |
| `STRIPE_PRICE_ID` | monthly price id (`price_…`) | Functions scope |
| `EXPO_PUBLIC_PAID_PLAN_PRICE` | e.g. `$3.99/month` | Public; the price shown on Your plan (if Stripe's price can't be read) |
| `STRIPE_PRICE_ID_YEARLY` | optional yearly price id (`price_…`) | Functions scope; unset = monthly only |
| `STRIPE_PRICE_ID_FAMILY` | optional Family monthly price id (`price_…`) | Functions scope; unset = no Family plan. Needs `0014_family_plan.sql` |
| `STRIPE_PRICE_ID_FAMILY_YEARLY` | optional Family yearly price id (`price_…`) | Functions scope |
| `EXPO_PUBLIC_FAMILY_PLAN_PRICE`, `…_YEARLY` | optional, e.g. `$6.99/month`, `$69.90/year` | Public; fallback Family price labels |
| `STRIPE_TRIAL_DAYS` | optional free-trial days, e.g. `7` | Functions scope; unset or `0` = no trial; first-time subscribers only. A length saved in Admin → Plans & limits wins |
| `EXPO_PUBLIC_PAID_PLAN_PRICE_YEARLY` | optional, e.g. `$39.90/year` | Public; fallback yearly price label |
| `INSTACART_API_KEY` | Instacart Developer Platform key (`keys.…`) | **Secret**, Functions scope only. Optional: Instacart list pages (see "Send the list to a delivery service") |
| `INSTACART_API_URL` | `https://connect.dev.instacart.tools` | Only with a Development key; unset for production |
| `EXPO_PUBLIC_WALMART_AFFILIATE_ID`, `…_AD_ID`, `…_CAMPAIGN_ID` | Impact publisher, ad and campaign ids | Optional, public. Walmart affiliate links |
| `EXPO_PUBLIC_POSTHOG_API_KEY` | PostHog project token (`phc_…`) | Optional, public. Turns on analytics (see "Analytics with PostHog") |
| `EXPO_PUBLIC_POSTHOG_HOST` | `https://eu.i.posthog.com` | Only for an EU Cloud PostHog project; default US |
| `EXPO_PUBLIC_SITE_URL` | optional, e.g. `https://alreadydinner.com` | Public; where links shared from phones point. The web uses its own address |

To test the production build locally: `npx expo export --platform web`, then serve `dist/`.

## Run it on your phone

```bash
npm install
npm start
```

Scan the QR code with the **Expo Go** app (iOS or Android). No Apple developer account is
needed yet. `npm run web` also works for quick testing in a browser.

## Turn on AI ideas

```bash
cd server && npm install
ANTHROPIC_API_KEY=sk-ant-... YOUTUBE_API_KEY=... npm start      # listens on :8787
```

This powers recipe ideas, receipt scanning, and searching your favorite sites. Site search
uses Claude's web search tool, which may need to be enabled for your organization in the
Claude Console.

Then copy `.env.example` to `.env.local` and set `EXPO_PUBLIC_AI_URL` to the server's
address (your computer's LAN IP while developing). Restart `npm start`. The API key stays on
the server and is never bundled into the app. Set `APP_TOKEN` on the server and
`EXPO_PUBLIC_AI_TOKEN` in the app to stop strangers from using your server; without it the
server warns when it starts, and web pages can use it only from this computer (localhost).

### Which AI model, and what AI costs

Every AI feature uses **Claude Haiku 5.5** by default ($0.10 / $0.50 per million tokens in /
out): about a fortieth of Claude Opus 5.5, so most requests cost a fraction of a cent.
`server/aiModels.ts` picks the model; two settings move a group of features to another
model without a code change:

| Setting | Features | Default |
|---|---|---|
| `AI_MODEL_RECIPES` | recipe ideas, finding recipes on your sites | `claude-haiku-5-5`, medium effort |
| `AI_MODEL_READING` | receipts, food photos, typed or spoken lists, video captions | `claude-haiku-5-5`, low effort |
| `AI_MODEL` | both groups (the two above win over it) | |

For example `AI_MODEL_RECIPES=claude-sonnet-5-5` gives richer recipe ideas at about 20x the
cost. Only models listed in `MODEL_PRICES` (`server/aiCost.ts`) are accepted, so every
request can be priced. `AI_EFFORT_RECIPES` / `AI_EFFORT_READING` (`low`, `medium`, `high`)
change the effort. On Sonnet or Opus, a request a safety check declines is retried on a
fallback model; Haiku has no fallback, so the app shows its usual "couldn't read this" message.
Admin → AI can also pick the model and effort for each AI feature on its own; a pick there
wins over these settings (see "Pausing AI and the daily spending cap").

**Cost tracking.** Every AI request's real cost is worked out from the token counts Claude
sends back with each answer, at list prices, plus 1¢ per web search (`server/aiCost.ts`).
The hosted app writes one row per request to `public.ai_calls`: run
`supabase/migrations/0013_ai_calls.sql` once in the SQL Editor (until then the server logs a
warning and AI still works). Admin → Stats shows the totals: cost per feature, per person,
and the costliest account over 30 days. The migration has ready-made queries (cost per
person, per feature and model, per household). The local server prints one line per
request instead.

## Project layout

```
src/app/             Screens (Expo Router): Tonight, My Food, Taste, recipe detail
src/domain/          Pure logic, unit-tested: matching, expiry estimates, parsing, taste, partial amounts
src/data/recipes.ts  Built-in recipe library (works offline)
src/data/storeMeals.ts  Store meals: Trader Joe's, Costco, Aldi, Target, Walmart, Sprouts
src/data/drinks.ts   Zero-proof drinks; cocktails are in cocktails.web.ts (web build only)
src/db/              SQLite schema, migrations, and data access
src/ai/client.ts     Calls the AI server
src/lib/analytics/    PostHog analytics (events and scrubbing: src/domain/analytics.ts)
src/notifications.ts Nightly "use it up" and weekly "plan next week" reminders
src/sync/            Household sync: Supabase client, sign-in, sync engine, realtime
supabase/            Database tables + security rules (migrations/) and their tests (tests/)
server/              Tiny Node server that calls the Claude API (/recipes, /receipt, /food-photo, /find-recipes)
                     and YouTube / Instagram (server/social.ts); daily limits and cache (server/limits.ts)
```

## Recipe bank

Ready-made recipes live in Supabase (`recipe_bank`, from `0007_recipe_bank.sql`) and every
phone downloads them into its own SQLite, so suggestions from them are instant, free and
work offline. The app checks for new and changed recipes at start and when it comes back to
the front, at most every 6 hours, signed in or not (`src/sync/bank.ts`).

- Only our own tools write to the bank, with the `service_role` key. The app can only read.
- `recipe` holds the whole recipe in the app's `Recipe` shape. The trigger checks it and fills
  the search columns (`minutes`, `protein_g`, `tags`, `ingredients`, …) from it.
- New rows start as `draft` (hidden from phones). Set `status = 'published'` to send them out.
- Don't delete published recipes: set `status = 'retired'`, and phones drop them. Retiring a
  recipe retires its versions too.
- A quick or high-protein version is its own row with `variant_of` (the main recipe's id) and
  `variant` (`quick` or `high-protein`). Versions aren't suggested on their own: when the time
  limit rules out a dish, its 20-minute version takes its place, and when "High protein" is
  picked, its high-protein version does (Tonight and Week plan, `src/domain/bankVersions.ts`).
  The recipe screen links a dish and its versions.
- Bank recipes carry real nutrition, so their calories and protein aren't the estimate, and
  "High protein" goes by those grams (30 g a serving, 25 g at breakfast; see
  [High protein](#high-protein-new)).
- Bank first, AI second: when fewer than 3 suggestions are good matches for your food,
  Tonight offers fresh AI ideas (`src/domain/bankFirst.ts`). With `SUPABASE_SECRET_KEY`
  set on the AI server (the same key as daily limits; Netlify environment variable, marked secret), what the AI writes is
  saved to the bank as drafts for review (`server/bank.ts`).
- **Every week**, `npm run bank -- weekly --yes` writes those drafts in full (checked
  nutrition, plus a 20-minute and a high-protein version where they make sense) and publishes
  the ones that pass the checks. A scheduled Claude Code session runs it. See "The weekly run"
  in `scripts/recipe-bank/README.md`.
- To fill the bank, see `scripts/recipe-bank/README.md`.
- Collections (`/collections`) group bank, built-in and saved recipes into curated sets
  (Weeknight in 20, High-protein, Desserts, Baking day, No-cook, No-bake desserts, Microwave meals, each cuisine
  with 12+ dishes, …), each showing how many you can make now. Each cuisine with 12 or more dishes has a
  row of its own (Peruvian, Haitian, Persian…); smaller ones share their region's row (Latin American,
  Caribbean, Nordic…), and other names for a cuisine count with it (Tex-Mex with Mexican). No-cook, No-bake and
  Microwave come from the bank recipe's tags (`no-cook`, `no-bake`, `microwave`), then the
  title ("No-Cook …", "No-Bake …", "Microwave …", "Mug …"), never the steps, so a recipe
  that says "microwave to reheat" isn't a microwave meal. They're also chips under "Kind of
  recipe" on Tonight and Week plan (`src/domain/recipeTypes.ts`). Sets are rules over recipe fields (`src/domain/collections.ts`), never id lists,
  and skip recipes with an allergen for whoever you're cooking for.
- **Your own collections** come first on Collections ("Sunday dinners", "Grandma's recipes"):
  a name, an icon and an optional note. Fill one from "Add recipes" (search every recipe, or
  pick from Want to cook, your own recipes or any other collection), from "Add to collection"
  on any recipe's page, with "Write a recipe" (yourself or with the AI; it goes straight into
  the collection), or with "Ideas with AI" (new dishes that fit its name, note and what's in
  it; adding one saves it to My recipes). Take a recipe out with its ✕ (with Undo), rename,
  or delete the collection; the recipes themselves stay. The ready-made sets can't be
  changed. You chose what's in yours, so a recipe with an allergen for whoever you're
  cooking for isn't hidden there: it goes last and says so. Kept on this device in
  `user_collections` and `user_collection_recipes` (`src/db/userCollections.ts`,
  `src/domain/userCollections.ts`); not shared with the household yet.

## Admin

Taste → Admin (or Admin in the sidebar) is the owner's control room. It's in English only,
and split into sections:

| Section | What you can do |
|---|---|
| Overview | Stats (below) and a way into every section |
| People | Find anyone by email or account id; see their plan (Family and who pays included), Stripe status, payments, this period's usage, invites, household and admin history; give paid time, end it, reset their limits; make them a tester, block them from AI, delete the account |
| Revenue | Monthly recurring revenue, who pays, trials, churn, money collected by month, failed payments, who's set to cancel |
| Billing | Which plans are on sale (monthly, yearly, Family) and which is picked first, promotion codes, grace after a failed payment, and a check of the Stripe setup |
| Plans & limits | AI requests and YouTube searches a day, and recipe-site searches a month, on the free, paid and Family plans; the free-trial length |
| Features | Switch each costly feature on, to testers only, or off; which need the paid plan; who the testers are (below) |
| Invites | Turn invite-a-friend on or off; free days, how new a friend's account must be, rewards a year |
| AI | Pause every AI feature (or, for maintenance, every online feature); a daily AI spending cap; the Claude model and effort for each AI feature; when Tonight offers AI ideas |
| Content | An announcement banner for everyone, a note on the Upgrade card, the shop links and their affiliate ids |
| Recipe bank | Counts and search; read, publish, retire, bring back or delete draft recipes; fix a recipe in a form or as JSON |
| Activity log | Every admin change (promotion codes, recipe bank changes, testers, AI blocks and deleted accounts included), who made it and when |
| Feature guide | Every feature, how it works and how to check it |

Settings for everyone live in Supabase `app_settings` (`0005_app_settings.sql`); the server
reads them within a minute; apps that are open pick them up within seconds (Supabase
Realtime, `0019_admin_accounts.sql`) and others when they next open or come back to the
front (at most every 5 minutes while open). Prices stay in Stripe.

**Turning on the new sections:** run `supabase/migrations/0016_admin_controls.sql` in the
**Supabase SQL Editor** (safe to run again; needs 0001–0014, so run `0013_ai_calls.sql` and
`0014_family_plan.sql` first if you haven't; it stops with a message saying so). It used to
be `0013_admin_controls.sql`: if you ran that, run 0013_ai_calls, 0014 and then 0016 (it
replaces everything the old file made, and leaves `use_quota` to 0014). Until then, People,
the Activity log and saving limits say to run it first; the rest works, but changes aren't
logged. No new Netlify variables.

**The Recipe bank section** needs `supabase/migrations/0017_admin_recipe_bank.sql` too (after
0007 and 0016; safe to run again). Until then it says to run it, and drafts stay hidden.

**Testers, blocking AI, deleting accounts, and open apps hearing about changes** need
`supabase/migrations/0019_admin_accounts.sql` (after 0016; safe to run again). It adds the
`account_flags` table and its admin-only functions, `delete_account_prepare()` for the server,
and puts `app_settings` in Supabase Realtime. Until it's run, the Access and Delete cards say
to run it, nobody is a tester or blocked, and apps pick changes up at their regular check.
Switching features on or off and the AI models work without it. No new Netlify variables.

### People: helping someone

Search by part of an email (or paste an account id); it opens on the newest 25 accounts.
An account's page shows when they joined and last signed in, whether they're paid and why
(subscription, Stripe trial, a Family plan they pay for or someone in their household pays
for, with a button to open the payer's account, time you gave, invite week), their Stripe
customer and subscription (with **Open in Stripe** and copy buttons), this period's usage
against their limits (AI requests and YouTube searches today, recipe-site searches this
month; on a Family plan, the household's shared count),
their invite code and who invited them, their household and its members, and what admins
changed on the account. **Email them** opens your mail app.

- **Give paid time**: 7, 30, 90 days, a year, or any number up to 3,650, with an optional
  note for the log. It stacks on time you already gave and unlocks the paid plan (features
  and paid limits) without touching Stripe: someone who also pays is still charged.
  **End the paid time you gave** stops it now. Gifts live in `plan_grants`, apart from
  `user_plans`, so the Stripe webhook can't wipe them. Your plan shows "Paid plan ✓ Gift"
  and "Paid plan on us until <date>".
- **Reset** one kind or all limits for the current period (today, or this month for
  site searches). The used count moves to an `<kind>_reset` row, so the limit starts over
  while Stats and the spending cap still count it. On a Family plan the household shares
  one allowance (counted on the payer's account), so resetting anyone in it resets that
  shared count, and the log says so.
- **End their invite time** ends a running free week from invites.
- **Access**: **Tester** lets them use features you set to "Testers only" (Admin → Features),
  whatever their plan; admins count as testers already. **AI: Blocked** stops their AI
  features and YouTube search (they see "turned off for this account"; everything else
  works), for abuse or a bill that's running away. Admin accounts can't be blocked. A note
  only admins see says why. The server picks a change up within 30 seconds, their app within
  a few minutes. Stored in `account_flags` (0019); every change is in the Activity log.
- **Delete account**, for when someone asks. The card lists what will happen, and you type
  their email to confirm. The server (`POST /api/admin/delete-account`,
  `server/adminAccounts.ts`) then, stopping at the first thing that fails:
  1. cancels every Stripe subscription of theirs that's still running (no refund) and, if you
     tick **Also delete them in Stripe**, deletes the Stripe customer (their card and
     details; past payments stay in Stripe). If Stripe fails, nothing is deleted. A running
     subscription with `STRIPE_SECRET_KEY` not set is refused;
  2. takes them out of their household (`delete_account_prepare()`, 0019): the household
     and its shared food go if no one else is in it, and nights they were cooking go back to
     "anyone";
  3. deletes the sign-in through the Supabase Auth admin API, and with it everything stored
     for the account (plan, gifts, usage, invites, switches). AI cost records stay, without
     the account;
  4. writes the Activity log, without their email.
  Admin accounts and your own can't be deleted here. A Stripe event that arrives later for a
  deleted account is acknowledged and ignored. Food and recipes on their own phone stay there.
- Refunds, cancelling and card changes stay in Stripe's dashboard.
- Only the admin can read any of this: each lookup and change is a database function that
  checks `app_admins` first (`admin_find_users`, `admin_user_detail`, `admin_gift_paid`, …
  in `0016_admin_controls.sql`), and each change writes the activity log in the same step.

### Revenue (Admin → Revenue)

Read from Stripe when you open it (`GET /api/admin/revenue`), kept for 2 minutes;
**Refresh** reads again. Amounts are in the prices' currency. In test mode a banner says
so, and the numbers are test money.

- **Monthly recurring revenue**: what active subscriptions bring in a month after
  discounts, yearly plans counted as a twelfth. Subscriptions whose payment is failing
  are still counted while Stripe retries. Below it, about what that makes a year.
- **Paying, On a free trial, Payment trouble, Set to cancel**, and how many are on each
  plan.
- **Last 30 days**: new subscriptions, trials started, subscriptions that ended, churn
  (paying customers 30 days ago who have stopped) and how many trials of the last 90 days
  turned into a payment.
- **Collected by month**: paid invoices for the last 6 months, plus refunds in the last 30
  days.
- **Payments that failed**: open invoices Stripe couldn't charge, with who (linked to their account
  page), the amount, how many tries and Stripe's next try, **Open invoice in Stripe** and
  **Email them**. Why a card failed is on their account page under Payments.
- **Set to cancel**: who stops at the end of their period, and when.
- It reads up to 2,000 subscriptions and 2,000 paid invoices; past that it says the
  numbers are partial. If one part can't be read, the rest still shows with a note.

### Billing (Admin → Billing)

- **Selling the plan** (saved as the `billing_options` row of `app_settings`, used by the
  server within a minute and by open apps within seconds):
  - **Plans on sale**: monthly, yearly or both. Yearly also needs
    `STRIPE_PRICE_ID_YEARLY`. If you turn off the only plan that has a price, monthly
    stays on, so there's always something to buy. Checkout refuses a plan that's off.
  - **Family plan**: on sale or not (on by default; it also needs
    `STRIPE_PRICE_ID_FAMILY`). It follows the same monthly/yearly choice, and Family
    yearly needs `STRIPE_PRICE_ID_FAMILY_YEARLY`. When it's off, Upgrade offers only
    Individual and checkout refuses Family; people already on Family keep it.
  - **Picked first**: which plan Your plan selects when both are on sale.
  - **Promotion codes at checkout**: adds a promotion code box to Stripe Checkout
    (`allow_promotion_codes`). Off by default.
  - **Grace after a failed payment**: 0–30 days that someone stays paid while Stripe
    retries (default 3; 0 = free as soon as a payment fails).
- **Promotion codes**: lists the codes in Stripe, with uses, limits and expiry; **Turn
  off** / **Turn on** and **Open in Stripe**. **New code** makes a Stripe coupon and
  its code in one step: percent or amount off (in the price's currency), for the first
  payment only, some months or every payment, an optional most-uses limit and expiry, and first-time
  customers only. Codes are letters, digits and dashes, 3–40 long. People can only use
  them when promotion codes at checkout are on.
- **Stripe setup**: whether the secret key is set and if it's a test or live key, the
  webhook signing secret, every price (Individual and Family, monthly and yearly: amount,
  and whether they're active), the webhook
  at `/api/billing/webhook` (on, and listening to every event the app needs) and the
  trial length set on Netlify. Keys are never shown, only whether they're set; they stay
  in Netlify's environment variables. A summary at the top names anything to fix.
- **Prices** are read only. Change them in Stripe (a new price, then its id in Netlify).
- **On someone's account page** (People), **Payments** lists their last 20 charges: paid,
  failed (with why) or pending, refunds, the receipt and a link to Stripe.

Everything here goes through `/api/admin/<action>` (`netlify/functions/admin.mts`, logic
in `server/adminBilling.ts`): `GET revenue`, `billing`, `payments?user=<id>` and
`POST promo`. Each request checks your Supabase login and `app_admins`, like Stats. It
uses the Stripe and Supabase variables already set for payments; without
`STRIPE_SECRET_KEY` the page says Stripe isn't connected. New promotion codes and turning
one off or on are written to the activity log. **No new SQL and no new Netlify
variables.**

To try it in Stripe test mode: turn on promotion codes at checkout, make a code, then
upgrade on the web with card `4242 4242 4242 4242` and the code. Card
`4000 0000 0000 0341` saves but fails when charged, so it shows up under Payments that failed
(at the end of a trial, or after Stripe's next retry).

### Plans & limits

- **Limits**: the `plan_limits` table, free, paid and Family × AI requests and YouTube
  searches a day and recipe-site searches a month (0 = none on that plan, up to 100,000).
  Saving changes only the number, never whether it's a day or a month. A Family household
  shares one allowance. The server uses a new limit on the next request. (Running
  `0014_family_plan.sql` again puts its default numbers back.)
- **Free trial**: days before the first payment at Checkout (0 = none, up to 730). Until you
  save one, `STRIPE_TRIAL_DAYS` in Netlify decides; **Use the Netlify setting** goes back to
  it. Only new checkouts by people who never subscribed get one.

### Pausing AI and the daily spending cap (Admin → AI)

- **Pause AI** stops every AI request for everyone within a minute (ideas, written recipes,
  high-protein versions, receipts, food photos, the item reader, site search, video recipes).
  People see your message, or a standard one; add a Spanish one too, or the standard Spanish
  message is used. Nothing is sent to the AI and nothing counts against limits. YouTube
  search and everything else keep working.
- **Daily spending cap**: whole US dollars a day for the whole app (0 = no cap). Before each
  AI request the server adds up what AI actually cost today (UTC, all accounts: the
  `ai_calls` record, via `ai_spend_today()` in 0016) and, once that reaches the cap, answers
  with a "back at midnight UTC" message. Admin → AI shows today's measured spend. If the
  record can't be read (before `0013_ai_calls.sql`), it counts today's AI requests at the
  estimated $0.0016 each instead (`server/aiEstimate.ts`). Either way it isn't your bill, so
  set a spend limit in the Claude Console too. If neither total can be read, AI stays on.
- **Maintenance**: set "Pausing stops" to **Every online feature** and the pause also stops
  recipe links, YouTube and Instagram imports (every `/api` route), with a maintenance
  message (or yours). Sign-in, billing and the Stripe webhook, invites, sharing and Admin
  keep working, so you can always turn it back on. Warn people first with an announcement
  (Admin → Content).
- **AI model for each feature**: Server default, Haiku 5.5, Sonnet 5.5 or Opus 5.5, and an
  effort (low, medium or high), for each AI feature. Server default follows the Netlify
  variables (`AI_MODEL_RECIPES`, `AI_MODEL_READING`, `AI_EFFORT_*`; see "What AI costs"); a
  pick wins over them, and a picked model without an effort gets that model's usual effort
  (medium for recipes on Haiku, otherwise low). Saved as the `ai_models` row of
  `app_settings`; the server uses it within a minute. Only models the server can price are
  offered, so the spending cap and Stats stay right. Sonnet costs about 20 times Haiku, Opus
  about 40 times.

### Content (Admin → Content)

Saved in `app_settings` (`announcement`, `upgrade_note`, `shop_links`); open apps pick changes up
within seconds, others when they next open. Only the app reads them.

- **Announcement**: a banner at the top of Tonight, Plan, My Food and List, in English and
  Spanish (blank Spanish = English), as news or a warning, with an optional link (`https://…`
  or a screen like `/my-plan`) and an end date. People can close it (unless you turn that
  off); changing the message or link makes it show again for everyone.
- **Upgrade card note**: one line on the Plan screen's Upgrade card, e.g. a sale and its
  promotion code. Prices stay in Stripe.
- **Shop links**: turn the gear links (recipes and the gear wishlist), protein powder links
  and Walmart grocery links (Send to… on the list) on or off, and set the Amazon and Walmart
  affiliate ids. Blank uses the build's `EXPO_PUBLIC_` ids; ids that don't look right are
  ignored.

### Recipe bank (Admin → Recipe bank)

The shared recipes phones download (`recipe_bank`, `0007_recipe_bank.sql`), with counts of
published, draft and retired recipes, search by title or id, and filters (status, where a
recipe came from, main recipes only).

- A recipe's page shows it as phones get it, its versions (or its main recipe), and:
  **Publish** a draft (its draft versions go too; a version needs its main recipe published
  first), **Retire** (its versions go too), **Bring back** (its versions stay retired: bring
  each back on its own page), **Delete draft** (drafts only: phones never had them).
- **Edit** fixes the title, times, servings, cuisine, main protein, tags, why it's good,
  ingredients (amount, name, how much of the package, optional) and steps; **Edit the JSON**
  changes anything else. The page checks the recipe the way phones read it before saving, and
  the database checks it again (0007's rules). Changing ingredients or steps drops the
  baby-friendly review until `npm run bank -- baby` reviews it again.
- Phones download changes at their next check (within about 6 hours). Each change is in the
  Activity log.
- Every action is an admin-only database function in `0017_admin_recipe_bank.sql`
  (`admin_bank_set_status`, `admin_bank_update`, `admin_bank_delete_draft`); a read policy
  lets only the admin see drafts.
- The bank tool still writes new recipes, versions, nutrition and baby reviews. `load
  --update-published` replaces whole recipes, so leave out a dish you fixed in Admin, or make
  the same fix in `recipe-bank/edits.json`. Drafts from AI requests are rough: `import-ai`
  usually has them written in full.

### Activity log

Every change made in Admin (settings, limits, paid time given or ended, resets, recipe bank
changes, testers and AI blocks) is
written by the database itself into `admin_activity`, with who did it and when. Deleted
accounts are written there by the server, without the email. New
promotion codes and turning one off or on are written there by the server. Settings
and limits changed in the SQL Editor are logged too, without a name. Only the admin can read
it (Admin → Activity log, newest first). The server's secret key can add entries but not
change or delete them.

### Switching a feature off, or to testers only (Admin → Features)

Each costly feature (the list below) is **On**, **Testers only** or **Off**; until you save,
everything is on. Saved as the `feature_switches` row of `app_settings`.

- **Off**: nobody can use it, on any plan, admins included. The app shows a lock saying it's
  turned off for now, and the server refuses it (HTTP 403) without using an AI request.
- **Testers only**: just the accounts marked as testers (Admin → People → an account →
  Access, `0019`) and admins, whatever their plan; testers skip the paid lock too. Everyone
  else sees that it's still being tested. The Features page lists the testers.
- The server checks, in order: switched off, this account blocked from AI, testers only, then
  free or paid. It reads the switches within a minute; open apps show them within seconds.
- Only the hosted app checks them: with the local server, everything is on.

### Free and paid features

Each costly feature is Free or Paid. Until you save a choice, everything is free except the
AI high-protein version and the Spending page.

| Feature | What it covers |
|---|---|
| AI high-protein version | "High-protein version with AI" on a recipe |
| AI recipe ideas | Tonight's AI ideas and "Ask for something specific", Cook with these |
| AI-written recipes | Add a recipe → "Write the full recipe with AI", and the same on an idea |
| Receipt scanning | Scan a receipt |
| Food photos | A photo of your fridge or shelf |
| AI item reader | Import a list → "Let AI try" on lines it couldn't read |
| Recipe site search | Import → "Find on your sites" |
| Recipes from videos | The AI reading a recipe out of a video's caption or transcript |
| YouTube search | Searching YouTube in the app (your creators' latest videos stay free) |
| Spending page | Sidebar → Spending, Food report → See spending, Scan → See spending after a receipt (no AI; receipt prices are saved on every plan). Switched off or testers only: those links are left out for the people it's shut to |

- **On the free plan, a paid feature** shows a lock with "See plans" in the app, and the
  server answers "This is part of the paid plan" (HTTP 402) without using an AI request.
  Your plan lists the paid-only features under "Go paid".
- **Who counts as paid**: Individual, Family (including a Family plan someone else in your
  household pays for), a Stripe free trial, paid time you gave (Admin → People) and a free
  week from an invite, the same as the allowances. The app reads this from `my_plan()`
  (migration 0014), and from your own rows before 0014 has been run.
- **Changes take effect** on the server within a minute, and in apps that are open within
  seconds (others when they next open). Until a phone catches up, the server's message
  explains the refusal.
- It needs what the daily limits need (`0004`, and `SUPABASE_SECRET_KEY` on Netlify). The
  choice is stored as the `paid_features` row of `app_settings`. No new migration is needed:
  the first save adds the row. If the server can't read it, it uses the defaults; if it can't
  read someone's plan, it lets the request through, like the limits. The local server has no
  plans, so nothing is paid there.
- The feature list is in `src/domain/features.ts` and `server/features.ts` (a test keeps the
  two the same).

Only accounts in `app_admins` see the Admin screen, and the database refuses changes from
anyone else. To make yourself an admin, run this once in the SQL Editor with the email you
sign in with:

```sql
insert into public.app_admins (user_id)
select id from auth.users where email = '<your email>'
on conflict do nothing;
```

### Owner dashboard (Admin → Overview)

The Admin screen opens with Stats: sign-ups (total, last 7 and 30 days), people active
today, AI requests per day for 30 days with their measured cost (per feature and per person),
paid vs free accounts,
households, and recipe bank size, plus a 30-day chart of daily active people and AI requests.

- **Where the numbers come from:** `GET /api/admin/stats` (`netlify/functions/admin.mts`,
  logic in `server/adminStats.ts`). Read-only queries with the server's secret key: Supabase
  Auth's user list for sign-ups, `usage_daily` for activity and AI requests ("active" = at
  least one AI request or video search that day), `ai_calls` for what AI really cost,
  `user_plans`, `billing_customers`, `households`/`household_members` and `recipe_bank` for
  the rest.
- **Who can see them:** the server reads the caller's Supabase login token
  (`server/auth.ts`), then checks that the account is in `app_admins`, the same list the
  Admin screen uses. Not signed in → 401; signed in but not an admin → 403. If `app_admins`
  can't be read, nobody is an admin. The admin check runs on every request.
- **Env vars:** nothing new. It uses `SUPABASE_URL`, `SUPABASE_ANON_KEY` and
  `SUPABASE_SECRET_KEY` (or the older `SUPABASE_SERVICE_ROLE_KEY`), which `/api` already
  needs; they must be scoped to Functions, and the secret key must stay out of any
  `EXPO_PUBLIC_` variable. Without the secret key the route answers 503.
- **AI cost:** measured from `ai_calls` (see "What AI costs"): the total, the average per
  request, cost per feature, cost per person and the most one person ran up in 30 days.
  Before `0013_ai_calls.sql` runs, the tiles fall back to an estimate:
  `EST_AI_COST_PER_REQUEST_USD` in `server/aiEstimate.ts` = $0.00155, from an assumed 3,000
  input and 2,500 output tokens per request at Claude Haiku 5.5 list prices.
- **Caching:** the finished numbers are kept in the function's memory for 3 minutes, so
  refreshing doesn't hit the database each time.
- **Missing tables:** a metric whose table isn't there yet (for example `billing_customers`
  before `0009_billing.sql`) comes back as `null` with a note, and the tile shows "—".
- **Desserts and baking** (a second card under Stats): whether desserts pull their weight.
  For the last 30 days it shows active people, how many picked the Dessert meal on Tonight,
  saw and tapped "Sweet ways to use it up", turned on the weekly treat and the make-ahead
  treat, and what share of "I made this" meals were desserts and bakes. It compares that
  with the recipe bank's share (published recipes tagged dessert or baking, not their
  versions). After 30 meals cooked it says whether the bank has room for more desserts.
  - **What is counted:** `feature_use` in `supabase/migrations/0018_feature_use.sql`. Each
    row is one person, one day, one feature name and a count. No recipes, foods or text,
    nothing for someone who isn't signed in, and the rows go when the account does. The app
    writes only through `count_feature()`, which accepts the eight names in
    `src/sync/featureUse.ts` and stops at 500 a day. People can read their own rows; the
    dashboard reads all of them with the server's secret key.
  - **Turning it on:** run `0018_feature_use.sql` in the Supabase SQL Editor (safe to run
    again). Until then the card says the table isn't there, and the app stops trying to
    count for the session.
- **What people look for** (a third card): which recipes to add. For the last 30 days, the
  recipe searches that found nothing, the restaurants people asked for copycat ideas of,
  and the sites of recipe links and video links people pasted (`allrecipes.com`,
  `youtube.com`, never the link), each with how many people and how many times.
  - **The rules:** a term is never linked to a person and shows only once 3 or more
    different people asked for it. Terms are cleaned on the phone
    (`src/domain/interest.ts`: lowercase, single spaces, at most 40 characters) and dropped
    if they have a digit, an `@`, a link, or look like an email or phone number; sites are
    a domain only, and one with a digit (`food52.com`) isn't counted. Only signed-in people
    are counted, at most 30 terms a day each, and each term once per session. A search is
    counted once it has found nothing for a moment (1.5 s), so the words typed on the way
    aren't.
  - **How:** `supabase/migrations/0025_search_interest.sql`. `count_interest()` stores the
    kind, the term and a keyed hash of (account, kind, term), so different people can be
    counted without knowing who: the hashing secret is in `private.interest_secret`, which
    no API key can read, the server's secret key included. `interest_counts()` returns only
    terms 3+ people asked for, and only the server's secret key can call it; nobody can read
    the table itself, people's own terms included. A term nobody has asked for in 180 days
    is deleted by the next `count_interest()` call. Each row's hash is tied to its term, so
    a person's different searches can't be put together, and deleting an account leaves
    nothing that points back to it.
  - **Turning it on:** run `0025_search_interest.sql` in the Supabase SQL Editor (safe to
    run again; it keeps its secret). Until then the card says `interest_counts` isn't there,
    and the app stops trying to count for the session (`src/sync/searchInterest.ts`).
- Load in batches of a few hundred rows per transaction.

## Checks

```bash
npm test            # unit tests for the domain logic
npm run typecheck
npm run lint
```

The security rules have their own test. It runs against a local Postgres, with a stand-in
for Supabase's auth:

```bash
cd supabase/tests && createdb fc_test && psql -v ON_ERROR_STOP=1 -d fc_test -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0002_item_details.sql -f ../migrations/0003_food_history.sql -f ../migrations/0008_bookmarks.sql -f rls_test.sql -f ../migrations/0004_usage_limits.sql -f quota_test.sql
```

And the recipe bank's rules and checks:

```bash
cd supabase/tests && createdb fc_bank_test && psql -v ON_ERROR_STOP=1 -d fc_bank_test -f auth_stub.sql -f ../migrations/0007_recipe_bank.sql -f recipe_bank_test.sql
cd supabase/tests && createdb fc_settings_test && psql -v ON_ERROR_STOP=1 -d fc_settings_test -f auth_stub.sql -f ../migrations/0005_app_settings.sql -f app_settings_test.sql
cd supabase/tests && createdb fc_referral_test && psql -v ON_ERROR_STOP=1 -d fc_referral_test -f auth_stub.sql -f ../migrations/0004_usage_limits.sql -f ../migrations/0012_referrals.sql -f referral_test.sql
cd supabase/tests && createdb fc_family_test && psql -v ON_ERROR_STOP=1 -d fc_family_test -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0004_usage_limits.sql -f ../migrations/0012_referrals.sql -f ../migrations/0014_family_plan.sql -f family_test.sql
cd supabase/tests && createdb fc_cooks_test && psql -v ON_ERROR_STOP=1 -d fc_cooks_test -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0011_meal_plan_cooks.sql -f ../migrations/0015_meal_plan_daytime_cooks.sql -f meal_plan_cooks_test.sql
cd supabase/tests && createdb fc_join_test && psql -v ON_ERROR_STOP=1 -d fc_join_test -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0020_household_join_guard.sql -f household_join_test.sql
cd supabase/tests && createdb fc_prices_test && psql -v ON_ERROR_STOP=1 -d fc_prices_test -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0002_item_details.sql -f ../migrations/0003_food_history.sql -f ../migrations/0022_food_report_details.sql -f ../migrations/0023_prices.sql -f ../migrations/0023_prices.sql -f prices_test.sql
cd supabase/tests && createdb fc_meals_out_test && psql -v ON_ERROR_STOP=1 -d fc_meals_out_test -f auth_stub.sql -f ../migrations/0001_household.sql -f ../migrations/0024_meals_out.sql -f ../migrations/0024_meals_out.sql -f meals_out_test.sql
cd supabase/tests && createdb fc_interest_test && psql -v ON_ERROR_STOP=1 -d fc_interest_test -f auth_stub.sql -f ../migrations/0025_search_interest.sql -f ../migrations/0025_search_interest.sql -f search_interest_test.sql
```

And the Admin controls (every migration, then the test):

```bash
cd supabase/tests && createdb fc_admin_test && psql -v ON_ERROR_STOP=1 -d fc_admin_test -f auth_stub.sql $(for f in ../migrations/00*.sql; do printf -- '-f %s ' "$f"; done) -f admin_controls_test.sql
cd supabase/tests && createdb fc_admin_bank_test && psql -v ON_ERROR_STOP=1 -d fc_admin_bank_test -f auth_stub.sql $(for f in ../migrations/00*.sql; do printf -- '-f %s ' "$f"; done) -f admin_recipe_bank_test.sql
cd supabase/tests && createdb fc_admin_accounts_test && psql -v ON_ERROR_STOP=1 -d fc_admin_accounts_test -f auth_stub.sql $(for f in ../migrations/00*.sql; do printf -- '-f %s ' "$f"; done) -f admin_accounts_test.sql
```

And running 0004 and 0012 again after everything (they keep the later `use_quota`), then the
Admin controls test on the result:

```bash
cd supabase/tests && createdb fc_rerun_test && psql -v ON_ERROR_STOP=1 -d fc_rerun_test -f auth_stub.sql $(for f in ../migrations/00*.sql; do printf -- '-f %s ' "$f"; done) -f rerun_test.sql -f admin_controls_test.sql
```

## Shipping to the App Store

When you're ready: `npx eas-cli@latest build -p ios`, then `npx eas-cli@latest submit -p ios`.
This needs an Apple Developer account ($99/yr), and the bundle ID in `app.json` must be one
you own. Deploy `server/` somewhere public (Fly.io, Render, or similar) first, and point
`EXPO_PUBLIC_AI_URL` at it. For the age rating questions, see Drinks above. Do the one-time
update setup below before the first store build, so that build can receive updates.

## Shipping updates without a new build (Expo Update)

Once the app is in the App Store or Google Play, changes to the JavaScript and images (screens,
text, planning logic: most changes here) can go straight to people's phones with
`eas update`, without a new store release. Native changes still need a new build: a new
library with native code, an Expo SDK upgrade, or a plugin or permission change in `app.json`.
Expo Update is free on Expo's free plan, with limits on how many users it serves. (Expo
used to call it EAS Update; the `eas` commands and `eas.json` keep that name.)

Expo Go (`npm start`, above) doesn't need any of this: it always loads the current code from
your computer.

**Already set up in the repo:**

- `expo-updates` is installed.
- `app.json` has `"runtimeVersion": { "policy": "fingerprint" }`. The runtime version changes
  by itself whenever the native code changes, so an update never reaches a build it would
  break. Those phones just don't get it, and you make a new build instead.
- `eas.json` has two build profiles, each with its own update channel: `preview` (installed
  straight onto test phones) and `production` (App Store and Google Play). Expo keeps the
  build numbers (`appVersionSource: remote`) and raises them on each production build.
- Until `updates.url` is in `app.json` (step 2 below), builds have updates switched off, so
  nothing changes yet.

**To do once, on your computer** (needs your Expo account):

1. Log in: `npx eas-cli@latest login`.
2. Link the project and turn updates on: `npx eas-cli@latest update:configure`. It adds
   `extra.eas.projectId` and `updates.url` to `app.json`; commit that change.
3. Give builds and updates the app's settings. They don't read `.env.local` or Netlify, only
   the variables stored on expo.dev for each environment. Add every `EXPO_PUBLIC_` variable
   from `.env.example` (Supabase URL and anon key, AI server URL and token, store tags and
   prices) to the `preview` and `production` environments: on expo.dev under the project's
   Environment variables, or with `npx eas-cli@latest env:set --name EXPO_PUBLIC_SUPABASE_URL
   --value … --environment production --visibility plaintext`.
4. Make a preview build and install it on your phone:
   `npx eas-cli@latest build --profile preview --platform android` (or `ios`). Android installs
   straight from the build's link. An iPhone needs the paid Apple Developer account (see
   above) and has to be registered first with `npx eas-cli@latest device:create`. Store builds
   use `--profile production`, then `eas submit` (see above).

**Each time you ship a change** (after it's merged to `main`):

```bash
npx eas-cli@latest update --channel preview --environment preview --message "What changed"
```

Check it on a preview build, then send the same change to everyone:

```bash
npx eas-cli@latest update --channel production --environment production --message "What changed"
```

Phones download an update in the background when the app opens and use it from the next
launch; to see it right away, close and reopen the app twice. To undo a bad update, run
`npx eas-cli@latest update:rollback`: it puts phones back on the previous update, or on the
one built into the app.

## Roadmap

- **Security to do: keep the server keys out of builds and branch previews.** The table in
  "Netlify settings" says Functions scope only, but in Netlify today (checked December 2026)
  `ANTHROPIC_API_KEY` and `SUPABASE_SECRET_KEY` are set for **Builds, Functions and
  Runtime**. So the build step can read them, and so can anything a branch adds to it (an npm
  script, a config plugin, a new dependency). Both are also set for **deploy previews and
  branch deploys**, so every branch's preview runs with keys that can spend on the Claude
  account and read or change every user's data in Supabase (the secret key bypasses row-level
  security). Previews sit behind the team login, which limits who can open them but not what
  a branch's own code does. To fix it:
  1. Check again that the web build doesn't need them. In December 2026 nothing in the build
     (`npx expo export --platform web`, `netlify.toml`, `app.json`, `metro.config.js`) read
     either name; only the functions (`netlify/functions/`, `server/`) and the recipe-bank
     scripts you run by hand do. The web bundle only mentions the names in help text.
  2. In Netlify → Project configuration → Environment variables, set both to the
     **Functions** scope only.
  3. For deploy previews and branch deploys, either leave them unset (AI and daily limits are
     then off on previews) or give them their own keys: a separate Claude API key with a low
     spending limit, and the secret key of a separate staging Supabase project.
  4. Redeploy main, then check that AI ideas, daily limits and Admin still work in production.

  `STRIPE_SECRET_KEY` and `YOUTUBE_API_KEY` are already Functions scope only, but they're
  set for deploy previews and branch deploys too, so step 3 applies to them as well.
- **To do, maybe: a Baby-friendly review of the older bank recipes.** 726 published recipes
  (December 2026, mostly the 870 dishes added that month) passed the app's baby rules but
  never had the one-time review, so they keep the label on the rules alone, with no tips. The
  weekly run reviews only what it publishes. To catch up, follow "Baby-friendly review" in
  `scripts/recipe-bank/README.md` (`baby --submit`, `--collect`, `--load`): about $14 at the
  high guess, likely under $10 (December's weekly reviews cost under a cent each).
- **To do: the recipe bank in Spanish.** Today every bank and built-in recipe shows in English
  to Spanish readers; only the measure words are translated ("2 tazas"). The plan: a one-time
  batch that adds Spanish text (title, steps, amounts, ingredient names to show) to all
  published recipes, then the same translation in the weekly run for new ones, and the recipe
  and cooking screens showing it when the app is in Spanish. Ingredient names stay in English
  underneath, so matching your food and unit conversion keep working. Once that's in,
  recipes people ask the AI for in Spanish can be saved to the bank too (today they aren't).
- **To do: turn on over-the-air updates** before the first store build. It's a one-time setup
  on your computer that needs your Expo account: log in, `eas update:configure`, add the
  `EXPO_PUBLIC_` variables on expo.dev, then a preview build. See "Shipping updates without a
  new build" above.
- **Sign in with Apple and Google**, next to the email code. This needs an Apple and
  Google developer setup, plus a development build instead of Expo Go.
- Daily nutrition that also counts leftovers and snacks, and uses packaged-food nutrition
  from barcodes.
- An App Store build: icon, splash screen, onboarding, and a privacy policy.
- Desserts and baking: an opt-out for the feature counts in Settings, and "Who's cooking" for
  the weekly treat if the dashboard shows households use it. See
  [docs/desserts-and-baking.md](docs/desserts-and-baking.md).
