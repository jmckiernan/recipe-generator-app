# Desserts and baking as a core feature

December 14, 2026. Goal: desserts, baked goods and the like get the same treatment as cooking
across the app: you can find them, plan them, use up food with them, and trust the recipes.

## Where we started

- Desserts were treated as **sides**. Every meal filter (breakfast, lunch, dinner) and the week
  planner left them out, and there was no way to ask for one.
- The recipe bank had **no dessert meal**: of 562 planned dishes, none were desserts. The few
  sweets (no-bake treats, Ninja Creami pints) were tagged `side`.
- **Lighter / Hearty** applied dinner rules to sweets: olive oil instead of butter, spinach added,
  a fried egg on top.
- **Money saved** compared every serving with a $15 takeout dinner, so a batch of 36 cookies
  claimed 36 dinners of savings.
- Baking staples (baking soda, baking powder, vanilla) weren't assumed, so most baking recipes
  looked like a shopping trip.
- Holiday baking matched "Chicken pot pie" and crab cakes.

## Phase 1 (this change)

| Surface | What changed |
| --- | --- |
| Recipe types (`src/domain/recipeTypes.ts`) | A **Dessert** meal, and four baking chips: Cookies & bars, Cakes & cupcakes, Pies, tarts & crisps, Breads & muffins. Chips know which meals they belong to, so Dinner hides baking and Dessert hides soup. The classifier reads tags first, then the title's *form* (not its flavor), and keeps savory look-alikes (crab cakes, pot pie, egg muffins, Yorkshire pudding, biscuits and gravy) as dinners. |
| Tonight | **Dessert** in the meal switch; meal-aware "Kind of recipe"; **🧁 Sweet ways to use it up** card for expiring bananas, berries, dairy. |
| Week plan | **🧁 Weekly treat**: one dessert or bake on the first Saturday or Sunday, or sooner when it saves food that won't last that long; picked after dinners from the food they leave; on the shopping list; swappable. |
| Collections and search | Desserts, Baking day, and one per baking chip (8+ recipes). "dessert", "cookies", "pastel", "baking" find them. |
| Seasonal | **Fall baking** theme (September to Nov 19); holiday baking uses the dessert/bake classifier. |
| Recipes | 9 built-in bakes that use what goes soft first. Baking soda, baking powder and vanilla are default staples; Profile has "Add baking basics". |
| Recipe page | No Lighter / Hearty for desserts and bakes. |
| Money saved | Desserts and bakes count against a bakery treat (35% of takeout), not a dinner. |
| AI ideas (`server/core.ts`) | Accepts the dessert meal; baking rules (exact amounts, oven temperature, pan, time range, doneness cue, cooling as a step, servings = what it makes). |
| Recipe bank generator | `dessert` meal (10% of the bank) and `sweet` protein family; baking rules in both prompts; batch servings up to 48; `baking` tag only when something goes in the oven. |

## Phase 2: next

In rough priority order.

1. **Fill the bank with desserts.** Done: 108 new dishes (63 desserts, 2 savory bakes,
   43 others) are published, 178 rows with their quick and high-protein versions, so the
   dessert chips and collections now have bank recipes behind them. A further 200 dishes
   (21 desserts, 24 baked, the rest everyday meals) were written, read through, and
   corrected where the reading found mistakes (`recipe-bank/edits.json`). They are
   published too: 434 rows, each checked live against the local bank and parsed as the
   app reads it. The 7 published dishes whose ingredient names had lost their accents
   ("gruy re", "za atar") were updated with the fixed names.
2. **Retag the published bank.** Done: `retag --desserts` tagged the 136 published sweets
   that lacked it `dessert` (32 baked ones also `baking`) and took `side` off the 106
   no-bake desserts, Creami pints and mug cakes that carried it, so they no longer show
   under "Light & healthy" unless tagged `healthy` themselves (110 did before, 30 now).
   The build applies the same rule (`sweetTags`), so a reload can't undo it. One savory
   dish the classifier had counted as a dessert ("green chile relleno muffin cups") was
   fixed in the classifier instead of being tagged.
3. **Bakery copycats.** Done: 8 built-in copycats in `src/data/bakeryCopycats.ts`. Each
   saves about the listed amount per serving against the shop's in-store price for one:
   Starbucks iced lemon loaf ($3) and pumpkin loaf ($3), Panera blueberry muffin ($3),
   Cinnabon Classic Roll ($4), Crumbl chocolate chip cookie ($3), Magnolia Bakery banana
   pudding ($4), Cheesecake Factory Original cheesecake ($8), and Auntie Anne's cinnamon
   sugar pretzel ($4).
   - Favorites are now "Favorite restaurants & bakeries", and each new bakery shows up as a
     quick-add chip.
   - A favorite bakery ranks its copycats higher at Dessert, with the saving as the reason.
   - "Get copycat ideas" for a bakery opens Tonight at Dessert and asks for its baked goods
     and treats (`src/domain/copycats.ts`). A place counts as a bakery when all its copycats
     in the app are desserts, or, with none, when its name says so ("… Bakery", "Donuts").
     Starbucks and Panera have savory copycats too, so they stay restaurants.
   - A new "Copycats" collection gathers the restaurant and bakery copycats.
   - The AI prompt knows that bakery copycats are treats for dessert (or breakfast), and that
     their savings compare one homemade serving with one from the shop.
   - The recipe card now reads "Homemade take on the {dish} from {place}", so names like
     "Auntie Anne's" don't become "Auntie Anne's's".
   Bank recipes still can't carry a copycat; the generator would need a field for it.
4. **Dessert leftover remixes.** Done. Leftover bakes now get remix ideas (`src/domain/remix.ts`):
   - Cake and cupcakes stand in for cake: "Leftover cake trifle" and "Cake truffles from
     leftover cake", both new built-ins.
   - Cookies stand in for cookies: "Ice cream sandwiches from leftover cookies", also new.
   - Brownies stand in for both brownies and cake.
   - Bread, rolls, croissants, muffins, cinnamon rolls and donuts stand in for bread. That
     covers the bank's bread pudding, French toast (brioche) and day-old-bread strata and
     panzanella. It doesn't cover pita, garlic bread or a gluten-free loaf.
   - Banana bread, a lemon loaf and pound cake slice like cake and soak like bread, so they
     count as both.
   - Cheesecake, tres leches, soft pretzels and dishes that are already a remix (bread
     pudding, French toast) stand in for nothing.

   A sweet leftover only goes into a sweet dish (a dessert, French toast, pancakes), and a
   savory one never goes into a dessert. This also fixed an older bug: leftover chicken
   fried rice and cilantro-lime rice used to suggest rice pudding first. Plain rice and
   plain bread go either way, so a homemade loaf can become strata or bread pudding. A
   recipe asking for a gluten-free, vegan or sugar-free version isn't covered by a regular
   leftover, and bread "for serving" on the side doesn't count.

   Stale bread in My Food shows the bank's bread pudding in "Sweet ways to use it up", whose
   text now mentions it. Overripe bananas already made banana bread there. Plurals like
   "cookies" and "brownies" no longer normalize to "cooky" and "browny", so a pack of
   cookies in the fridge now matches a recipe's "cookie".
5. **Baking prices.** Done. `src/domain/cost.ts` PRICES now has baking staples at store-brand
   shelf prices (Walmart, December 2026): flour ($0.18 a cup, a 5 lb bag for about $3), sugar,
   brown and powdered sugar, chocolate chips ($2 a cup, a 12 oz bag), chocolate, cocoa
   ($0.15 a tbsp), vanilla ($0.45 a tsp), yeast, condensed and evaporated milk, oats, pecans,
   walnuts, coconut, maple syrup, graham crackers and crumbs, pudding mix and vanilla wafers.
   Butter ($0.12 a tbsp), eggs ($0.25), heavy cream ($1.40 a cup) and sour cream ($0.08 a tbsp)
   were updated to the same prices; the old figures were about double for butter and sour cream.
   Fixes that mattered for bakes:
   - Salt fell to the "other" group and cost $0.70 a recipe, and water $0.70 or more. Both
     are now free. Most bank recipes list salt, so most cost a little less.
   - Foods priced by their last word: "vanilla ice cream" and "whipped cream" were heavy cream,
     "almond butter" butter, "chickpea flour" flour, "canned salmon" fresh salmon. Each has its
     own price now.
   - Pack sizes: "4 (8-oz) packages" of cream cheese read as 8 oz, and "4 chops (about 8 oz
     each)" as one chop. A count is now multiplied by the size of one when the size follows
     the count directly or says "each" ("8 (about 3 lb)" stays a total).
   - Sums: "1 cup + 6 tbsp" and "2 tbsp (crust) + 1¼ cups (filling)" add up. An extra in
     brackets ("plus 1 tbsp for dusting") doesn't.
   Results: a chocolate chip cookie is about $0.20, the Cheesecake Factory-style cheesecake
   $1.50 a slice (was $1.00), banana pudding $1.00 (was $0.60). Every bakery copycat's home
   cost plus its saving stays at or below the shop's price, now checked by a test. In the
   golden snapshots, only budget mode moved: recipes that need chocolate chips or cocoa
   bought dropped a few places, and the top 26 didn't change.
6. **Baking-aware scaling.** Done. `src/domain/pans.ts` reads the recipe's pan from its steps
   ("Grease a 9 x 13 inch baking dish", "two 9-inch round cake pans", "6 (6-oz) ramekins",
   "a rimmed baking sheet") against a table of 27 common pans: squares, rectangles, rounds,
   springforms, oven skillets, loaves, Bundts, pies, sheet pans, muffin tins and ramekins.
   It finds a pan in 120 of the 154 sweet recipes; the rest are stovetop, no-bake, mug or
   blender desserts. A skillet only counts when the dish bakes, so stir-fries and bananas
   foster get nothing. When the batch changes by 10% or more, the steps card and cook mode
   say which pan to use and how the time changes:
   - Flat pans compare by area, so the batter stays about as deep: brownies doubled go from
     an 8x8 into a 9x13 at about the usual time; a 9x13 halved goes into an 8x8. A pan that
     is a bit small says it needs longer; a bit big, start checking early.
   - Loaves and Bundts compare by volume: a loaf doubled is two loaves, halved two mini
     loaves that bake much faster.
   - Muffins and ramekins count cups ("fill about 24 muffin cups: 2 tins, or one tin in 2
     rounds").
   - Cookies, biscuits and other pieces on a sheet need more rounds, not a bigger pan.
     Spread bakes (sheet cake, bark, focaccia, granola, sheet-pan dinners) compare by area.
   - Layer cakes stay in layers (four 9-inch rounds, or two 6-inch). Pies only multiply.
   - No-bakes get the pan but no time.
   Eggs in a bake keep the half ("1½ eggs", with how to measure half an egg) instead of
   rounding to 2, unless the only egg is a wash. Everything else still rounds to whole eggs.
   Pan sizes show in inches or cm with the unit setting. Tests: `__tests__/pans.test.ts`.
7. **Weights.** Done. "Bake by weight (grams)" sits under Units in Taste and settings, and a
   "⚖️ Grams for baking" switch sits under the units line on every bake and dessert (saved
   to your profile; savory recipes don't show it). With it on, a bake's ingredients, steps
   and cook mode show grams, in US or metric:
   - Volumes of foods with a steady weight per cup: "1½ cups flour" → 190 g, "⅔ cup cocoa"
     → 57 g, "1 cup (2 sticks) butter" → 225 g (2 sticks). Spoons from a tablespoon up
     ("2 tbsp butter" → 28 g); teaspoons stay teaspoons.
   - Every weight: "8 oz cream cheese" → 225 g. Can sizes ("14-oz can") stay as written.
   - Liquids, eggs and anything without a known weight per cup keep their usual units.
   - Grams to the gram under 100 g, then 5 g, then 10 g, and never kilograms.
   The weight-per-cup table in `src/domain/units.ts` gained 47 baking entries from King
   Arthur's ingredient weight chart (cake, almond, coconut, oat, rice and chickpea flours,
   cornmeal, masa harina, turbinado and coconut sugars, nuts, raisins, dried cranberries,
   shredded coconut, graham crumbs, chips and more). Metric mode uses it too, so ½ cup
   chopped walnuts now shows 55 g instead of 120 ml; across the bank's 23,102 amounts, 124
   metric amounts changed this way, and no US amount changed with the setting off.
   Tests: "bake by weight" in `__tests__/units.test.ts`.
8. **Shelf life for baked goods.** Done. A bake's saved leftovers keep on the bake's own
   clock (`bakeKeeping` in `src/domain/bakeKeeping.ts`), read from the title the way the
   dish types are (the last form word wins, so "Brownie cheesecake" is cheesecake):
   - On the counter, sealed: cookies 5 days, brownies and bars 4, banana bread and other
     quick breads 4, muffins 3, cakes 3, yeast bread 3, scones and biscuits 2, shortbread
     and biscotti 14, fudge and bark 7.
   - In the fridge: cheesecake 5, lemon bars 4, fruit pies, crisps and cobblers 4, pumpkin
     and pecan pies 4, cream pies, puddings, tiramisu and shortcake 3, truffles and energy
     bites 7, sauces and curds 7.
   - Cream cheese, mascarpone or ricotta in the title or the (non-optional) ingredients moves
     a counter bake to the fridge for 5 days; whipped cream for 3, and then it isn't frozen.
   - In the freezer: most bakes 3 months, cheesecake and pumpkin pie 2; ice cream and frozen
     bark stay frozen. Cream pies, custards, puddings and whipped-cream desserts don't freeze.
   - Savory bakes keep like bread only when they are bread (focaccia, cheddar biscuits);
     sausage muffins, egg cups and pot pies keep on the usual leftovers clock.
   Days are for best quality, on the short side of FoodSafety.gov's storage chart, the
   PastryWiz storage chart and Sally's Baking Addiction's make-ahead guide.
   After "I made this", "Any leftovers?" says how long they keep, with "❄️ Freeze them" to
   save them to the freezer instead; drop-cookie recipes add "Froze some dough for later?"
   (6, 12 or 24 balls, 3 months, with how to bake them from frozen in the item's notes).
   On Tonight, a bake about to go shows "Freeze it" in "Eat your leftovers first", from the
   counter too, and Freeze it uses the bake's freezer time. Bread, muffins and pastries on
   the counter get "Freeze it" in "Use these up soon". My Food now files "cookie dough" as
   Other (it was Chocolate & sweets, a year in the pantry) and muffins as Pastries.
   Tests: `__tests__/bakeKeeping.test.ts`.
9. **Dessert in meal prep and household.** Meal prep: done. "Who's cooking" for the weekly
   treat: not now (see below).
   - Meal prep has a **🧁 Make-ahead treat** chip, off by default. With it on, one dessert or
     sweet bake is picked after the dishes, from the food they leave, so it never takes a
     dish's eggs (`planMealPrep` in `src/domain/mealPrep.ts`). It is one batch, whatever
     the dishes' batch size, and doesn't count in the dishes' servings.
   - It has to last as long as the prep: 4 days, the leftovers clock the dishes keep on
     (`prepKeeping`). A treat that keeps 4 days or more where it's kept qualifies as it is
     (cookies 5 on the counter, brownies, bars and banana bread 4, cheesecake 5 in the
     fridge, energy bites 7, chia pudding 5, frozen treats). One that goes sooner but
     freezes qualifies with "Freeze half on prep day and thaw it midweek" (muffins and cakes
     3, scones 2), ranked a little lower. Puddings, cream pies, tiramisu and other treats
     that neither last nor freeze don't qualify; nor do toppings (caramel sauce, lemon
     curd), treats made to eat at once (sundaes, shakes, mug and lava cakes, skillet
     cookies) or ones known to make fewer than 4. A leftover remix (cake truffles)
     qualifies only when you have its base food, not as something to buy.
   - Treats that pack in a lunch (cookies, bars, muffins, quick breads, energy bites) and
     ones tagged make-ahead rank a little higher.
   - The card shows how much it makes, what it needs, how it keeps (the shelf-life line)
     and Swap. Its ingredients join the shopping list and "Uses up", and it takes its place
     in the game plan by cooking time.
   - Desserts are never one of the dishes now; before, nothing stopped one being picked.
   - Chia pudding keeps 5 days in the fridge in shelf life (it read as a cooked pudding, 3).
   - Why not "Who's cooking" for the treat: it is one bake a week, and whoever cooks that
     day's dinner covers it in practice. Syncing it would need a database change (the
     breakfast and lunch cooks table only accepts those two meals), sync, reminders and the
     picker. Worth it if analytics show households use the weekly treat.
   Tests: `__tests__/mealPrepTreat.test.ts`.
10. **Analytics.** Done. Admin → Overview has a "Desserts and baking" card under Stats, to
    see whether desserts pull their weight before growing their bank share.
    - The app counts eight things (`src/sync/featureUse.ts`): being active (once a day), the
      Dessert meal on Tonight, "Sweet ways to use it up" shown (once a day) and tapped, the
      weekly treat and the make-ahead treat turned on, "I made this", and "I made this" on a
      dessert or bake.
    - Counts only: one row per person, day and feature in `feature_use`
      (`supabase/migrations/0018_feature_use.sql`), written through `count_feature()`, which
      accepts only those eight names and stops at 500 a day. Nothing is counted for someone
      who isn't signed in. Counting never waits or shows an error, and it stops for the
      session if 0018 hasn't run.
    - The server (`server/adminStats.ts`) sums people and uses over 30 days, and counts the
      published bank recipes, not their versions, and how many are tagged dessert or baking.
    - The card (`src/components/admin/DessertStats.tsx`, sums in
      `src/domain/dessertStats.ts`) shows each count with its share of active people, the
      share of cooked meals that were desserts and bakes, and the bank's share. After 30
      meals cooked it says "they pull their weight" when the cooked share is at least the
      bank's, or to hold the bank's share where it is.
    - "Active" here means opened the app signed in, unlike the Stats card's active (an AI
      request or video search that day), so the shares compare like with like.
    Tests: `__tests__/dessertAnalytics.test.ts`.

## Known gaps

- The breakfast title test (`isBreakfast` in `src/domain/recipeTypes.ts`) matches "pancake" and
  "waffle" but not their plurals, so an untagged "Fluffy pancakes" isn't breakfast. Bank recipes
  carry a meal tag, so it mostly affects saved recipes. Worth fixing (with a golden snapshot
  review) when breakfast and dessert overlap more (crêpes, waffles, sweet breads).
- The weekly treat is one per plan. Households that bake twice a week will want a count.
- The feature counts have no opt-out yet. They are counts only and signed-in only, but a
  switch in Settings (and a line in the privacy policy) should come with the App Store build.
- Sweet ways to use it up only considers desserts that are in the app already; it doesn't ask
  the AI. A "Bake something with my bananas" shortcut to AI ideas would close that.
- Cookie dough saved before shelf life for bakes keeps its old filing (Chocolate & sweets, a
  year in the pantry); only dough added since files as Other. The refile repair keeps an
  item's location, so it would only shorten that to 180 days in the pantry. Moving it to the
  fridge by hand fixes it.
- Dinner leftovers still don't get "Freeze it" on Tonight; only bakes do. Offering it for any
  leftover a day from its date is a small change in "Eat your leftovers first".
