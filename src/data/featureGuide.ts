// The feature guide on the Admin screen (src/app/admin.tsx): every feature in the
// app, where to find it, how it works, and how to check it yourself.
// Keep it in step with the app: __tests__/featureGuide.test.ts fails when a
// screen isn't in the guide or a link points to a screen that doesn't exist.

import type { Href } from 'expo-router';

export interface Feature {
  id: string;
  name: string;
  /** Where to find it, in the words the app uses. */
  where: string;
  /** Opens the screen it's on. */
  href?: Href;
  /** How it works. */
  how: string[];
  /** Steps to check it works. */
  check: string[];
  /** Setup it depends on, when it doesn't work out of the box. */
  needs?: string;
}

export interface FeatureGroup {
  id: string;
  title: string;
  blurb: string;
  features: Feature[];
}

const SIGN_IN = 'Signing in (Household). Supabase settings in .env.local / Netlify.';
const AI = 'The AI server: EXPO_PUBLIC_AI_URL on phones, or the Netlify functions with ANTHROPIC_API_KEY on the web. Only signed-in people can use it on the web.';

export const FEATURE_GUIDE: FeatureGroup[] = [
  {
    id: 'admin',
    title: 'Admin',
    blurb: 'What this screen does and who can see it.',
    features: [
      {
        id: 'ai-offer',
        name: 'When to offer AI ideas',
        where: 'Admin → When to offer AI ideas',
        href: '/admin',
        how: [
          'Tonight suggests recipes from the recipe bank, built-in recipes, and saved recipes first.',
          'A good match uses at least two of your foods, or something about to expire. When fewer suggestions than this number are good matches, Tonight shows a "✨ Get fresh ideas" card.',
          'Higher numbers mean more AI calls. 0 never offers. The default is 3; the allowed range is 0 to 20.',
          'Saved in Supabase (app_settings). Every phone keeps a copy and checks for changes when the app starts or comes back to the front, at most every 30 minutes.',
        ],
        check: [
          'Set it to 20 and save. On Tonight (with some food in My Food), the "Get fresh ideas" card shows up.',
          'Set it to 0 and save. The card goes away.',
          'Put it back to 3.',
        ],
        needs: 'Migration 0005_app_settings.sql, and an admin account.',
      },
      {
        id: 'who-is-admin',
        name: 'Who sees the Admin screen',
        where: 'Taste & settings → Admin (only shown to admins)',
        href: '/profile',
        how: [
          'An account is an admin when it is listed in the app_admins table in Supabase. The app asks the database (is_admin()) after you sign in.',
          'Everyone else doesn\'t see the Admin card, and the database refuses their changes even if they open /admin directly.',
          'There is no button to add admins. Add one in the Supabase SQL Editor (see the README, "Admin").',
        ],
        check: [
          'Sign in with your admin email. The Admin card shows on Taste & settings, and in the sidebar on a wide screen.',
          'Sign in with another account: no Admin card, and /admin says "Not available".',
        ],
        needs: 'Migration 0005_app_settings.sql, and your account added to app_admins.',
      },
      {
        id: 'owner-stats',
        name: 'Owner dashboard (Stats)',
        where: 'Admin → Stats',
        href: '/admin',
        how: [
          'Tiles for sign-ups (total, last 7 and 30 days), people active today, AI requests and their estimated cost over 30 days, paid vs free accounts, households, and the recipe bank size.',
          'Two 30-day bar charts: daily active people and AI requests per day. "Active" means at least one AI request or video search that day (from usage_daily).',
          'Estimated AI cost is $0.062 a request (EST_AI_COST_PER_REQUEST_USD in server/adminStats.ts: 3,000 tokens in and 2,500 out at the model\'s list price). It shows trends; the Claude Console has the real bill.',
          'The numbers come from GET /api/admin/stats. The server works out who you are from your login token and checks app_admins itself, so non-admins get "Only the app\'s admin…" (403) even if they call it directly. It only reads, and keeps the answer for 3 minutes.',
          'A number whose table isn\'t there yet (e.g. subscriptions before 0009_billing.sql) shows "—" with a note instead of breaking the page.',
        ],
        check: [
          'Open Admin as an admin on the web app: the Stats tiles and both charts fill in.',
          'Use AI once (e.g. Tonight → fresh ideas), wait 3 minutes, press Refresh: today\'s AI bar goes up.',
          'Sign in as a non-admin and open /admin: "Not available", and no numbers are loaded.',
        ],
        needs: 'The hosted web app (Netlify) with SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SECRET_KEY set for Functions (already set for /api), migration 0005 and your account in app_admins. Daily numbers need 0004_usage_limits.sql.',
      },
    ],
  },
  {
    id: 'food',
    title: 'My Food',
    blurb: 'What\'s in the kitchen, and when it goes bad.',
    features: [
      {
        id: 'quick-add',
        name: 'Quick add',
        where: 'My Food → Add food',
        href: '/fridge',
        how: [
          'Type a list like "2 onions, milk, half a bag of spinach, a dozen eggs" and each food is added with its amount.',
          'Details are read too: "unopened", "best by 1/4", "use soon", sizes and brands.',
          'Where: Auto puts each food where it usually lives (milk in the fridge, rice in the pantry), or pick Fridge, Freezer, or Pantry.',
        ],
        check: [
          'Add "2 onions, milk, cream cheese best by Jan 4".',
          'You get three items: 2 onions, milk in the fridge, and cream cheese with the printed date (no ~).',
        ],
      },
      {
        id: 'expiry',
        name: 'Estimated expiry dates',
        where: 'My Food, on every item',
        href: '/fridge',
        how: [
          'Without a printed date, the date is estimated from the type of food and where it\'s kept. Estimates show a ~ ("~3 days").',
          'Opening something shortens its date. Moving it to the freezer lengthens it.',
          'Items inside your warning window (Taste → Expiring-soon reminder) are pinned under "⏰ Expiring soon".',
        ],
        check: [
          'Add "chicken breast" to the fridge: it shows about 2 days, with ~.',
          'Tap it and choose "Move to freezer": the date jumps to months.',
        ],
      },
      {
        id: 'item-actions',
        name: 'Item actions',
        where: 'My Food → tap an item',
        href: '/fridge',
        how: [
          'Used half leaves half (½ onion). Used it and Tossed remove the item and record it in your food history.',
          'Opened it / Still sealed, Use soon, Move to fridge/freezer/pantry, Set date (the printed date), Edit (name, amount, category, brand, size, notes), and Delete.',
          'Delete doesn\'t record anything in your food history; Used it and Tossed do.',
        ],
        check: [
          'Tap an onion, choose "Used half": it now says ½.',
          'Choose "Tossed": it goes away, and shows under Tossed on the Food report.',
        ],
      },
      {
        id: 'views',
        name: 'Views, search, and Select',
        where: 'My Food, above the list',
        href: '/fridge',
        how: [
          'By category groups food by section (produce, dairy, meat...). Fridge / freezer / pantry groups it by place.',
          'Search filters the list as you type.',
          'Select lets you pick several items, then mark them Used, Tossed, Use soon, Opened, or Delete in one go, or tap "🍳 Cook with these".',
        ],
        check: [
          'Switch between the two views.',
          'Tap Select, pick two items, tap "Use soon": both move under Expiring soon.',
        ],
      },
      {
        id: 'cook-with',
        name: 'Cook with these',
        where: 'My Food → Select → pick foods → 🍳 Cook with these',
        href: '/cook-with',
        how: [
          'Shows recipes that use the foods you picked, for a meal (breakfast, lunch, dinner...) and a number of people.',
          'With AI set up, "Get recipe ideas" asks for new ones, with an optional note ("kid-friendly, one pan"). Without AI it uses your saved and built-in recipes only.',
          'Allergies are always filtered out.',
        ],
        check: [
          'Select eggs and spinach, tap "Cook with these", pick Breakfast.',
          'You see recipes that use both. Tap "Get recipe ideas" for AI ones.',
        ],
        needs: 'AI ideas need ' + AI,
      },
      {
        id: 'import-list',
        name: 'Import a list',
        where: 'My Food → Import a list (sidebar: Import a list)',
        href: '/import-list',
        how: [
          'Paste kitchen notes from Google Keep, Docs, or Notes. Headings like "Fridge", "Freezer", "Pantry" set where things go.',
          'Each line is read for amount, brand, opened or not, and the date and its kind (best by, use by, packed on).',
          'Lines it isn\'t sure about are flagged. "Fix N issues" walks through them one at a time, or "Let AI try" reads them with AI.',
          'Untick anything you don\'t want, then "Import N items".',
        ],
        check: [
          'Paste "Fridge" on one line and "Two cream cheese, unopened, best by January 4th 2027" on the next.',
          'Tap "Read my list": it finds cream cheese, 2, unopened, best by Jan 4 2027, in the fridge.',
        ],
        needs: '"Let AI try" needs ' + AI,
      },
      {
        id: 'scan-barcode',
        name: 'Scan a barcode',
        where: 'My Food → Scan barcode, receipt or photo of food → Barcode',
        href: '/scan',
        how: [
          'Point the camera at a package, or type the number. The product is looked up in Open Food Facts (free, no key).',
          'You get the product name, a better expiry estimate from its category, and nutrition per 100 g. Pick a short name to save it as, so it matches recipes.',
          'Below, "Easy dinners with this" lists store meals that use the product, the store\'s own meals first for store brands (Kirkland, Great Value...).',
          'Not in the database: type what it is and add it anyway.',
        ],
        check: [
          'Type 0041190468836 and tap "Look up". A product comes back with a name and "Add to My Food".',
        ],
        needs: 'The camera works in the phone app; on the web, typing the number always works.',
      },
      {
        id: 'scan-receipt',
        name: 'Scan a receipt',
        where: 'My Food → Scan barcode, receipt or photo of food → Receipt',
        href: '/scan',
        how: [
          'Take a photo of a receipt (or pick one). AI reads it, expands abbreviations ("BNLS CHKN BRST" → chicken breast), and skips things that aren\'t food.',
          'Untick anything you aren\'t keeping, then add the rest in one tap.',
          'Counts as one AI request toward the daily limit.',
        ],
        check: [
          'Photograph a grocery receipt. The foods on it come back as a list you can tick.',
        ],
        needs: AI,
      },
      {
        id: 'photo-of-food',
        name: 'Photo of food',
        where: 'My Food → Scan barcode, receipt or photo of food → Photo of food',
        href: '/scan',
        how: [
          'Photograph a fridge shelf, the pantry, or your shopping on the counter (or pick a photo). AI lists the foods it can see, with rough amounts ("half full", "about 1 lb") where it can tell.',
          'The photo is shrunk on your device before it\'s sent, so it uploads quickly.',
          'Nothing is added until you review the list: untick, fix names and amounts, and set fridge, freezer or pantry. Each food then gets a category and an estimated expiry, the same as quick add.',
          'Counts as one AI request toward the daily limit; "N of M AI requests left today" shows under the buttons.',
        ],
        check: [
          'Tap "Photo of food" and pick a photo of a fridge shelf. A list of foods comes back with checkboxes and fridge/freezer/pantry chips.',
          'Untick one, rename one, and tap "Add N to My Food". Only the ticked foods appear on My Food, with ~ estimated dates.',
        ],
        needs: AI,
      },
      {
        id: 'voice-add',
        name: 'Voice add',
        where: 'My Food → Add food → 🎤',
        href: '/fridge',
        how: [
          'Tap 🎤 next to the quick-add box and say what you bought: "I just bought chicken, two peppers and rice". The words show as they\'re heard.',
          'What you said goes through the quick-add reader (lead-ins like "I just bought" are skipped; "ice cream in the freezer" sets the place), then the same review step as Photo of food.',
          'Web: uses the browser\'s speech recognition (Chrome, Edge, Safari); 🎤 is hidden in browsers without it. Phones: 🎤 opens a box for your keyboard\'s dictation mic.',
        ],
        check: [
          'In Chrome, tap 🎤, allow the microphone, and say "chicken, two peppers and rice". Three foods appear to review; tap Add.',
          'On a phone, tap 🎤, use the keyboard mic, then tap Review.',
        ],
        needs: 'Web: a browser with speech recognition and microphone access. No AI request is used.',
      },
      {
        id: 'leftovers',
        name: 'Leftovers',
        where: 'Recipe → I made this → Any leftovers?  ·  Tonight → Eat your leftovers first',
        href: '/',
        how: [
          'After "I made this", say how many servings are left. They\'re saved with a 4-day expiry.',
          'Tonight shows them first, with an "Ate one" button. Leftovers never count as ingredients for other recipes.',
        ],
        check: [
          'Make a recipe, choose "2 servings" for leftovers.',
          'Tonight shows "Eat your leftovers first". "Ate one" leaves 1.',
        ],
      },
      {
        id: 'leftover-remix',
        name: 'Leftover remix',
        where: 'Tonight → Or turn it into…  ·  Recipe → I made this → Ideas for your leftovers',
        href: '/',
        how: [
          'Turns a leftover into a new dish: leftover roast chicken → chicken fried rice or quesadillas, leftover chili → chili mac or loaded baked potatoes.',
          'Works out what the leftover can stand in for from the recipe it came from (its main protein, rice, pasta, potatoes and beans) plus a short list of dish types (chili, roast chicken, rice dishes, pulled pork, roasted vegetables...). Soups, salads and sandwiches are left alone.',
          'Then finds built-in, bank, and saved recipes where the leftover covers one or more ingredients, ranked by how little else you\'d need. 2-3 ideas per leftover, never the same dish again.',
          'Allergies of whoever you\'re cooking for are never relaxed: no ideas with an allergen, and none at all if the leftover itself has one. Dishes with a disliked ingredient are skipped.',
          'Opening an idea and tapping "I made this" uses up the leftover (about one serving per serving of the new dish) instead of fridge food.',
          '13 built-in remix recipes (tagged remix) fill gaps the recipe bank doesn\'t cover.',
        ],
        check: [
          'Make a recipe with chicken (e.g. Chicken stir-fry) and save 2 servings of leftovers. With rice and eggs in My Food, Tonight shows "Or turn it into…" with Chicken fried rice.',
          'Tap it, then "I made this": the confirm list shows the leftover used up.',
          'Set an egg allergy (Taste) and check Chicken fried rice is gone from the ideas.',
        ],
      },
      {
        id: 'share-kitchen',
        name: 'Share what\'s in my kitchen',
        where: 'My Food → Share what\'s in my kitchen',
        href: '/fridge',
        how: ['Opens the phone\'s share menu (text, email...) with a list of your food.'],
        check: ['Tap it: the share menu opens with your food listed.'],
      },
    ],
  },
  {
    id: 'tonight',
    title: 'Tonight',
    blurb: 'The main screen: what you can cook now.',
    features: [
      {
        id: 'suggestions',
        name: 'You can make',
        where: 'Tonight',
        href: '/',
        how: [
          'Ranks recipes you can make from what you have. Food about to expire comes first, then your likes, ratings, and favorite restaurants. Dislikes rank low; allergies are never shown.',
          'Recipes come from the built-in library, the shared recipe bank, recipes you saved or added, and AI ideas.',
          'Each card says why ("uses your spinach before it goes bad") and tags it: 🔖 Want to cook, No recipe needed, New idea, Your recipe, Chipotle-style, Trader Joe\'s meal, YouTube.',
          'Staples (Taste → Always on hand) are assumed and don\'t count as ingredients.',
        ],
        check: [
          'Add spinach that expires tomorrow. A spinach recipe moves to the top, with "uses your spinach" in its reasons.',
        ],
      },
      {
        id: 'filters',
        name: 'Filters',
        where: 'Tonight, above the suggestions',
        href: '/',
        how: [
          'Time: 15, 30, 45 minutes, or Any. Ingredients: 2, 3, or Any.',
          'Shopping: Only what I have, or Buy up to 1, 2, or 3. With buying on, suggestions are grouped by how many things you\'d buy, most first, so you see what the extra item unlocks.',
          'Kinds of recipe: breakfast, lunch, dinner, high protein, vegetarian, light & healthy, comfort food, soup, salad, pasta, bowl, sandwich/taco, seafood.',
          'With a time limit, a recipe-bank dish is swapped for its 20-minute version if it has one. With High protein, for its high-protein version.',
        ],
        check: [
          'Pick 15 min: every card says 15 min or less.',
          'Pick "Buy up to 2": groups "Buy 2 things", "Buy 1 thing", "Ready now" appear.',
        ],
      },
      {
        id: 'ai-ideas',
        name: 'AI ideas',
        where: 'Tonight → ✨ Get fresh ideas, and Ask for something specific',
        href: '/',
        how: [
          'When few suggestions are good matches (the number set on this Admin screen), Tonight offers "✨ Get fresh ideas".',
          '"Ask for something specific" is always there: Lighter / Classic / Hearty, plus a request ("a cheap Chipotle bowl").',
          'When a "Buy N things" group has fewer than 3 recipes, "✨ Find ideas that need N more" asks for recipes that need exactly that many things.',
          'Sends your food, taste, and allergies (for whoever you\'re cooking for). Results are checked against allergies again. Ideas are saved to the recipe bank as drafts when SUPABASE_SECRET_KEY is set on the server.',
        ],
        check: [
          'Type "something creative" under Ask for something specific and tap "Get fresh ideas". New cards tagged "New idea" appear.',
        ],
        needs: AI,
      },
      {
        id: 'use-soon',
        name: 'Use these up soon, and Freeze it',
        where: 'Tonight → Use these up soon',
        href: '/',
        how: [
          'Lists food inside your warning window (Taste → Expiring-soon reminder).',
          '"Freeze it" shows for fridge food that freezes well and is about to turn (meat, fish...), not leafy greens, eggs, or sauces. It moves the item to the freezer with a new date.',
        ],
        check: [
          'Add "ground beef" to the fridge. It shows here with "Freeze it". Tap it: it moves to the freezer.',
        ],
      },
      {
        id: 'seasonal-picks',
        name: 'In season now',
        where: 'Tonight → 🍃 In season now (wide screens: right column); Collections → 🍃 Seasonal',
        href: '/',
        how: [
          '4–8 recipes from the recipe bank, built-in, and saved recipes that use produce in season this month, from a fixed produce-by-month table for the US (src/domain/seasonal.ts). No AI, no network.',
          'Recipes you can mostly make from My Food come first, then the most seasonal: each needed in-season ingredient counts, plus seasonal comfort food (soups and stews Nov–Feb, grilling and salads Jun–Aug, holiday baking from Nov 20 through December).',
          'Collections has a 🍃 Seasonal chip that cuts every set down to seasonal recipes. The recipe page shows a small 🍃 next to in-season ingredients.',
          'Recipes with an allergen for whoever you\'re cooking for are left out.',
        ],
        check: [
          'In December, Tonight shows "In season now" with winter dishes (soups, squash, kale, citrus) and lists the month\'s produce.',
          'Add the ingredients of one of them to My Food: it moves to the top with "You can make this now".',
          'Tap See all: Collections opens with 🍃 Seasonal on. Tap it again to see everything.',
          'Open a recipe with broccoli or sweet potato: a 🍃 shows next to it.',
        ],
      },
      {
        id: 'worth-picking-up',
        name: 'Worth picking up',
        where: 'Tonight → Worth picking up (only with Shopping: Only what I have)',
        href: '/',
        how: [
          'The one ingredient that would unlock the most recipes, up to three, with the recipes it unlocks. "+ List" adds it to the shopping list.',
        ],
        check: ['Tap "+ List" on one: it shows on the shopping list with "unlocks N recipes".'],
      },
      {
        id: 'you-might-like',
        name: 'You might like',
        where: 'Tonight → You might like',
        href: '/',
        how: [
          'Foods close to ones you like ("shallots, since you like onions"), with the reason.',
          'After AI ideas, the AI\'s own "try next" picks show here too.',
        ],
        check: ['Add "onion" to your likes on Taste. A related food shows here.'],
      },
      {
        id: 'cooking-for',
        name: 'Cooking for',
        where: 'Tonight → Cooking for (in a household, or once you add someone under People you cook for)',
        href: '/',
        how: [
          'Everyone avoids every member\'s allergies. Just me avoids only yours. Or pick specific people.',
          'The "Avoiding: …" line shows which allergies are in effect. It applies to suggestions, AI ideas, Want to cook, and the shopping list.',
        ],
        check: ['With a member who lists peanuts, pick Everyone: "Avoiding" includes peanuts.'],
        needs: 'A household with more than one member, or a person without an account (Household → People you cook for).',
      },
      {
        id: 'people-profiles',
        name: 'People you cook for (kids and picky eaters)',
        where: 'Household → People you cook for',
        href: '/household',
        how: [
          'Add people without an account, usually kids: name, allergies, foods they don\'t like, portion size (adult, teen, child, small child) and "Prefers mild". Works without signing in; in a household any member can edit them and everyone sees the change.',
          'They show in Cooking for on Tonight next to members. Their allergies are always avoided, on Tonight, the week plan, collections and everywhere else.',
          'Dislikes and "Prefers mild" only rank recipes lower, with a note like "Sam doesn\'t like mushrooms" or "Spicy: Mia prefers mild", so you can still pick them. Spicy means a spicy tag or a hot ingredient (chili, jalapeño, sriracha…).',
          'Portion sizes (1, 1.25, 0.6, 0.4 of an adult serving) add up to the servings you need. A recipe opens with a batch size that feeds everyone and says how many leftovers to expect. Members set their own portion and spice preference here; their dislikes come from their Taste tab.',
        ],
        check: [
          'Add "Sam", child, allergic to peanuts, doesn\'t like mushrooms, prefers mild. On Tonight, Cooking for shows Sam, "Avoiding: peanuts", and "Ranked lower: Sam doesn\'t like mushrooms".',
          'A recipe with mushrooms shows "Sam doesn\'t like mushrooms" in red. A 2-serving recipe for you plus Sam (1.6 servings) opens at Single batch; make Sam a Teen (2.25 servings) and it opens at Double, with about 1 serving of leftovers.',
        ],
        needs: 'To share people and members\' dislikes with the household: migration 0010_household_people.sql. Before it runs, people stay on each device and upload afterwards.',
      },
      {
        id: 'tonight-extras',
        name: 'Today\'s nutrition, and food stats',
        where: 'Tonight, at the bottom',
        href: '/',
        how: [
          '"Today: ≈1,450 kcal · 98 g protein of 130 g" adds up the meals you logged with "I made this" today.',
          '"You\'ve used N of M items before they went bad" links to the Food report.',
        ],
        check: ['Make a recipe with "I made this". The Today line appears.'],
      },
      {
        id: 'money-saved',
        name: 'Money saved vs. takeout',
        where: 'Tonight, near the bottom  ·  Food report  ·  Recipe page and My recipes (cost per serving)',
        href: '/',
        how: [
          '"Saved ≈$38 this month vs. takeout" compares each meal you logged with "I made this" (one serving each) against a takeout meal, this month and all time. "How this is worked out" explains it.',
          'Home cost comes from a built-in table of rough US grocery prices (src/domain/cost.ts), with a fallback by food group. No live prices, no paid calls. Every figure is labeled ≈ as an estimate.',
          'Takeout defaults to ≈$15 a serving (60% of that for no-recipe meals like sandwiches). Copycat recipes use their own "about $N cheaper" figure. Change the takeout price on Taste & settings → Your goal.',
          'Recipe pages show "≈$2.40 a serving · ≈$9.60 for 4"; My recipes shows the per-serving cost. The Food report adds dollars wasted on tossed food.',
        ],
        check: [
          'Make a recipe with "I made this". The Money saved card appears on Tonight.',
          'Change the takeout price on Taste & settings: the figure changes.',
          'Mark an item Tossed: the Food report shows a "wasted" dollar figure.',
        ],
      },
      {
        id: 'budget-mode',
        name: 'Budget mode',
        where: 'Taste & settings → Budget mode  ·  Tonight and My recipes ("💵 Cheap eats")  ·  Week plan and Shopping list (budget bar)',
        href: '/profile',
        how: [
          'Off by default. Turn it on, and optionally pick a weekly grocery budget ($50–$200). Saved in the profile on this device only; nothing goes to Supabase.',
          'Suggestions and the week plan rank cheaper dinners higher. Only what you would still have to buy counts, so recipes that use up your fridge count as cheaper (src/domain/budget.ts, on top of the price table in cost.ts). The boost is capped, so food about to expire still comes first.',
          '"💵 Cheap eats" on Tonight and My recipes sorts by cost per serving, low to high (what you would spend first, then the full cost).',
          'Recipe cards show "about $2.40/serving (est.)". The week plan\'s "To buy this week" and the shopping list show "About $32 of $75 this week (est.)" with a calm bar: a typical pack of each item, counted once. Going over turns the bar amber, with no warnings.',
        ],
        check: [
          'Taste & settings → Budget mode → On, then pick $75.',
          'Tonight: cards show "about $X/serving (est.)", and the 💵 Cheap eats chip puts the cheapest first.',
          'Week plan and Shopping list: the "About $X of $75 this week (est.)" bar appears. Turn Budget mode off: it goes away.',
        ],
      },
    ],
  },
  {
    id: 'recipes',
    title: 'Recipes',
    blurb: 'The recipe page, your saved recipes, and where recipes come from.',
    features: [
      {
        id: 'recipe-page',
        name: 'Recipe page',
        where: 'Tap any recipe',
        how: [
          'Lighter / Classic / Hearty versions with calories per serving. Lighter swaps ingredients (beef → turkey, cream → Greek yogurt) and adds vegetables; Hearty doubles the protein. It never adds an allergen or sends you shopping for a swap. Your goal (Taste) picks the default.',
          'Per serving: calories, protein, carbs, fat. Recipe-bank dishes have real nutrition; the rest are rough estimates.',
          'Batch size or servings scale the amounts, shown in US or metric units (see "US or metric units"). Ingredients show what you have and what you need; "Add N missing to shopping list".',
          'Links back to the website or video it came from.',
        ],
        check: [
          'Open a recipe and switch to Lighter: the ingredients and calories change.',
          'Tap "Add N missing to shopping list": they show on the list.',
        ],
      },
      {
        id: 'i-made-this',
        name: 'I made this, and ratings',
        where: 'Recipe page → I made this',
        how: [
          'Shows what it will take out of My Food (and how much) before you confirm. Then asks about leftovers.',
          'Rate it 1–5 stars. Ratings shape what gets suggested; 4–5 stars put it under Favorites.',
          'The meal counts toward today\'s nutrition on Tonight.',
        ],
        check: [
          'Tap "I made this" → Confirm. The ingredients leave My Food.',
          'Give it 5 stars: it shows under Favorites in My recipes.',
        ],
      },
      {
        id: 'cook-mode',
        name: 'Cook mode',
        where: 'Recipe page → Start cooking',
        how: [
          'Full screen, one step at a time in big text, with Back and Next (or swipe on a phone) and "Step 3 of 7".',
          'First an ingredient checklist to tick off, with amounts for the batch size you picked and any swaps you chose.',
          'Steps that mention a time ("simmer 10 minutes", "bake 25–30 min") get a tap-to-start timer. A range counts the shorter time. Several timers can run at once in the bar at the top; when one ends the phone vibrates (the browser beeps) and a banner shows.',
          'The screen stays awake while cook mode is open, where the device or browser allows it.',
          'The last step ends with "I made this", which goes back to the recipe page\'s I-made-this flow (My Food, leftovers, rating).',
          'Quick ideas and recipes without steps show the ingredients and one "Put it together" step.',
        ],
        check: [
          'Open a recipe, set a 2x batch, tap "Start cooking": the checklist shows doubled amounts.',
          'Go to a step with a time, start its timer: it counts down in the bar. Start a second one: both run.',
          'On the last step tap "I made this": you\'re back on the recipe page with "Update your food?" open.',
        ],
      },
      {
        id: 'units-scaling',
        name: 'US or metric units, and any number of servings',
        where: 'Recipe page → Batch size and Servings; Taste & settings → Units',
        href: '/profile',
        how: [
          'Units: US (cups, oz, lb, °F) or Metric (g, ml, °C). Until you pick one it follows the phone or browser region: US (and Liberia, Myanmar) get US units, everywhere else metric. Saved with your profile on this device.',
          'The recipe page and cook mode show ingredient amounts and step text in your units. Volumes convert to volumes and weights to weights. Cups become grams only for foods with a steady weight per cup (flour, sugars, butter, uncooked rice, oats, cocoa, honey, cheese and a few more, in src/domain/units.ts); anything else stays a volume. Teaspoons and tablespoons stay spoons up to a quarter cup.',
          'Oven temperatures in steps convert: "350°F" → "175°C" (nearest 5 °C), "200°C" → "400°F" (nearest 25 °F). Food temperatures ("165°F inside") convert to the degree.',
          'Servings: the batch stepper still does 2x, 3x...; next to it a servings stepper picks any number (1 to 48), including fewer than the recipe makes. Amounts round to things you can measure: ¼, ⅓, ½ cups, half tablespoons, whole eggs, cloves and slices, 5 or 10 g steps. "To taste", "a handful" and the like stay as written.',
          'Display only: the saved recipe never changes, and matching recipes against My Food uses the original ingredients. "I made this" takes servings ÷ recipe servings times the usual amount out of My Food.',
        ],
        check: [
          'Taste & settings → Units → Metric. Open a recipe with cups of flour or sugar: they show in grams, milk in ml. A step with "350°F" says "175°C".',
          'Switch back to US: the recipe reads exactly as written.',
          'On a 4-serving recipe tap the Servings + twice (6 servings): 2 eggs become 3, ⅓ cup becomes ½ cup. Tap "Start cooking": the checklist matches.',
          'Tap Servings − down to 1: amounts shrink and round (¼ tsp, 1 egg), and "to taste" stays.',
        ],
      },
      {
        id: 'dark-mode',
        name: 'Dark mode',
        where: 'Taste & settings → Appearance',
        href: '/profile',
        how: [
          'System (the default) follows the phone or browser setting, and changes with it, even while the app is open. Light and Dark always use that look.',
          'Saved with your profile on this device only; it isn\'t shared with your household. On the web the choice is also remembered by the browser, so the page opens in the right colors before your data loads.',
          'Every screen, the tab bar and headers, the desktop sidebar, pop-ups, cook mode and the invite page use the same colors (src/components/theme.ts). Text meets WCAG AA contrast in both looks (checked by __tests__/theme.test.ts).',
          'The public recipe page you share (/r/…) follows the visitor\'s browser setting.',
        ],
        check: [
          'Taste & settings → Appearance → Dark: the whole app turns dark at once, with no reload. Tonight, My Food, the List, Plan, a recipe and cook mode all read clearly.',
          'Tap Light: back to the light look. Tap System, then switch your phone or computer to dark mode: the app follows.',
          'With Dark picked, reload the web page: it opens dark, with no white flash.',
        ],
      },
      {
        id: 'ingredient-swaps',
        name: 'Ingredient swaps',
        where: 'Recipe page → Ingredients (under anything you need)',
        how: [
          'For a missing ingredient, suggests a swap made from food you already have, e.g. "Out of buttermilk? Use milk + lemon (you have both)", with a ratio and a tip. Over 70 common swaps (src/domain/swaps.ts).',
          'Only swaps whose foods are all in My Food or your staples. Never one with an allergen for whoever you\'re cooking for, or something you dislike. When none fit, it says what you could buy to swap in.',
          'Tap a swap to use it: the ingredient counts as covered for "Add missing to shopping list" and cook mode, and "I made this" takes the swap\'s foods out of My Food instead. Swaps last for this visit only.',
        ],
        check: [
          'Have milk and a lemon, no buttermilk. Open a recipe with buttermilk: tap the swap. It shows "swapped" and isn\'t added by "Add missing".',
          'Set a dairy allergy: the milk swap no longer shows.',
          'Tap "I made this": milk and lemon are in the list of changes.',
        ],
      },
      {
        id: 'my-recipes',
        name: 'My recipes',
        where: 'Taste & settings → My recipes (sidebar: My recipes)',
        href: '/recipes',
        how: [
          '🔖 Want to cook: your bookmarks. Each says what it still needs ("Ready now", "Need 2: bread, cheese"); ones you can make come first. Anything with an allergen for whoever you\'re cooking for is flagged and sorted last. ✕ removes it.',
          '♥ Liked feeds your taste profile. Favorites are 4–5 stars. Saved holds recipes you added, imported, or saved from AI. Also rated holds the rest.',
          'Bookmarks don\'t change suggestions; likes and ratings do. Tonight shows up to three bookmarks you can make now or with one more thing.',
        ],
        check: [
          'Tap Bookmark on a recipe. It shows under Want to cook, with what it needs.',
        ],
      },
      {
        id: 'collections',
        name: 'Collections',
        where: 'Sidebar → Collections (phone: Taste & settings → Collections, or My recipes → Browse collections)',
        href: '/collections',
        how: [
          'Recipe-bank dishes, built-in recipes, and your saved recipes grouped into sets: Weeknight in 20, One-pot & sheet-pan, High-protein, Vegetarian, Breakfast & brunch, Comfort food, Under 500 calories, No-cook, No-bake desserts, Microwave meals, and each cuisine with at least 12 dishes.',
          'No-cook, No-bake desserts and Microwave meals go by the bank recipe\'s tags (no-cook, no-bake, microwave), then the title ("No-Cook …", "No-Bake …", "Microwave …", "Mug …"). A recipe that only says "microwave to reheat" isn\'t a microwave meal. The same three are chips under "Kind of recipe" on Tonight and Week plan.',
          'Every set is a rule over the recipe\'s own fields (minutes, tags, cuisine, nutrition, ingredients), not a hand-picked list, so new bank recipes land in the right sets by themselves (src/domain/collections.ts). Sets with fewer than 8 recipes are skipped.',
          '"Uses what\'s expiring" shows up when at least 3 recipes use food from My Food that expires soon. "New this week" lists bank recipes added or changed in the last 7 days, but is skipped when that\'s most of the bank (right after a first download).',
          'Each set says how many you can make now from My Food. Order by "Can make now" to put those first; "See all" opens the full list with more sorts.',
          'Recipes with an allergen for whoever you\'re cooking for are left out of every set, as on Tonight.',
        ],
        check: [
          'Open Collections: Weeknight in 20, High-protein, Italian, and others show, each with "N you can make now".',
          'Add spaghetti and parmesan to My Food: the count goes up on sets with pasta, and "Can make now" puts those first.',
          'Add a peanut allergy in Taste: peanut recipes disappear from every set.',
        ],
      },
      {
        id: 'add-recipe',
        name: 'Add a recipe or idea',
        where: 'My recipes → + Add a recipe or idea',
        href: '/new-recipe',
        how: [
          'Only a name is needed ("avocado toast with pickled onions"). Ingredients, steps, minutes, and servings are optional.',
          '"Write the full recipe with AI" fills in the rest from the name and what you know.',
          'Save to Want to cook and/or Liked. Your own recipes can be edited or deleted from their page.',
        ],
        check: [
          'Add "avocado toast" with no steps. It saves; its page offers "Write the full recipe with AI".',
        ],
        needs: 'Writing it with AI needs ' + AI,
      },
      {
        id: 'recipe-bank',
        name: 'Recipe bank',
        where: 'Behind the scenes (Supabase recipe_bank)',
        how: [
          'Ready-made recipes stored in Supabase. Every phone downloads them, so they\'re instant, free, and work offline. Checked at start and when the app comes back, at most every 6 hours, signed in or not.',
          'Only published recipes reach phones. Retired ones are removed. Quick and high-protein versions are linked to their main dish and swapped in by the filters.',
          'Filled with scripts/recipe-bank (see its README) and by AI ideas saved as drafts.',
        ],
        check: [
          'In Supabase, count rows: select status, count(*) from recipe_bank group by status.',
          'On Tonight, pick 15 min and High protein: bank dishes appear in their quick or high-protein versions.',
        ],
        needs: 'Migration 0007_recipe_bank.sql, and published recipes.',
      },
      {
        id: 'share-recipe',
        name: 'Share a recipe (public recipe pages)',
        where: 'Any recipe → ↗ Share',
        how: [
          'Recipe bank dishes share a link to their public page, /r/<id>: title, time, servings, ingredients, steps, and a "Get FridgeChef · Open this recipe" button. It opens fast without loading the app, and search engines can read it (sitemap.xml lists every published recipe).',
          'Phones open the share menu. On the web, the browser\'s share menu where there is one, otherwise the link is copied.',
          'Your own recipes and AI ideas live only on this device, so they\'re shared as text (ingredients with amounts, steps, the original link) with a link to FridgeChef. Personal notes stay private. Nothing is uploaded.',
          'Pages are made by netlify/functions/share.mts from published recipe_bank rows, read with the public anon key. Cached for a day by Netlify; a new deploy refreshes them.',
        ],
        check: [
          'Open a bank recipe and tap ↗ Share. On a laptop browser the link is copied (or the share menu opens). Paste it in a new tab: the recipe page loads, and its button opens the recipe in the app.',
          'Open /r/not-a-recipe: a "Recipe not found" page (404).',
          'Open /sitemap.xml and /robots.txt.',
          'Share one of your own recipes: the share menu (or clipboard) gets the recipe as text.',
        ],
        needs: 'Public pages need SUPABASE_URL and SUPABASE_ANON_KEY on Netlify (Functions scope), and published recipes. Phones link to EXPO_PUBLIC_SITE_URL (default https://fridgechef-0791.netlify.app).',
      },
      {
        id: 'copycats',
        name: 'Restaurant copycats',
        where: 'Taste & settings → Favorite restaurants',
        href: '/profile',
        how: [
          'Built-in cheaper homemade versions of dishes from Chipotle, Panera, Chick-fil-A, Taco Bell, Panda Express, and Starbucks.',
          'Restaurants in your favorites rank higher and show the savings per serving. For other restaurants, the AI can make home versions of their menu.',
        ],
        check: ['Add Chipotle to favorites. A Chipotle-style recipe shows on Tonight (if you have its foods) with savings.'],
      },
    ],
  },
  {
    id: 'planning',
    title: 'Planning',
    blurb: 'A week of dinners, or a batch-cooking session.',
    features: [
      {
        id: 'week-plan',
        name: 'Week plan',
        where: 'Plan tab (sidebar: Week plan)',
        href: '/plan',
        how: [
          'A dinner for each of the next 7 nights from what you have, using what expires first.',
          'Choose how much you\'re willing to buy per dinner, a weeknight time limit, and the kinds of dinners.',
          'Swap a night, take a night off, or re-plan. "To buy this week" adds everything to the shopping list. "Won\'t get used in time" lists food the plan doesn\'t use before it expires.',
          'Dinners stay put; what you need and what\'s expiring update as your food changes.',
        ],
        check: [
          'Tap "Plan my week": 7 nights appear. Tap Swap on one: it changes.',
        ],
      },
      {
        id: 'meal-prep',
        name: 'Meal prep',
        where: 'Tonight → Meal prep (sidebar: Meal prep)',
        href: '/meal-prep',
        how: [
          'Choose 2–5 dishes, how much you\'d buy per dish, and the batch size.',
          'Picks dishes with different proteins that use up expiring food, without counting the same food twice.',
          'Shows total servings, a game plan (longest dish first), and a combined shopping list.',
        ],
        check: ['Pick 3 dishes, "Up to 2". Three different dishes and a game plan appear.'],
      },
    ],
  },
  {
    id: 'shopping',
    title: 'Shopping',
    blurb: 'The shopping list and store meals.',
    features: [
      {
        id: 'shopping-list',
        name: 'Shopping list',
        where: 'List tab (sidebar: Shopping list)',
        href: '/list',
        how: [
          'Add items by typing, or from recipes, Worth picking up, the week plan, meal prep, store meals, and the Food report.',
          'Suggestions explain themselves: foods you regularly use and are out of, ingredients that unlock recipes, new foods you\'d likely enjoy. Allergens are never suggested.',
          'Tick items off at the store, then "Home from the store: add to My Food" moves them into your food.',
          'Items from store meals are grouped under their store, then "Anywhere". "Send to… → Share…" sends it by text or email.',
        ],
        check: [
          'Add "eggs, limes", tick both, tap "Home from the store". They show in My Food.',
        ],
      },
      {
        id: 'restock',
        name: 'Running low soon (restock predictions)',
        where: 'List tab → Running low soon',
        href: '/list',
        how: [
          'Learns how often you buy each food from the history on this device: the days things were added to My Food (kept locally even after they\'re removed), or, failing that, the days they were used up.',
          'The interval is the median gap between purchases. It needs at least 3 different days; gaps far from the usual one (a trip away, stocking up) are ignored. Each suggestion shows high, medium or low confidence.',
          '"Milk: you usually buy it every 6 days; last bought 5 days ago" shows a day or two before it\'s due. "+ Add" puts it on the list, "Dismiss" hides it until you next buy it, "Never for this item" hides it for good (undo under "Show never-suggest list").',
          'Never suggests something already on the list, in good supply in My Food (anything but "a little" left), an allergen, or a leftover. Not bought for three of its intervals: treated as no longer bought.',
          '"Add these to the list automatically" (off by default) adds each due food once per purchase cycle.',
          'Works offline. With household sync on it uses the shared food history this device already has; nothing new is synced.',
        ],
        check: [
          'Add "milk" in My Food three times with bought dates 6 days apart, the last 5 days ago, then use it up. The List tab shows "Running low soon: Milk".',
          'Tap Dismiss: it goes away. Turn on "Add automatically": due foods appear on the list.',
        ],
      },
      {
        id: 'send-to-delivery',
        name: 'Send the list to Instacart or Walmart',
        where: 'List tab → To buy → Send to…',
        how: [
          'Sends only unchecked items, leaves out staples you always have (Taste → Staples), and keeps an amount at the start of a name ("2 lb ground beef").',
          'Instacart: with INSTACART_API_KEY on the server, "Shop on Instacart" makes one shoppable list page where you pick a store and add everything to the cart. Without it, the list is copied and Instacart opens so you can paste it.',
          'Walmart: a search link per item (walmart.com/search). With the three EXPO_PUBLIC_WALMART_AFFILIATE_* ids set, the links go through your Walmart affiliate link.',
          '"Copy list" and "Share…" always work.',
        ],
        check: [
          'Add "milk, eggs, salt" (salt is a staple), tap Send to…: it says 2 items to send and 1 staple left out.',
          'Tap "Walmart: search each item", then "Search Walmart for milk": Walmart\'s milk search opens.',
          'Without the key, tap "Instacart: copy list & open": Instacart opens and the list is on the clipboard.',
        ],
        needs: 'Nothing for links, copy and share. The Instacart list page needs INSTACART_API_KEY in Netlify (see the README, "Send the list to a delivery service").',
      },
      {
        id: 'kitchen-gear',
        name: 'Kitchen gear filter and "get the gear" links',
        where: 'Taste & settings → My kitchen gear (and the first step of the setup); Tonight → "Only recipes I have the gear for"; bottom of a recipe',
        href: '/profile',
        how: [
          'Tick the special tools you have (air fryer, slow cooker, Dutch oven, Vitamix, Ninja Creami, smoker, flat-top griddle, pizza oven...). Saved on this device only. Pots, pans, knives, the oven and the stovetop always count.',
          'Each recipe\'s gear is read from its title, steps and notes (src/domain/equipment.ts). "A skillet or wok" doesn\'t need a wok; "no skewers needed" and "(cast iron is best)" don\'t count. "High-speed blender" or "Vitamix" wins over a plain blender; "smoked paprika" is never a smoker.',
          'Once your gear is set, Tonight shows only recipes you have the gear for (a chip turns it off), and recipes that need something else get a "needs: …" tag.',
          'At the bottom of a recipe that needs gear you haven\'t marked: "Need a …?" with View on Amazon and "or Walmart", and the Amazon Associates disclosure. US only, every plan, no pop-ups. Hand-picked products when an ASIN or Walmart item id is filled in, a store search otherwise.',
        ],
        check: [
          'Open Taste & settings → My kitchen gear and tap "keep these". On Tonight, the "Only recipes I have the gear for" chip appears and is on.',
          'Open a recipe with "9x13-inch baking dish" in its steps (e.g. stuffed shells), untick 9x13 baking dish: the recipe shows "Need a 9x13 baking dish?" at the bottom; tick it again and the section goes away.',
          'Tap View on Amazon: an Amazon search for the tool opens (with tag= when EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG is set).',
        ],
        needs: 'Nothing. Optional tracking ids: EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG and the EXPO_PUBLIC_WALMART_AFFILIATE_* ids (README, "Kitchen gear and affiliate links").',
      },
      {
        id: 'store-meals',
        name: 'Store meals',
        where: 'Tonight → Store meals (sidebar: Store meals)',
        href: '/store-meals',
        how: [
          'Dinners from two or three products at Trader Joe\'s, Costco, Aldi, Target, Walmart, or Sprouts, plus a protein. 8–12 meals per store.',
          'Each lists the products by their shelf names, the extras, and how many you have; closest to making first. Meals that break your allergies are hidden (it errs on hiding too much) and each reminds you to check the label.',
          '"+ List" adds what\'s missing under that store. "I shop here" (or Taste → Stores you shop at) puts that store\'s meals on Tonight when you have part of one.',
          'Product names come from general knowledge and haven\'t been checked in stores.',
        ],
        check: [
          'Pick Trader Joe\'s, tap "+ List" on a meal: the items show on the list under Trader Joe\'s.',
        ],
      },
    ],
  },
  {
    id: 'finding',
    title: 'Finding recipes',
    blurb: 'Recipes from websites, YouTube, and Instagram.',
    features: [
      {
        id: 'import-link',
        name: 'Import a recipe by link',
        where: 'Tonight → Find recipes on your sites (sidebar: Web recipes)',
        href: '/import',
        how: [
          'Paste a recipe link. Most recipe sites publish structured recipe data; the app saves the ingredients (matched against your food), steps, time, and servings, and always links back.',
          'YouTube and Instagram links work here too.',
          'Goes through the server, because browsers can\'t read other sites\' pages.',
        ],
        check: ['Paste a recipe link from a big recipe site. It saves, and its page has "Full recipe on … ↗".'],
        needs: 'The server (EXPO_PUBLIC_AI_URL on phones, Netlify on the web).',
      },
      {
        id: 'search-sites',
        name: 'Search my sites',
        where: 'Web recipes → Find on your sites',
        href: '/import',
        how: [
          'Add favorite recipe sites (here or on Taste). "Search my sites for me" uses AI web search limited to those sites, looking for recipes that use what\'s expiring. Every link is checked to be on one of your sites.',
          'There are also plain search links for each site that work without AI.',
        ],
        check: ['Add seriouseats.com, tap "Search my sites for me". Results link only to seriouseats.com.'],
        needs: AI + ' Claude\'s web search tool may need turning on in the Claude Console.',
      },
      {
        id: 'videos',
        name: 'Recipe videos (YouTube)',
        where: 'Tonight → Recipe videos (sidebar: Recipe videos)',
        href: '/videos',
        how: [
          'Add favorite creators (YouTube channels by name, @handle, or link). Recipe videos opens on their latest uploads.',
          'Search all of YouTube or just your creators; your expiring food is offered as search words.',
          '"Get recipe" finds the written recipe: from the description first, then a recipe page the creator links to, then AI reading the description (marked "AI copied this"; it never invents amounts).',
        ],
        check: [
          'Search "chicken thighs". Videos appear; "Get recipe" on one saves it with "▶ Watch on YouTube".',
        ],
        needs: 'YOUTUBE_API_KEY on the server. Without it, a "Search YouTube ↗" link still works.',
      },
      {
        id: 'instagram',
        name: 'Instagram recipes',
        where: 'Recipe videos → Instagram, or paste a post link into any import box',
        href: '/videos',
        how: [
          'Instagram has no public search, so the app links to your Instagram creators and a few hashtag pages.',
          'Paste a post link (Share → Copy link). The server tries the post\'s public preview; Instagram often hides it, so the app then asks you to paste the caption, which always works.',
        ],
        check: ['Paste an Instagram post link. Either the recipe imports, or you\'re asked for the caption.'],
      },
      {
        id: 'limits',
        name: 'Daily limits and the shared cache',
        where: 'Behind the scenes; Recipe videos shows "N of M YouTube searches left today"',
        href: '/videos',
        how: [
          'Each signed-in person gets a daily allowance, reset at midnight UTC. Free: 5 YouTube searches and 20 AI requests. Paid: 50 and 200.',
          'An AI request is any call to Claude (ideas, receipts, food photos, site search, reading lists, reading recipes). A failed call is given back.',
          'YouTube answers are saved in Supabase and shared, so a search anyone already made today is free.',
          'Change limits or make someone paid in the SQL Editor (README, "Daily limits"). If Supabase can\'t be reached, requests are allowed.',
        ],
        check: ['Search YouTube once: the count of searches left goes down by one.'],
        needs: 'Migration 0004_usage_limits.sql and SUPABASE_SECRET_KEY on Netlify. Without them nothing is limited.',
      },
    ],
  },
  {
    id: 'taste',
    title: 'Taste & settings',
    blurb: 'What each person likes, avoids, and wants reminders for.',
    features: [
      {
        id: 'taste-lists',
        name: 'Likes, dislikes, allergies, staples',
        where: 'Taste & settings',
        href: '/profile',
        how: [
          'Likes rank suggestions up and find similar foods. "Don\'t suggest" is strongly avoided.',
          'Allergies are a hard rule: never suggested anywhere. Groups like dairy, gluten, and nuts are expanded to the foods in them.',
          'Always on hand (salt, oil) are assumed and don\'t count toward 2- or 3-ingredient recipes.',
        ],
        check: ['Add "dairy" to allergies. No recipe with milk, cheese, or butter shows on Tonight.'],
      },
      {
        id: 'favorites',
        name: 'Stores, restaurants, sites, creators',
        where: 'Taste & settings',
        href: '/profile',
        how: [
          'Stores you shop at put their store meals on Tonight. Favorite restaurants rank copycats higher. Favorite sites are searched by Web recipes. Favorite creators feed Recipe videos.',
        ],
        check: ['Tick Costco under Stores. Store meals for Costco show "✓".'],
      },
      {
        id: 'goal',
        name: 'Goal and protein target',
        where: 'Taste & settings → Your goal',
        href: '/profile',
        how: [
          'Cut / Maintain / Bulk sets the default version of every recipe (Lighter, Classic, Hearty).',
          'A daily protein target shows on Tonight\'s Today line.',
        ],
        check: ['Pick Cut. Open a recipe: it opens on Lighter.'],
      },
      {
        id: 'reminders',
        name: 'Expiring-soon reminder',
        where: 'Taste & settings → Expiring-soon reminder',
        href: '/profile',
        how: [
          'How many days ahead counts as "expiring soon" (1–5), used everywhere in the app.',
          'A daily notification at 3–6 pm listing food inside that window. The next 7 days are scheduled ahead and redone when your food changes.',
          'Not on the web yet: Tonight\'s "Use these up soon" card shows the same warnings.',
        ],
        check: ['On a phone, tap "Turn on reminders" and allow notifications. One arrives at the chosen time if something is expiring.'],
        needs: 'The phone app (notifications aren\'t on the web).',
      },
      {
        id: 'plan-reminder',
        name: 'Weekly plan reminder',
        where: 'Taste & settings → Weekly plan reminder  ·  Tonight (web card)',
        href: '/profile',
        how: [
          'Off by default. Turn it on and pick a day and time (Sunday 5 pm is suggested).',
          'Phones: a notification like "Plan next week: 5 dinners ready from what you have; 4 things to buy". Tapping it opens the week plan.',
          'The next reminder carries this week\'s numbers; the few after it carry a general message. All are redone when the app opens or your food, plan or settings change.',
          'Web: from that time on the chosen day, Tonight shows a dismissible "Plan next week" card with the same summary and a button to the week plan.',
          'The numbers come from the week planner (src/domain/planReminder.ts): dinners you can make without buying anything, things to buy, and food that will go off first. They respect the allergies of whoever you cook for, and keep your current plan\'s nights off and locked dinners.',
          'Each person sets their own reminder on their own device. It isn\'t shared with the household.',
        ],
        check: [
          'Web: turn it on and pick today with a time that has passed. Tonight shows the "Plan next week" card; ✕ hides it until next week.',
          'Phone: turn it on, allow notifications, and pick a time a few minutes ahead (or check the scheduled list in a dev build).',
        ],
      },
      {
        id: 'whos-cooking',
        name: "Who's cooking tonight",
        where: 'Plan → Cook chip on each dinner  ·  Tonight  ·  Taste & settings → Your turn to cook',
        href: '/plan',
        how: [
          'Each planned dinner has a "Cook: Anyone" chip. Tap it to pick Anyone (default), Me, a household member, or one of the people you cook for. The cook shows as a small initial.',
          '"Rotate cooks this week" shares the dinners without a cook between everyone (young children skipped), fewest first, leaving assigned dinners alone.',
          'Tonight shows "Tonight: Sam is cooking …" or "You\'re cooking … tonight" when tonight\'s dinner has a cook.',
          'Phones: a reminder the day before, 6 pm by default ("You\'re cooking … tomorrow. Ingredients missing: 2"). Only for dinners assigned to the person signed in on that phone ("Me" when nobody is). Uses its own cook-reminder- ids; other reminders are never touched.',
          'Saved on the device, so it works without Supabase. In a household, cooks sync live through meal_plan_cooks. If that table doesn\'t exist yet, sync turns itself off quietly for the session and the cooks stay on the device.',
        ],
        check: [
          'Plan a week, tap "Cook: Anyone" on tonight\'s dinner and pick Me. Tonight shows "You\'re cooking … tonight".',
          'Pick Anyone again: the line goes away.',
          'With someone under Household → People you cook for, tap "Rotate cooks this week": dinners are shared out.',
          'Phone: assign tomorrow\'s dinner to Me, set the time to one a few minutes ahead, and wait for the reminder.',
        ],
        needs: 'To share cooks with the household: migration 0011_meal_plan_cooks.sql (run after 0010). Without it, cooks stay on each device.',
      },
    ],
  },
  {
    id: 'household',
    title: 'Household & sync',
    blurb: 'Sign-in, sharing with the people you live with, and offline use.',
    features: [
      {
        id: 'sign-in',
        name: 'Sign in',
        where: 'Taste & settings → Household (sidebar: Household)',
        href: '/household',
        how: [
          'Email: a sign-in link and a 6-digit code, no password. On the web there is also "Continue with Google".',
          'Signing in turns on sync, sharing, and AI on the web.',
        ],
        check: ['Enter your email, tap "Email me a code", and sign in with the code.'],
        needs: SIGN_IN + ' The email templates must include {{ .Token }} to send a code.',
      },
      {
        id: 'households',
        name: 'Create or join a household',
        where: 'Household',
        href: '/household',
        how: [
          'Create a household, or join one with a 6-character invite code like K7Q-2MX. "Share invite" sends the code.',
          'Members are listed with their allergies (from their own Taste tab). Leave household and Sign out are at the bottom.',
          'Each household\'s data is private, enforced by Supabase row-level security.',
        ],
        check: ['Create a household on one phone and join with its code on another. Both show 2 members.'],
        needs: 'Migration 0001_household.sql (and 0002, 0003).',
      },
      {
        id: 'sharing',
        name: 'Share with your household',
        where: 'Taste & settings or Household → Share with your household',
        href: '/household',
        how: [
          'Each person chooses: My food, Shopping list, Saved recipes, Food history, Want to cook list. All but Want to cook are on by default.',
          'Shared things go both ways. Something you don\'t share stays on this device and you don\'t get the household\'s. Turning one on later adds what\'s on your device.',
          'Likes, ratings, nutrition, and the week plan always stay personal.',
        ],
        check: ['With food sharing on for both people, add milk on one phone. It shows on the other within seconds.'],
        needs: 'Migrations up to 0008_bookmarks.sql for every category (0006 for list stores).',
      },
      {
        id: 'offline',
        name: 'Offline and sync',
        where: 'Household → Sync now; sidebar footer shows Synced / Syncing / Offline',
        href: '/household',
        how: [
          'Everything is saved on the device first, so the app works offline. Changes sync when you\'re back online.',
          'If two people change the same item, the change that reaches the server last wins.',
        ],
        check: ['Turn on airplane mode, add an item, turn it off. It reaches the other phone.'],
      },
      {
        id: 'paid-plan',
        name: 'Your plan and the paid plan',
        where: 'Taste & settings → Your plan',
        href: '/my-plan',
        how: [
          'Shows your plan (free or paid), today\'s AI requests and YouTube searches against your daily limits, and what paid adds. Limits reset at midnight UTC.',
          'On the web, "Upgrade" opens Stripe Checkout for a monthly subscription. Stripe charges the STRIPE_PRICE_ID price; the price shown is read from Stripe (EXPO_PUBLIC_PAID_PLAN_PRICE if it can\'t be).',
          'With STRIPE_PRICE_ID_YEARLY set, a Monthly / Yearly toggle shows the savings ("2 months free"). With STRIPE_TRIAL_DAYS set, people who never subscribed see "Start 7-day free trial" (card required); while trialing, Your plan says "Trial ends …".',
          'Stripe tells the server when you pay, change, cancel, or a payment fails (a webhook). The server sets your plan in Supabase. A failed payment keeps paid for 3 days while Stripe retries.',
          'Paid people get "Manage subscription", Stripe\'s Customer Portal, to cancel or update their card. Cancelling keeps paid until the end of the month already paid for.',
          'Phones show the plan and usage only: the App Store and Google Play don\'t allow selling a subscription in the app through Stripe.',
        ],
        check: [
          'With Stripe in test mode, sign in on the web, open Your plan, tap Upgrade, and pay with card 4242 4242 4242 4242. Back on Your plan it says "Paid plan" within a minute.',
          'Tap Manage subscription and cancel. Your plan says "Cancelled. Paid until …".',
        ],
        needs: SIGN_IN + ' Migration 0009_billing.sql, and STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_ID in Netlify (see the README, "Paid plan with Stripe").',
      },
      {
        id: 'invite-friend',
        name: 'Invite a friend',
        where: 'Taste & settings → Your plan → Invite a friend  ·  invite links open /i/<code>',
        href: '/my-plan',
        how: [
          'Everyone signed in gets a personal link, <site>/i/<code> (a random 10-character code). Share and Copy link are on the Invite a friend card, with "2 friends joined · 2 free weeks earned".',
          'Opening the link saves the code on that device and asks the friend to sign up. In the app, fridgechef://i/<code> does the same. After they sign in, the app sends the code to the server.',
          'The server (POST /api/referral/redeem) decides who is redeeming from their login, then checks: the code exists and isn’t yours, the account is under 7 days old and has never used an invite, and the email is confirmed. Redeeming twice does nothing extra.',
          'Both people get 7 days of the paid plan, stacking. A referrer earns at most 10 weeks a year; after that the friend still gets theirs. Free weeks are kept apart from Stripe (referral_rewards), so a subscription change never wipes them. Subscribers get the week recorded but no Stripe credit.',
          'Your plan shows "Free week from inviting a friend: until …". Until migration 0012 is run, the card is hidden and nothing changes.',
        ],
        check: [
          'Sign in on the web, open Your plan: the Invite a friend card shows your link. Copy it.',
          'In a private window, open the link, sign up with a new email, then open Your plan: "Paid plan ✓ Free week" and "Free week from inviting a friend: until …". Back in the first account, the card says "1 friend joined · 1 free week earned".',
          'Open your own link while signed in: it says it’s your own link, and nothing changes.',
        ],
        needs: SIGN_IN + ' Migration 0012_referrals.sql, and SUPABASE_SECRET_KEY in Netlify (see the README, "Invite a friend").',
      },
    ],
  },
  {
    id: 'report',
    title: 'Food report',
    blurb: 'What gets used and what gets wasted.',
    features: [
      {
        id: 'food-report',
        name: 'Food report',
        where: 'My Food → Food report (sidebar: Food report)',
        href: '/report',
        how: [
          'Counts what you marked Used it vs Tossed, and the share eaten, not wasted.',
          'Tips from that history, with "Add to shopping list" or "Open recipe". Tossed most, and the full history.',
        ],
        check: ['Mark one item Used it and one Tossed. The report shows 1 used, 1 tossed, 50%.'],
      },
    ],
  },
  {
    id: 'app',
    title: 'The app itself',
    blurb: 'Web, desktop, and staying up to date.',
    features: [
      {
        id: 'first-run',
        name: 'First-run setup',
        where: 'Opens by itself on a fresh start; Taste & settings → Run setup again',
        href: '/setup',
        how: [
          'Four steps, about a minute: staples you always have, allergies and dislikes (plus people you cook for), add food, then done.',
          'Add food reuses quick add, voice add (🎤), Import a list, and Photo of food. Photo of food is the only step that uses AI (1 AI request), and only when you choose it.',
          'Every step can be skipped, and "Skip setup" leaves at any point. Done goes to Tonight, showing what you can make.',
          'Choices are saved in your usual profile and My Food, the same as entering them on those screens.',
          'It opens by itself only once, and only when there is no food (ever), no saved profile, no other history (ratings, cooked meals, shopping list, recipes, people, sync), and you are not signed in. Existing users never see it automatically.',
        ],
        check: [
          'Open the site in a private window: the setup opens on top of Tonight.',
          'Pick a few staples, an allergy, tap "+ eggs" and "+ bread", then "Show me what I can make": Tonight shows "You can make".',
          'Reload: the setup doesn\'t come back. Taste & settings → Run setup again opens it.',
        ],
      },
      {
        id: 'web',
        name: 'Web app and desktop layout',
        where: 'Any browser; the hosted site on Netlify',
        how: [
          'The same app runs as a website. Data lives in the browser and, once signed in, in Supabase.',
          'On wide screens (900 px and up) a sidebar replaces the bottom tabs, with multiple columns. Phones keep the mobile layout.',
          'If another tab still holds the data, the app retries and then says which tabs to close. After an update, an old tab offers "Reload".',
        ],
        check: ['Open the site on a computer: the sidebar shows. Narrow the window: bottom tabs come back.'],
      },
    ],
  },
];

/** Features whose name, where, how, or needs mention every word in `query`. */
export function searchFeatures(groups: FeatureGroup[], query: string): FeatureGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return groups;
  return groups
    .map((g) => ({
      ...g,
      features: g.features.filter((f) => {
        const text = [g.title, f.name, f.where, f.needs ?? '', ...f.how, ...f.check].join(' ').toLowerCase();
        return words.every((w) => text.includes(w));
      }),
    }))
    .filter((g) => g.features.length > 0);
}
