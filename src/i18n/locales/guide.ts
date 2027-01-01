// Strings for the "guide" area: the feature guide on the Admin screen
// (src/data/featureGuide.ts, src/components/FeatureGuide.tsx). Keep keys in the
// same order in en and es. es must have exactly the same keys as en (typecheck
// fails otherwise) and the same {placeholders} (__tests__/i18n.test.ts checks).
//
// features.<id> holds one guide entry; how.h1, h2… and check.c1, c2… are its lines
// in order. {ai} and {signIn} in `needs` are filled in from `shared`. The Admin
// screen's own labels stay in English, so Spanish text refers to them in English.

export const en = {
  ui: {
    title: 'Feature guide',
    intro: 'All {total} features in the app: where to find each one, how it works, and how to check it yourself. Tap a feature to open it.',
    search: '🔍  Search features',
    closeAll: 'Close all',
    openAll: 'Open all',
    noMatch: 'Nothing matches “{query}”.',
    where: 'Where: {where}',
    how: 'How it works',
    check: 'Check it yourself',
    needs: 'Needs: ',
    goThere: 'Go there ›',
  },
  shared: {
    ai: 'The AI server: EXPO_PUBLIC_AI_URL on phones, or the Netlify functions with ANTHROPIC_API_KEY on the web. Only signed-in people can use it on the web.',
    signIn: 'Signing in (Household). Supabase settings in .env.local / Netlify.',
  },
  groups: {
    admin: {
      title: 'Admin',
      blurb: 'What this screen does and who can see it.',
    },
    food: {
      title: 'My Food',
      blurb: 'What\'s in the kitchen, and when it goes bad.',
    },
    tonight: {
      title: 'Tonight',
      blurb: 'The main screen: what you can cook now.',
    },
    recipes: {
      title: 'Recipes',
      blurb: 'The recipe page, your saved recipes, and where recipes come from.',
    },
    planning: {
      title: 'Planning',
      blurb: 'A week of dinners, or a batch-cooking session.',
    },
    shopping: {
      title: 'Shopping',
      blurb: 'The shopping list and store meals.',
    },
    finding: {
      title: 'Finding recipes',
      blurb: 'Recipes from websites, YouTube, and Instagram.',
    },
    taste: {
      title: 'Taste & settings',
      blurb: 'What each person likes, avoids, and wants reminders for.',
    },
    household: {
      title: 'Household & sync',
      blurb: 'Sign-in, sharing with the people you live with, and offline use.',
    },
    report: {
      title: 'Food report',
      blurb: 'What gets used and what gets wasted.',
    },
    app: {
      title: 'The app itself',
      blurb: 'Web, desktop, and staying up to date.',
    },
  },
  features: {
    'ai-offer': {
      name: 'When to offer AI ideas',
      where: 'Admin → AI → When to offer AI ideas',
      how: {
        h1: 'Tonight suggests recipes from the recipe bank, built-in recipes, and saved recipes first.',
        h2: 'A good match uses at least two of your foods, or something about to expire. When fewer suggestions than this number are good matches, Tonight shows a "✨ Get fresh ideas" card.',
        h3: 'Higher numbers mean more AI calls. 0 never offers. The default is 3; the allowed range is 0 to 20.',
        h4: 'Saved in Supabase (app_settings). Every phone keeps a copy. Apps that are open pick up a change within seconds; others check when they start or come back to the front.',
      },
      check: {
        c1: 'Set it to 20 and save. On Tonight (with some food in My Food), the "Get fresh ideas" card shows up.',
        c2: 'Set it to 0 and save. The card goes away.',
        c3: 'Put it back to 3.',
      },
      needs: 'Migration 0005_app_settings.sql, and an admin account.',
    },
    'paid-features': {
      name: 'Free and paid features',
      where: 'Admin → Features',
      how: {
        h1: 'Each costly feature is Free or Paid: AI high-protein versions, AI recipe ideas, AI-written recipes, receipt scanning, food photos, the AI item reader, recipe site search, recipes from videos, YouTube search, and the Spending page. Until you save, only the AI high-protein version and the Spending page are paid.',
        h2: 'On the free plan, a paid feature shows a lock with "See plans", and the server answers "This is part of the paid plan" without using an AI request. The Individual and Family plans (including a Family plan someone in your household pays for), a free trial, paid time you gave someone and a free week from an invite count as paid.',
        h3: 'Saved in Supabase (app_settings, paid_features). The server reads it within a minute; apps that are open within seconds. Your plan lists the paid-only features under "Go paid".',
      },
      check: {
        c1: 'Make Receipt scanning paid and save. Signed in on the free plan, Scan a receipt shows the lock (or, before the phone catches up, the server\'s message).',
        c2: 'Make it free again and save.',
      },
      needs: '{signIn} Migrations 0004_usage_limits.sql and 0005_app_settings.sql, SUPABASE_SECRET_KEY in Netlify, and an admin account (see the README, "Free and paid features").',
    },
    'admin-switches': {
      name: 'Switch a feature off, or to testers only',
      where: 'Admin → Features',
      how: {
        h1: 'Each costly feature (the AI features, recipe site search, recipes from videos and YouTube search) is On, Testers only or Off. Until you save, everything is on.',
        h2: 'Off: nobody can use it, on any plan, admins included. The app shows a lock saying it\'s turned off for now, and the server refuses it without using an AI request.',
        h3: 'Testers only: just the accounts marked as testers (Admin → People → an account → Access) and admins, whatever their plan. Everyone else sees that it\'s still being tested. The Features page lists the testers.',
        h4: 'The server reads it within a minute. Apps that are open show the change within seconds; others when they next open.',
      },
      check: {
        c1: 'Switch Receipt scanning off and save. Within seconds, Scan a receipt shows "turned off for now". Switch it back on.',
        c2: 'Set Food photos to Testers only. On a test account that isn\'t a tester, it shows "still being tested"; mark the account as a tester and it works. Set it back to On.',
      },
      needs: '{signIn} Migrations 0005_app_settings.sql and 0019_admin_accounts.sql, SUPABASE_SECRET_KEY in Netlify, and an admin account.',
    },
    'who-is-admin': {
      name: 'Who sees the Admin screen',
      where: 'Taste & settings → Admin (only shown to admins)',
      how: {
        h1: 'An account is an admin when it is listed in the app_admins table in Supabase. The app asks the database (is_admin()) after you sign in.',
        h2: 'Everyone else doesn\'t see the Admin card, and the database refuses their changes even if they open /admin directly.',
        h3: 'There is no button to add admins. Add one in the Supabase SQL Editor (see the README, "Admin").',
      },
      check: {
        c1: 'Sign in with your admin email. The Admin card shows on Taste & settings, and in the sidebar on a wide screen.',
        c2: 'Sign in with another account: no Admin card, and /admin says "Not available".',
      },
      needs: 'Migration 0005_app_settings.sql, and your account added to app_admins.',
    },
    'owner-stats': {
      name: 'Owner dashboard (Stats)',
      where: 'Admin → Overview (Stats)',
      how: {
        h1: 'Tiles for sign-ups (total, last 7 and 30 days), people active today, AI requests and their estimated cost over 30 days, paid vs free accounts, households, and the recipe bank size.',
        h2: 'Two 30-day bar charts: daily active people and AI requests per day. "Active" means at least one AI request or video search that day (from usage_daily).',
        h3: 'AI cost is measured per request once the server records it (ai_calls, 0013_ai_calls.sql). Before that it\'s estimated at about $0.0016 a request (EST_AI_COST_PER_REQUEST_USD in server/aiEstimate.ts: 3,000 tokens in and 2,500 out at the default model\'s list price). Either way the Claude Console has the real bill.',
        h4: 'The numbers come from GET /api/admin/stats. The server works out who you are from your login token and checks app_admins itself, so non-admins get "Only the app\'s admin…" (403) even if they call it directly. It only reads, and keeps the answer for 3 minutes.',
        h5: 'A number whose table isn\'t there yet (e.g. subscriptions before 0009_billing.sql) shows "—" with a note instead of breaking the page.',
      },
      check: {
        c1: 'Open Admin as an admin on the web app: the Stats tiles and both charts fill in.',
        c2: 'Use AI once (e.g. Tonight → fresh ideas), wait 3 minutes, press Refresh: today\'s AI bar goes up.',
        c3: 'Sign in as a non-admin and open /admin: "Not available", and no numbers are loaded.',
      },
      needs: 'The hosted web app (Netlify) with SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SECRET_KEY set for Functions (already set for /api), migration 0005 and your account in app_admins. Daily numbers need 0004_usage_limits.sql.',
    },
    'admin-people': {
      name: 'People: look someone up, give paid time, reset limits',
      where: 'Admin → People',
      how: {
        h1: 'Search by part of an email or a whole account id; it opens on the newest accounts. Tap someone to see when they joined and last signed in, their plan and why (subscription, trial, Family plan and who pays for it, time you gave, invite), Stripe status and ids, this period\'s usage against their limits, invites, household and what admins changed on the account.',
        h2: 'Give paid time: 7, 30, 90 days, a year or any number up to 3,650, with an optional note. It adds to time you already gave, unlocks the paid plan without touching Stripe, and can be ended early.',
        h3: 'Reset clears one kind (AI requests, YouTube searches or recipe-site searches) or all of them for the current day or month. On a Family plan it resets the household\'s shared allowance. Stats still count what they used.',
        h4: 'Every action runs in the database as an admin-only function and writes the Activity log in the same step.',
      },
      check: {
        c1: 'Open People and search for a test account. Give it 7 days: its line says "Paid · time you gave" and Your plan on that account shows the paid plan.',
        c2: 'End the paid time: it goes back to free. Both show in the Activity log.',
      },
      needs: 'Migration 0016_admin_controls.sql and an admin account.',
    },
    'admin-access': {
      name: 'Testers, and blocking AI for one account',
      where: 'Admin → People → an account → Access',
      how: {
        h1: 'Tester: the account can use features you set to Testers only, whatever its plan. Admins count as testers without being marked.',
        h2: 'Blocked from AI: the account can\'t use AI features or YouTube search (it sees "not available on this account"); everything else keeps working. For abuse, or a bill that\'s running away. Admin accounts can\'t be blocked.',
        h3: 'A note only admins see says why. The server uses a change within about 30 seconds and their app within a few minutes. Each change is in the Activity log.',
      },
      check: {
        c1: 'Block a test account from AI and save. A minute later, asking Tonight for fresh ideas on that account says AI is turned off for it. Unblock it.',
      },
      needs: '{signIn} Migration 0019_admin_accounts.sql, SUPABASE_SECRET_KEY in Netlify, and an admin account.',
    },
    'admin-delete': {
      name: 'Delete an account',
      where: 'Admin → People → an account → Delete account',
      how: {
        h1: 'For when someone asks you to delete their account. The card lists what will happen; type their email to confirm.',
        h2: 'The server cancels any Stripe subscription still running (no refund) and, if you choose, deletes them in Stripe too. Then they leave their household (it\'s deleted if no one else is in it; nights they were cooking go back to "anyone"), and their sign-in and everything saved for the account are deleted.',
        h3: 'If Stripe fails, nothing is deleted. What their AI requests cost stays in Stats, and the Activity log keeps a line without their email. Food and recipes saved on their own phone stay there. Admin accounts and your own can\'t be deleted here.',
      },
      check: {
        c1: 'Make a test account, sign in with it once, then delete it here: it\'s gone from People, and the Activity log says an account was deleted.',
      },
      needs: 'Migration 0019_admin_accounts.sql, SUPABASE_SECRET_KEY in Netlify (and STRIPE_SECRET_KEY to cancel a subscription), and an admin account.',
    },
    'admin-revenue': {
      name: 'Revenue: monthly revenue, trials, churn, failed payments',
      where: 'Admin → Revenue',
      how: {
        h1: 'Read from Stripe by the server: monthly recurring revenue (active and past-due subscriptions after discounts, yearly as a twelfth), how many are paying, on a trial, having payment trouble or set to cancel, and monthly vs yearly.',
        h2: 'The last 30 days: money collected and refunded, new subscriptions and free trials, subscriptions that ended, churn (of those paying 30 days ago, how many ended) and how free trials from the last 90 days turned out.',
        h3: 'Money collected by month for six months, the renewals that failed (amount, tries, next try, a link to the invoice and to the person in Admin) and who is set to cancel.',
        h4: 'The server keeps the numbers for 2 minutes; Refresh asks Stripe again. Test mode says so at the top.',
      },
      check: {
        c1: 'With Stripe in test mode, subscribe a test account with card 4242 4242 4242 4242: Paying and monthly revenue go up after Refresh.',
        c2: 'Use card 4000 0000 0000 0341 on a test subscription and advance it in Stripe: the failed renewal shows under Payments that failed.',
      },
      needs: 'STRIPE_SECRET_KEY on Netlify and an admin account.',
    },
    'admin-billing': {
      name: 'Billing: plans on sale, promotion codes, grace period, Stripe setup',
      where: 'Admin → Billing',
      how: {
        h1: 'Choose which plans are sold (monthly, yearly or both; yearly needs STRIPE_PRICE_ID_YEARLY) and which one the Plan screen picks first. Checkout refuses a plan that is turned off.',
        h2: 'Promotion codes: turn the code box on Stripe\'s checkout page on or off, make codes (percent or amount off, once, for some months or always, with optional use limit, expiry and first-time-only) and turn codes off. Every change goes in the Activity log.',
        h3: 'Grace period: how many days (0 to 30) people keep the paid plan after a renewal payment fails, while Stripe retries the card.',
        h4: 'Stripe setup: whether each key is set (never the key itself), test or live mode, the prices, and whether the webhook sends every event the app needs. Prices are not changed here.',
      },
      check: {
        c1: 'Turn promotion codes on, make a code for 100% off the first payment and open Upgrade on a test account: Stripe\'s page has the code box and the code works.',
        c2: 'Turn the monthly plan off (with a yearly price set): the Plan screen offers yearly only.',
      },
      needs: 'STRIPE_SECRET_KEY on Netlify and an admin account.',
    },
    'admin-limits': {
      name: 'Plan limits and the free trial',
      where: 'Admin → Plans & limits',
      how: {
        h1: 'How many AI requests and YouTube searches each plan (free, paid and Family) gets a day, and recipe-site searches a month (0 means none on that plan). A Family household shares one allowance. The server uses new limits on the next request.',
        h2: 'The free trial at checkout, in days (0 for none, up to 730). Until you save one, the STRIPE_TRIAL_DAYS setting in Netlify decides; "Use the Netlify setting" goes back to it. Only new checkouts by people who never subscribed get a trial.',
        h3: 'Prices stay in Stripe.',
      },
      check: {
        c1: 'Set the free plan\'s AI requests to 1 and save. On a free account, the second AI request today says the limit is reached.',
        c2: 'Put it back (3 by default).',
      },
      needs: 'Migrations 0014_family_plan.sql and 0016_admin_controls.sql and an admin account; the trial also needs billing set up (0009_billing.sql and the Stripe settings).',
    },
    'admin-invites': {
      name: 'Invite rules',
      where: 'Admin → Invites',
      how: {
        h1: 'Turn invite-a-friend on or off, and set the free days each person gets, how new a friend\'s account must be, and how many rewards an inviter can get a year.',
        h2: 'Off hides the invite card and codes stop working (people see that invites are paused); time already given stays.',
        h3: 'The server reads the rules within a minute.',
      },
      check: {
        c1: 'Turn invites off and save. Within a minute, the invite card on Your plan goes away.',
        c2: 'Turn them back on.',
      },
      needs: 'Migrations 0012_referrals.sql and 0016_admin_controls.sql, and an admin account.',
    },
    'admin-ai-switch': {
      name: 'Pause AI and the daily spending cap',
      where: 'Admin → AI',
      how: {
        h1: 'Pause AI stops every AI feature for everyone at once, with a message you can write (and a Spanish one). Everything else keeps working and nothing counts against daily limits.',
        h2: 'The daily spending cap is a dollar amount for the whole app. When what AI cost today reaches it, AI stops until midnight UTC with a message saying so. The server adds up the measured cost of each request (ai_calls); if it can\'t read that, it counts requests at the estimate (about $0.0016 each). 0 means no cap.',
        h3: 'Both are read by the server within a minute.',
        h4: 'For maintenance, set the pause to stop every online feature: recipe links, YouTube and Instagram imports stop too, with their own message. Sign-in, billing, invites, sharing and Admin keep working, so you can always turn it back on.',
      },
      check: {
        c1: 'Pause AI, wait a minute, and ask Tonight for fresh ideas: you see the pause message. Turn AI back on.',
        c3: 'Set the pause to every online feature and pause: within a minute, pasting a recipe link shows the maintenance message. Turn it back on.',
        c2: 'When Admin → AI shows more than $1 spent today, set the cap to $1: within a minute the next AI request says AI is stopped for the day. Set it back to 0 or your real cap.',
      },
      needs: 'Migrations 0013_ai_calls.sql and 0016_admin_controls.sql, SUPABASE_SECRET_KEY in Netlify, and an admin account.',
    },
    'admin-models': {
      name: 'AI model for each feature',
      where: 'Admin → AI → AI model for each feature',
      how: {
        h1: 'For each AI feature, pick Server default, Haiku, Sonnet or Opus, and an effort (low, medium or high). Server default follows the Netlify settings (AI_MODEL_RECIPES, AI_MODEL_READING), shown on the card.',
        h2: 'Bigger models write better recipes but cost more: Sonnet about 20 times Haiku, Opus about 40 times. Higher effort uses more tokens. The card lists the prices.',
        h3: 'The server uses the choice within a minute. Every request is still priced as it happens, so the daily spending cap holds, and Stats lists the models used.',
      },
      check: {
        c1: 'Set AI recipe ideas to Sonnet and save. A minute later, ask Tonight for fresh ideas: the AI cost card on the Admin overview lists claude-sonnet-5-5.',
        c2: 'Set it back to Server default.',
      },
      needs: 'Migrations 0005_app_settings.sql and 0016_admin_controls.sql, SUPABASE_SECRET_KEY in Netlify, and an admin account.',
    },
    'admin-activity': {
      name: 'Activity log',
      where: 'Admin → Activity log',
      how: {
        h1: 'Every admin change, newest first: settings (including what\'s sold, Content, feature switches and AI models), daily limits, paid time given or ended, limit resets, testers, AI blocks, deleted accounts, promotion codes and recipe bank changes, with who did it and when.',
        h2: 'The database writes it itself, so changes made in the Supabase SQL Editor show up too (without a name).',
      },
      check: {
        c1: 'Change any setting in Admin and open the Activity log: it\'s at the top.',
      },
      needs: 'Migration 0016_admin_controls.sql and an admin account.',
    },
    'admin-bank': {
      name: 'Recipe bank',
      where: 'Admin → Recipe bank',
      how: {
        h1: 'Counts of published, draft and retired recipes; search by title or id, and filter by status, where a recipe came from, or main recipes only.',
        h2: 'A recipe\'s page shows it as phones get it. Publish a draft (its draft versions go with it), retire a recipe (its versions go too), bring a retired one back, or delete a draft that never reached phones.',
        h3: 'Edit fixes the title, times, servings, tags, ingredients and steps, or the whole recipe as JSON. Before saving, the page checks the recipe the way phones read it; the database checks it again. Changing ingredients or steps drops the baby-friendly review until the bank tool reviews it again.',
        h4: 'Phones download changes at their next check (within about 6 hours). Every change is in the Activity log. Writing new recipes, versions and nutrition still uses the bank tool (scripts/recipe-bank).',
      },
      check: {
        c1: 'Open Admin → Recipe bank: the counts match the bank, and searching a title finds it.',
        c2: 'Open a published recipe, fix a typo in a step with Edit and save: "Saved (steps)", and the Activity log has it.',
        c3: 'Retire a test recipe, then bring it back: its versions stay retired until you bring each back.',
      },
      needs: 'Migrations 0007_recipe_bank.sql, 0016_admin_controls.sql and 0017_admin_recipe_bank.sql, and an admin account.',
    },
    'admin-content': {
      name: 'Announcements and other content',
      where: 'Admin → Content',
      how: {
        h1: 'An announcement banner at the top of Tonight, Plan, My Food and List, in English and Spanish, as news or a warning, with an optional link (a web page or a screen in the app) and an end date. People can close it unless you say otherwise; it comes back when you change the words.',
        h2: 'A note on the Upgrade card (Plan screen), for a sale or a promotion code.',
        h3: 'Shop links: turn the gear links, protein powder links and Walmart grocery links on or off, and set the Amazon and Walmart affiliate ids (blank uses the build\'s).',
        h4: 'Apps that are open pick up changes within seconds; others when they next open.',
      },
      check: {
        c1: 'Write an announcement and show it: it appears on Tonight. Close it, then change the words: it comes back.',
        c2: 'Add an Upgrade card note and open Taste & settings → Your plan on a free account: the note is under the perks.',
        c3: 'Turn gear links off and open a recipe that needs a tool: no "Get the gear" links.',
      },
      needs: 'Migrations 0005_app_settings.sql and 0016_admin_controls.sql, and an admin account.',
    },
    'quick-add': {
      name: 'Quick add',
      where: 'My Food → Add food',
      how: {
        h1: 'Type a list like "2 onions, milk, half a bag of spinach, a dozen eggs" and each food is added with its amount.',
        h2: 'Details are read too: "unopened", "best by 1/4", "use soon", sizes and brands.',
        h3: 'Where: Auto puts each food where it usually lives (milk in the fridge, rice in the pantry), or pick Fridge, Freezer, or Pantry.',
      },
      check: {
        c1: 'Add "2 onions, milk, cream cheese best by Jan 4".',
        c2: 'You get three items: 2 onions, milk in the fridge, and cream cheese with the printed date (no ~).',
      },
    },
    expiry: {
      name: 'Estimated expiry dates',
      where: 'My Food, on every item',
      how: {
        h1: 'Without a printed date, the date is estimated from the type of food and where it\'s kept. Estimates show a ~ ("~3 days").',
        h2: 'Opening something shortens its date. Moving it to the freezer lengthens it.',
        h3: 'Items inside your warning window (Taste → Expiring-soon reminder) are pinned under "⏰ Expiring soon".',
      },
      check: {
        c1: 'Add "chicken breast" to the fridge: it shows about 2 days, with ~.',
        c2: 'Tap it and choose "Move to freezer": the date jumps to months.',
      },
    },
    'item-actions': {
      name: 'Item actions',
      where: 'My Food → tap an item',
      how: {
        h1: 'Used half leaves half (½ onion). Used it and Tossed remove the item and record it in your food history.',
        h2: 'Opened it / Still sealed, Use soon, Move to fridge/freezer/pantry, Set date (the printed date), Edit (name, amount, category, brand, size, notes), and Delete.',
        h3: 'Delete doesn\'t record anything in your food history; Used it and Tossed do.',
      },
      check: {
        c1: 'Tap an onion, choose "Used half": it now says ½.',
        c2: 'Choose "Tossed": it goes away, and shows under Tossed on the Food report. A bar asks "What happened?" (Went bad, Forgot about it, Didn’t like it, Bought too much, or Skip); the answer is optional.',
      },
    },
    views: {
      name: 'Views, search, and Select',
      where: 'My Food, above the list',
      how: {
        h1: 'By category groups food by section (produce, dairy, meat...). Fridge / freezer / pantry groups it by place.',
        h2: 'Search filters the list as you type.',
        h3: 'Select lets you pick several items, then mark them Used, Tossed, Use soon, Opened, or Delete in one go, or tap "🍳 Cook with these".',
      },
      check: {
        c1: 'Switch between the two views.',
        c2: 'Tap Select, pick two items, tap "Use soon": both move under Expiring soon.',
      },
    },
    'cook-with': {
      name: 'Cook with these',
      where: 'My Food → Select → pick foods → 🍳 Cook with these',
      how: {
        h1: 'Shows recipes that use the foods you picked, for a meal (breakfast, lunch, dinner...) and a number of people.',
        h2: 'With AI set up, "Get recipe ideas" asks for new ones, with an optional note ("kid-friendly, one pan"). Without AI it uses your saved and built-in recipes only.',
        h3: 'Allergies are always filtered out.',
      },
      check: {
        c1: 'Select eggs and spinach, tap "Cook with these", pick Breakfast.',
        c2: 'You see recipes that use both. Tap "Get recipe ideas" for AI ones.',
      },
      needs: 'AI ideas need {ai}',
    },
    'import-list': {
      name: 'Import a list',
      where: 'My Food → Import a list (sidebar: Import a list)',
      how: {
        h1: 'Paste kitchen notes from Google Keep, Docs, or Notes. Headings like "Fridge", "Freezer", "Pantry" set where things go.',
        h2: 'Each line is read for amount, brand, opened or not, and the date and its kind (best by, use by, packed on).',
        h3: 'Lines it isn\'t sure about are flagged. "Fix N issues" walks through them one at a time, or "Let AI try" reads them with AI.',
        h4: 'Untick anything you don\'t want, then "Import N items".',
      },
      check: {
        c1: 'Paste "Fridge" on one line and "Two cream cheese, unopened, best by January 4th 2027" on the next.',
        c2: 'Tap "Read my list": it finds cream cheese, 2, unopened, best by Jan 4 2027, in the fridge.',
      },
      needs: '"Let AI try" needs {ai}',
    },
    'scan-barcode': {
      name: 'Scan a barcode',
      where: 'My Food → Scan barcode, receipt or photo of food → Barcode',
      how: {
        h1: 'Point the camera at a package, or type the number. The product is looked up in Open Food Facts (free, no key).',
        h2: 'You get the product name, a better expiry estimate from its category, and nutrition per 100 g. Pick a short name to save it as, so it matches recipes.',
        h3: 'Below, "Easy dinners with this" lists store meals that use the product, the store\'s own meals first for store brands (Kirkland, Great Value...).',
        h4: 'Not in the database: type what it is and add it anyway.',
      },
      check: {
        c1: 'Type 0041190468836 and tap "Look up". A product comes back with a name and "Add to My Food".',
      },
      needs: 'The camera works in the phone app; on the web, typing the number always works.',
    },
    'scan-receipt': {
      name: 'Scan a receipt',
      where: 'My Food → Scan barcode, receipt or photo of food → Receipt',
      how: {
        h1: 'Take a photo of a receipt (or pick one). AI reads it, expands abbreviations ("BNLS CHKN BRST" → chicken breast), and skips things that aren\'t food.',
        h2: 'Untick anything you aren\'t keeping, then add the rest in one tap. The screen then says how many were added, with See spending and Go to My food.',
        h3: 'Counts as one AI request toward the daily limit.',
        h4: 'Each line\'s price comes back too: after a coupon on that line, before tax, with the weight for food sold by the pound. Fix a misread price before adding. Prices go to the Spending page and the cost estimates; My food looks the same.',
      },
      check: {
        c1: 'Photograph a grocery receipt. The foods on it come back as a list you can tick.',
        c2: 'Each line shows its price and the food total. Change one, add the food, and the Spending page shows the price you typed.',
      },
      needs: '{ai}',
    },
    'online-order': {
      name: 'Read an online order',
      where: 'My Food → Scan barcode, receipt or photo of food → Online order (or Spending → Read an online order)',
      how: {
        h1: 'For groceries ordered online (Instacart, Walmart, Amazon Fresh...): open the order in that app, screenshot its list of items, and pick up to 6 screenshots at once. Overlapping screenshots are fine; each item is listed once.',
        h2: 'AI lists what was delivered: a replacement comes in with its own price, and refunded or out-of-stock items, fees, tips and taxes are left out.',
        h3: 'The store reads like "Safeway · Instacart", so delivery prices stay apart from what the same store charges in person.',
        h4: 'The screenshots are shrunk on your device first, and all of them count as one AI request. Then it works like a receipt: fix any price, untick what you aren\'t keeping, and add the rest.',
      },
      check: {
        c1: 'Tap "Online order", then "Pick screenshots", and pick two screenshots of one order that overlap. Each food comes back once, with its price.',
        c2: 'Add them. The Spending page counts the order as one shopping trip under the store and the delivery app.',
      },
      needs: '{ai}',
    },
    'photo-of-food': {
      name: 'Photo of food',
      where: 'My Food → Scan barcode, receipt or photo of food → Photo of food',
      how: {
        h1: 'Photograph a fridge shelf, the pantry, or your shopping on the counter (or pick a photo). AI lists the foods it can see, with rough amounts ("half full", "about 1 lb") where it can tell.',
        h2: 'The photo is shrunk on your device before it\'s sent, so it uploads quickly.',
        h3: 'Nothing is added until you review the list: untick, fix names and amounts, and set fridge, freezer or pantry. Each food then gets a category and an estimated expiry, the same as quick add.',
        h4: 'Take one photo each of the fridge, freezer and pantry, and choose Combine or Replace for each. Combine asks whether a food already on your list is more of it or a replacement. Replace clears only that place first.',
        h5: 'Changed your mind? Undo on My Food puts the list back the way it was, for 7 days or until you save another photo.',
        h6: 'Counts as one AI request toward the daily limit; "N of M AI requests left today" shows under the buttons.',
      },
      check: {
        c1: 'Tap "Photo of food" and pick a photo of a fridge shelf. A list of foods comes back with checkboxes and fridge/freezer/pantry chips.',
        c2: 'Untick one, rename one, and tap "Save to My Food". Only the ticked foods appear on My Food, with ~ estimated dates.',
      },
      needs: '{ai}',
    },
    'voice-add': {
      name: 'Voice add',
      where: 'My Food → Add food → 🎤',
      how: {
        h1: 'Tap 🎤 next to the quick-add box and say what you bought: "I just bought chicken, two peppers and rice". The words show as they\'re heard.',
        h2: 'What you said goes through the quick-add reader (lead-ins like "I just bought" are skipped; "ice cream in the freezer" sets the place), then the same review step as Photo of food.',
        h3: 'Web: uses the browser\'s speech recognition (Chrome, Edge, Safari); 🎤 is hidden in browsers without it. Phones: 🎤 opens a box for your keyboard\'s dictation mic.',
      },
      check: {
        c1: 'In Chrome, tap 🎤, allow the microphone, and say "chicken, two peppers and rice". Three foods appear to review; tap Add.',
        c2: 'On a phone, tap 🎤, use the keyboard mic, then tap Review.',
      },
      needs: 'Web: a browser with speech recognition and microphone access. No AI request is used.',
    },
    leftovers: {
      name: 'Leftovers',
      where: 'Recipe → I made this → Any leftovers?  ·  Tonight → Eat your leftovers first',
      how: {
        h1: 'After "I made this", say how many servings are left. They\'re saved with a 4-day expiry.',
        h2: 'Tonight shows them first, with an "Ate one" button. Leftovers never count as ingredients for other recipes.',
      },
      check: {
        c1: 'Make a recipe, choose "2 servings" for leftovers.',
        c2: 'Tonight shows "Eat your leftovers first". "Ate one" leaves 1.',
      },
    },
    'leftover-remix': {
      name: 'Leftover remix',
      where: 'Tonight → Or turn it into…  ·  Recipe → I made this → Ideas for your leftovers',
      how: {
        h1: 'Turns a leftover into a new dish: leftover roast chicken → chicken fried rice or quesadillas, leftover chili → chili mac or loaded baked potatoes. Bakes too: leftover cake → trifle or cake truffles, cookies → ice cream sandwiches, bread, banana bread or cinnamon rolls → bread pudding or French toast, plain rice → rice pudding.',
        h2: 'Works out what the leftover can stand in for from the recipe it came from (its main protein, rice, pasta, potatoes and beans) plus a short list of dish types (chili, roast chicken, rice dishes, pulled pork, roasted vegetables...). Soups, salads and sandwiches are left alone. A bake stays whole: cake stands in for cake, cookies for cookies, and a loaf, rolls, croissants, muffins or donuts for bread (not pita, garlic bread or a gluten-free loaf).',
        h3: 'A sweet leftover only goes into something sweet (a dessert, French toast, pancakes), and a savory one never goes into a dessert: no rice pudding from chicken fried rice, no strata from banana bread. Plain rice and plain bread go either way.',
        h4: 'Then finds built-in, bank, and saved recipes where the leftover covers one or more ingredients, ranked by how little else you\'d need. 2-3 ideas per leftover, never the same dish again.',
        h5: 'Allergies of whoever you\'re cooking for are never relaxed: no ideas with an allergen, and none at all if the leftover itself has one. Dishes with a disliked ingredient are skipped.',
        h6: 'Opening an idea and tapping "I made this" uses up the leftover (about one serving per serving of the new dish) instead of fridge food.',
        h7: '16 built-in remix recipes (tagged remix) fill gaps the recipe bank doesn\'t cover, 3 of them sweet: trifle, cake truffles and ice cream sandwiches. Bread pudding, French toast and strata come from the bank.',
      },
      check: {
        c1: 'Make a recipe with chicken (e.g. Chicken stir-fry) and save 2 servings of leftovers. With rice and eggs in My Food, Tonight shows "Or turn it into…" with Chicken fried rice.',
        c2: 'Tap it, then "I made this": the confirm list shows the leftover used up.',
        c3: 'Set an egg allergy (Taste) and check Chicken fried rice is gone from the ideas.',
        c4: 'Bake Thick chocolate chip cookies (Crumbl-style) and save 4 servings of leftovers. With ice cream in My Food, "Or turn it into…" shows Ice cream sandwiches from leftover cookies, and no savory dishes.',
      },
    },
    'share-kitchen': {
      name: 'Share what\'s in my kitchen',
      where: 'My Food → Share what\'s in my kitchen',
      how: {
        h1: 'Opens the phone\'s share menu (text, email...) with a list of your food.',
      },
      check: {
        c1: 'Tap it: the share menu opens with your food listed.',
      },
    },
    suggestions: {
      name: 'You can make',
      where: 'Tonight',
      how: {
        h1: 'Ranks recipes you can make from what you have. Food about to expire comes first, then your likes, ratings, and favorite restaurants. Dislikes rank low; allergies are never shown.',
        h2: 'Recipes come from the built-in library, the shared recipe bank, recipes you saved or added, and AI ideas.',
        h3: 'Each card says why ("uses your spinach before it goes bad") and tags it: 🔖 Want to cook, No recipe needed, New idea, Your recipe, Chipotle-style, Trader Joe\'s meal, YouTube.',
        h4: 'Staples (Taste → Always on hand) are assumed and don\'t count as ingredients.',
      },
      check: {
        c1: 'Add spinach that expires tomorrow. A spinach recipe moves to the top, with "uses your spinach" in its reasons.',
      },
    },
    filters: {
      name: 'Filters',
      where: 'Tonight, above the suggestions',
      how: {
        h1: 'Time: 15, 30, 45 minutes, or Any. Ingredients: 2, 3, or Any.',
        h2: 'Shopping: Only what I have, or Buy up to 1, 2, or 3. With buying on, suggestions are grouped by how many things you\'d buy, most first, so you see what the extra item unlocks.',
        h3: 'Meal: Breakfast, Lunch, Dinner or Any. It starts on the time of day (breakfast before 11 am, lunch before 3 pm, then dinner); tap Breakfast in the evening for breakfast for dinner. Kind of recipe: high protein, vegetarian, light & healthy, comfort food, baby-friendly, soup & stew, salad, pasta & noodles, bowl, sandwich/wrap/taco, seafood, and how it\'s made: No-cook, No-bake, Microwave (the same rules as those Collections). "Made with…" next to it picks recipes by appliance (see Recipe search).',
        h4: 'With a time limit, a recipe-bank dish is swapped for its 20-minute version if it has one. With High protein, for its high-protein version.',
        h5: 'Once your kitchen gear is set, an "Only recipes I have the gear for" chip hides recipes that need gear you don\'t have (see Kitchen gear filter).',
        h6: 'Time includes long waits a recipe needs before you can eat, of an hour or more, when its minutes leave them out: freeze, chill, soak, rise, marinate. A 10-minute ice cream that freezes for 24 hours shows "10 min + freeze 24 h", isn\'t quick, and drops out of a 15-minute filter. When the wait is overnight or 6 hours or more, its Tonight card says "Start the day before: freeze 24 h" in place of "Ready in 10 min" (src/domain/waitTime.ts).',
      },
      check: {
        c1: 'Pick 15 min: every card says 15 min or less, with no "+ freeze" or "+ chill" wait.',
        c2: 'Pick "Buy up to 2": groups "Buy 2 things", "Buy 1 thing", "Ready now" appear.',
        c3: 'Open Tonight in the evening: Meal is on Dinner and no oatmeal or pancakes show. Tap Breakfast: they do.',
        c4: 'Open a Ninja Creami recipe (Collections, or /recipe/ninja-creami-mango-sorbet on the web): it says "10 min + freeze 24 h".',
      },
    },
    'ai-ideas': {
      name: 'AI ideas',
      where: 'Tonight → ✨ Get fresh ideas, and Ask for something specific',
      how: {
        h1: 'When few suggestions are good matches (the number set on this Admin screen), Tonight offers "✨ Get fresh ideas".',
        h2: '"Ask for something specific" is always there: Lighter / Classic / Hearty, plus a request ("a cheap Chipotle bowl").',
        h3: 'When a "Buy N things" group has fewer than 3 recipes, "✨ Find ideas that need N more" asks for recipes that need exactly that many things.',
        h4: 'Sends your food, taste, and allergies (for whoever you\'re cooking for). Results are checked against allergies again. Ideas are saved to the recipe bank as drafts when SUPABASE_SECRET_KEY is set on the server.',
      },
      check: {
        c1: 'Type "something creative" under Ask for something specific and tap "Get fresh ideas". New cards tagged "New idea" appear.',
      },
      needs: '{ai}',
    },
    'use-soon': {
      name: 'Use these up soon, and Freeze it',
      where: 'Tonight → Use these up soon',
      how: {
        h1: 'Lists food inside your warning window (Taste → Expiring-soon reminder).',
        h2: '"Freeze it" shows for fridge food that freezes well and is about to turn (meat, fish...), not leafy greens, eggs, or sauces. It moves the item to the freezer with a new date.',
        h3: 'Bread, muffins and pastries on the counter get "Freeze it" too.',
        h4: 'Bakes keep on their own clock (src/domain/bakeKeeping.ts). After "I made this" on a bake or dessert, "Any leftovers?" says how long it keeps and where: cookies 5 days on the counter, banana bread 4, muffins 3, cheesecake 5 in the fridge, cream pies and puddings 3 (and they don\'t freeze). "❄️ Freeze them" saves them to the freezer instead (most bakes 3 months, cheesecake 2). On drop-cookie recipes, "Froze some dough for later?" saves dough balls to the freezer for 3 months, with how to bake them from frozen.',
        h5: 'Under "Eat your leftovers first", a bake about to go shows "Freeze it", on its own freezer clock.',
      },
      check: {
        c1: 'Add "ground beef" to the fridge. It shows here with "Freeze it". Tap it: it moves to the freezer.',
        c2: 'On Chocolate chip cookies tap "I made this", then Confirm. "Any leftovers?" says they keep 5 days on the counter, or 3 months in the freezer. Tap "12 balls" under "Froze some dough for later?", then "6 servings". My Food shows the cookies in the pantry for 5 days and the dough in the freezer for 3 months.',
      },
    },
    'seasonal-picks': {
      name: 'In season now',
      where: 'Tonight → 🍃 In season now (wide screens: right column); Collections → 🍃 Seasonal',
      how: {
        h1: '4–8 recipes from the recipe bank, built-in, and saved recipes that use produce in season this month, from a fixed produce-by-month table for the US (src/domain/seasonal.ts). No AI, no network.',
        h2: 'Recipes you can mostly make from My Food come first, then the most seasonal: each needed in-season ingredient counts, plus seasonal comfort food (soups and stews Nov–Feb, grilling and salads Jun–Aug, holiday baking from Nov 20 through December).',
        h3: 'Collections has a 🍃 Seasonal chip that cuts every set down to seasonal recipes. The recipe page shows a small 🍃 next to in-season ingredients.',
        h4: 'Recipes with an allergen for whoever you\'re cooking for are left out.',
      },
      check: {
        c1: 'In December, Tonight shows "In season now" with winter dishes (soups, squash, kale, citrus) and lists the month\'s produce.',
        c2: 'Add the ingredients of one of them to My Food: it moves to the top with "You can make this now".',
        c3: 'Tap See all: Collections opens with 🍃 Seasonal on. Tap it again to see everything.',
        c4: 'Open a recipe with broccoli or sweet potato: a 🍃 shows next to it.',
      },
    },
    'worth-picking-up': {
      name: 'Worth picking up',
      where: 'Tonight → Worth picking up (only with Shopping: Only what I have)',
      how: {
        h1: 'The one ingredient that would unlock the most recipes, with the recipes it unlocks. "+ List" adds it to the shopping list.',
        h2: 'The best three show first. "Show all by category" lists the rest (up to 30) under My Food sections: Vegetables, Dairy & eggs, Meat & seafood, and so on.',
      },
      check: {
        c1: 'Tap "+ List" on one: it shows on the shopping list with "unlocks N recipes".',
        c2: 'Tap "Show all by category": the ingredients appear under section headings, the best one first.',
      },
    },
    'you-might-like': {
      name: 'You might like',
      where: 'Tonight → You might like',
      how: {
        h1: 'Foods close to ones you like ("shallots, since you like onions"), with the reason.',
        h2: 'After AI ideas, the AI\'s own "try next" picks show here too.',
      },
      check: {
        c1: 'Add "onion" to your likes on Taste. A related food shows here.',
      },
    },
    'cooking-for': {
      name: 'Cooking for',
      where: 'Tonight → Cooking for (in a household, or once you add someone under People without an account)',
      how: {
        h1: 'Everyone avoids every member\'s allergies. Just me avoids only yours. Or pick specific people.',
        h2: 'The "Avoiding: …" line shows which allergies are in effect. It applies to suggestions, AI ideas, Want to cook, and the shopping list.',
      },
      check: {
        c1: 'With a member who lists peanuts, pick Everyone: "Avoiding" includes peanuts.',
      },
      needs: 'A household with more than one member, or a person without an account (Household → People without an account).',
    },
    'people-profiles': {
      name: 'People without an account (kids and picky eaters)',
      where: 'Household → People without an account',
      how: {
        h1: 'Add people without an account, usually kids: name, allergies, foods they don\'t like, portion size (adult, teen, child, small child) and "Prefers mild". Works without signing in; in a household any member can edit them and everyone sees the change.',
        h2: 'They show in Cooking for on Tonight next to members, and in each meal\'s Cook picker on Plan: they can cook too, and your phone gets their reminder. Their allergies are always avoided, on Tonight, the week plan, collections and everywhere else.',
        h3: 'Dislikes and "Prefers mild" only rank recipes lower, with a note like "Sam doesn\'t like mushrooms" or "Spicy: Mia prefers mild", so you can still pick them. Spicy means a spicy tag or a hot ingredient (chili, jalapeño, sriracha…).',
        h4: 'Portion sizes (1, 1.25, 0.6, 0.4 of an adult serving) add up to the servings you need. A recipe opens with a batch size that feeds everyone and says how many leftovers to expect. You and other members set your own portion and spice preference on Taste → Your portion; members\' dislikes come from their Taste tab too.',
      },
      check: {
        c1: 'Add "Sam", child, allergic to peanuts, doesn\'t like mushrooms, prefers mild. On Tonight, Cooking for shows Sam, "Avoiding: peanuts", and "Ranked lower: Sam doesn\'t like mushrooms".',
        c2: 'A recipe with mushrooms shows "Sam doesn\'t like mushrooms" in red. A 2-serving recipe for you plus Sam (1.6 servings) opens at Single batch; make Sam a Teen (2.25 servings) and it opens at Double, with about 1 serving of leftovers.',
      },
      needs: 'To share people and members\' dislikes with the household: migration 0010_household_people.sql. Before it runs, people stay on each device and upload afterwards.',
    },
    'tonight-extras': {
      name: 'Today\'s nutrition, and food stats',
      where: 'Tonight, at the bottom',
      how: {
        h1: '"Today: ≈1,450 kcal · 98 g protein of 130 g" adds up the meals you logged with "I made this" today.',
        h2: '"You\'ve used N of M items before they went bad" links to the Food report.',
      },
      check: {
        c1: 'Make a recipe with "I made this". The Today line appears.',
      },
    },
    'money-saved': {
      name: 'Money saved vs. takeout',
      where: 'Tonight, near the bottom  ·  Food report  ·  Recipe page and My recipes (cost per serving)',
      how: {
        h1: '"Saved ≈$38 this month vs. takeout" compares each meal you logged with "I made this" (one serving each) against a takeout meal, this month and all time. "How this is worked out" explains it.',
        h2: 'Home cost comes from a built-in table of rough US grocery prices (src/domain/cost.ts), with a fallback by food group. No live prices, no paid calls. Every figure is labeled ≈ as an estimate.',
        h3: 'Takeout defaults to ≈$15 a serving (60% of that for no-recipe meals like sandwiches). Copycat recipes use their own "about $N cheaper" figure. Change the takeout price on Taste & settings → Your goal.',
        h4: 'Recipe pages show "≈$2.40 a serving · ≈$9.60 for 4"; My recipes shows the per-serving cost. The Food report adds dollars wasted on tossed food.',
        h5: 'Baking staples are in the table too: flour, sugar, butter, eggs, chocolate chips, cocoa, vanilla, heavy cream, cream cheese, condensed milk and more, priced by the amount ("2¼ cups", "4 (8-oz) packages", "1 cup + 2 tbsp"). Salt and water count as free.',
      },
      check: {
        c1: 'Make a recipe with "I made this". The Money saved card appears on Tonight.',
        c2: 'Change the takeout price on Taste & settings: the figure changes.',
        c3: 'Mark an item Tossed: the Food report shows a "wasted" dollar figure.',
        c4: 'Open Chocolate chip cookies: about $0.20 a cookie. Open Original cheesecake (Cheesecake Factory-style): about $1.50 a slice.',
      },
    },
    'budget-mode': {
      name: 'Budget mode',
      where: 'Taste & settings → Budget mode  ·  Tonight and My recipes ("💵 Cheap eats")  ·  Week plan and Shopping list (budget bar)',
      how: {
        h1: 'Off by default. Turn it on, and optionally pick a weekly grocery budget ($50–$200). Saved in the profile on this device only; nothing goes to Supabase.',
        h2: 'Suggestions and the week plan rank cheaper dinners higher. Only what you would still have to buy counts, so recipes that use up your fridge count as cheaper (src/domain/budget.ts, on top of the price table in cost.ts). The boost is capped, so food about to expire still comes first.',
        h3: '"💵 Cheap eats" on Tonight and My recipes sorts by cost per serving, low to high (what you would spend first, then the full cost).',
        h4: 'Recipe cards show "about $2.40/serving (est.)". The week plan\'s "To buy this week" and the shopping list show "About $32 of $75 this week (est.)" with a calm bar: a typical pack of each item, counted once. Going over turns the bar amber, with no warnings.',
        h5: 'With receipts scanned this week (since Sunday), the bar starts from what you really spent: "Spent $62 of $75 this week · about $18 more on the list". The darker part is spent, the lighter part still to buy.',
      },
      check: {
        c1: 'Taste & settings → Budget mode → On, then pick $75.',
        c2: 'Tonight: cards show "about $X/serving (est.)", and the 💵 Cheap eats chip puts the cheapest first.',
        c3: 'Week plan and Shopping list: the "About $X of $75 this week (est.)" bar appears. Turn Budget mode off: it goes away.',
        c4: 'Scan a receipt (or type a price on the Spending page). The bar now reads "Spent $X of $75 this week".',
      },
    },
    'recipe-page': {
      name: 'Recipe page',
      where: 'Tap any recipe',
      how: {
        h1: 'Lighter / Classic / Hearty versions with calories per serving. Lighter swaps ingredients (beef → turkey, cream → Greek yogurt) and adds vegetables; Hearty doubles the protein. It never adds an allergen or sends you shopping for a swap. Your goal (Taste) picks the default.',
        h2: 'Per serving: calories, protein, carbs, fat. Recipe-bank dishes have real nutrition; the rest are rough estimates.',
        h3: 'Batch size or servings scale the amounts, shown in US or metric units (see "US or metric units"). Ingredients show what you have and what you need; "Add N missing to shopping list".',
        h4: 'Links back to the website or video it came from.',
      },
      check: {
        c1: 'Open a recipe and switch to Lighter: the ingredients and calories change.',
        c2: 'Tap "Add N missing to shopping list": they show on the list.',
      },
    },
    'i-made-this': {
      name: 'I made this, and ratings',
      where: 'Recipe page → I made this',
      how: {
        h1: 'Shows what it will take out of My Food (and how much) before you confirm. Then asks about leftovers.',
        h2: 'Rate it 1–5 stars. Ratings shape what gets suggested; 4–5 stars put it under Favorites.',
        h3: 'The meal counts toward today\'s nutrition on Tonight.',
      },
      check: {
        c1: 'Tap "I made this" → Confirm. The ingredients leave My Food.',
        c2: 'Give it 5 stars: it shows under Favorites in My recipes.',
      },
    },
    'cook-mode': {
      name: 'Cook mode',
      where: 'Recipe page → Start cooking',
      how: {
        h1: 'Full screen, one step at a time in big text, with Back and Next (or swipe on a phone) and "Step 3 of 7".',
        h2: 'First an ingredient checklist to tick off, with amounts for the batch size you picked and any swaps you chose.',
        h3: 'Steps that mention a time ("simmer 10 minutes", "bake 25–30 min") get a tap-to-start timer. A range counts the shorter time. Several timers can run at once in the bar at the top; when one ends the phone vibrates (the browser beeps) and a banner shows.',
        h4: 'The screen stays awake while cook mode is open, where the device or browser allows it.',
        h5: 'The last step ends with "I made this", which goes back to the recipe page\'s I-made-this flow (My Food, leftovers, rating).',
        h6: 'Quick ideas and recipes without steps show the ingredients and one "Put it together" step.',
      },
      check: {
        c1: 'Open a recipe, set a 2x batch, tap "Start cooking": the checklist shows doubled amounts.',
        c2: 'Go to a step with a time, start its timer: it counts down in the bar. Start a second one: both run.',
        c3: 'On the last step tap "I made this": you\'re back on the recipe page with "Update your food?" open.',
      },
    },
    'units-scaling': {
      name: 'US or metric units, and any number of servings',
      where: 'Recipe page → Batch size and Servings; Taste & settings → Units',
      how: {
        h1: 'Units: US (cups, oz, lb, °F) or Metric (g, ml, °C). Until you pick one it follows the phone or browser region: US (and Liberia, Myanmar) get US units, everywhere else metric. Saved with your profile on this device.',
        h2: 'The recipe page and cook mode show ingredient amounts and step text in your units. Volumes convert to volumes and weights to weights. Cups become grams only for foods with a steady weight per cup (flour, sugars, butter, uncooked rice, oats, cocoa, honey, cheese and a few more, in src/domain/units.ts); anything else stays a volume. Teaspoons and tablespoons stay spoons up to a quarter cup.',
        h3: 'Oven temperatures in steps convert: "350°F" → "175°C" (nearest 5 °C), "200°C" → "400°F" (nearest 25 °F). Food temperatures ("165°F inside") convert to the degree.',
        h4: 'Servings: the batch stepper still does 2x, 3x...; next to it a servings stepper picks any number (1 to 48), including fewer than the recipe makes. Amounts round to things you can measure: ¼, ⅓, ½ cups, half tablespoons, whole eggs, cloves and slices, 5 or 10 g steps. "To taste", "a handful" and the like stay as written.',
        h5: 'Display only: the saved recipe never changes, and matching recipes against My Food uses the original ingredients. "I made this" takes servings ÷ recipe servings times the usual amount out of My Food.',
        h6: 'Bakes: at another size, the steps card and cook mode say which pan to use and how the time changes, from the pan in the recipe\'s steps (src/domain/pans.ts). Brownies doubled go from an 8x8 into a 9x13 at about the usual time; a loaf doubled is two loaves; muffins count cups and tins; cookies bake in more rounds; layer cakes stay in layers; pies only multiply. Eggs in a bake keep the half (1½ eggs) with a note on measuring half an egg.',
        h7: 'Bake by weight: under Units, "Bake by weight (grams)", or the "⚖️ Grams for baking" switch on any bake or dessert. Its ingredients, steps and cook mode then show grams for flour, sugars, butter, cocoa, oats, nuts, chocolate and other foods with a steady weight per cup (from King Arthur\'s weight chart), and every oz or lb. Liquids, eggs and teaspoons stay as they are; savory recipes don\'t change.',
      },
      check: {
        c1: 'Taste & settings → Units → Metric. Open a recipe with cups of flour or sugar: they show in grams, milk in ml. A step with "350°F" says "175°C".',
        c2: 'Switch back to US: the recipe reads exactly as written.',
        c3: 'On a 4-serving recipe tap the Servings + twice (6 servings): 2 eggs become 3, ⅓ cup becomes ½ cup. Tap "Start cooking": the checklist matches.',
        c4: 'Tap Servings − down to 1: amounts shrink and round (¼ tsp, 1 egg), and "to taste" stays.',
        c5: 'Open Fudgy cocoa brownies and set a 2x batch: above the steps, "Pan: use a 9x13-inch pan instead of an 8x8-inch pan." Open banana bread and halve the servings: two mini loaf pans, start checking at about half the time, and ½ egg with how to measure it.',
        c6: 'On Fudgy cocoa brownies tap "⚖️ Grams for baking": butter shows 115 g, sugar 200 g, cocoa 28 g, flour 63 g; the eggs, vanilla and teaspoons don\'t change. Tap "Start cooking": the checklist shows the same grams.',
      },
    },
    'dark-mode': {
      name: 'Dark mode',
      where: 'Taste & settings → Appearance',
      how: {
        h1: 'System (the default) follows the phone or browser setting, and changes with it, even while the app is open. Light and Dark always use that look.',
        h2: 'Saved with your profile on this device only; it isn\'t shared with your household. On the web the choice is also remembered by the browser, so the page opens in the right colors before your data loads.',
        h3: 'Every screen, the tab bar and headers, the desktop sidebar, pop-ups, cook mode and the invite page use the same colors (src/components/theme.ts). Text meets WCAG AA contrast in both looks (checked by __tests__/theme.test.ts).',
        h4: 'The public recipe page you share (/r/…) follows the visitor\'s browser setting.',
      },
      check: {
        c1: 'Taste & settings → Appearance → Dark: the whole app turns dark at once, with no reload. Tonight, My Food, the List, Plan, a recipe and cook mode all read clearly.',
        c2: 'Tap Light: back to the light look. Tap System, then switch your phone or computer to dark mode: the app follows.',
        c3: 'With Dark picked, reload the web page: it opens dark, with no white flash.',
      },
    },
    'high-protein': {
      name: 'High protein',
      where: 'Taste & settings → Protein first  ·  a recipe\'s versions',
      how: {
        h1: 'High protein means 30 g or more a serving (25 g at breakfast), from the recipe\'s own nutrition or else the estimate from its ingredient amounts.',
        h2: 'Protein first (off by default) puts high-protein dishes first on Tonight, the week plan and meal prep, without hiding anything, and recipes open on their high-protein version.',
        h3: 'The "High protein · 38 g" chip under a recipe\'s versions is a rule-based version, free: more of the dish\'s own protein, protein swaps and add-ins, never an allergen or a dislike.',
        h4: '"High-protein version with AI" (paid plan by default) has Claude rewrite a main dish under the bar to reach it, saves the new recipe to your recipes, bookmarked, and opens it.',
      },
      check: {
        c1: 'Turn on Protein first. Tonight shows "38 g protein" on cards and puts high-protein dishes first.',
        c2: 'Open a pasta or rice dish under 30 g. With the paid plan, tap "High-protein version with AI": a new recipe opens with about 30 g or more a serving and a note on what changed. On the free plan the button is a lock.',
      },
      needs: '{ai}',
    },
    'baby-friendly': {
      name: 'Baby-friendly',
      where: 'Tonight and Week plan → Kind of recipe → Baby-friendly  ·  Collections → Baby-friendly  ·  a recipe → Baby-friendly note',
      how: {
        h1: 'Dishes a family can share with a baby 6 months or older who already eats solids. One set of rules for babies and toddlers: the strictest, so it covers both (src/domain/baby.ts).',
        h2: 'Never: honey, hot chili or hot sauce, alcohol or caffeine, whole nuts, popcorn and other choking hazards, raw fish or raw-egg sauces, fish high in mercury, desserts, more than a teaspoon a serving of sugar or salty sauce, salty processed meat, or a salad of raw leaves. Mild spices are fine.',
        h3: 'Small changes are fine and show as tips in the recipe\'s Baby-friendly note: set the baby\'s portion aside before salting, leave off the chili flakes, quarter the grapes, shred the chicken. The note lists common allergens (egg, dairy, peanut…) instead of ruling them out.',
        h4: 'Search finds it too ("baby", "toddler", "baby-led weaning", "bebé"), and the Baby-friendly collection puts the simplest dishes first.',
        h5: 'Recipe-bank dishes can also carry a one-time review by Claude: its "no" takes the label off, its "yes" still has to pass the rules, and it can add tips. Your own recipes and AI ideas are checked by the rules alone; editing a recipe drops its review.',
      },
      check: {
        c1: 'On Tonight, pick Baby-friendly under Kind of recipe: no honey, spicy or dessert recipes show.',
        c2: 'Open one of them: the Baby-friendly note shows under the ingredients. Tap "Show tips for the baby" for the tips and the allergens.',
        c3: 'In Collections, search "toddler": the Baby-friendly set and its recipes come up.',
      },
    },
    'ingredient-swaps': {
      name: 'Ingredient swaps',
      where: 'Recipe page → Ingredients (under anything you need)',
      how: {
        h1: 'For a missing ingredient, suggests a swap made from food you already have, e.g. "Out of buttermilk? Use milk + lemon (you have both)", with a ratio and a tip. Over 70 common swaps (src/domain/swaps.ts).',
        h2: 'Only swaps whose foods are all in My Food or your staples. Never one with an allergen for whoever you\'re cooking for, or something you dislike. When none fit, it says what you could buy to swap in.',
        h3: 'Tap a swap to use it: the ingredient counts as covered for "Add missing to shopping list" and cook mode, and "I made this" takes the swap\'s foods out of My Food instead. Swaps last for this visit only.',
      },
      check: {
        c1: 'Have milk and a lemon, no buttermilk. Open a recipe with buttermilk: tap the swap. It shows "swapped" and isn\'t added by "Add missing".',
        c2: 'Set a dairy allergy: the milk swap no longer shows.',
        c3: 'Tap "I made this": milk and lemon are in the list of changes.',
      },
    },
    'my-recipes': {
      name: 'My recipes',
      where: 'Taste & settings → My recipes (sidebar: My recipes)',
      how: {
        h1: '🔖 Want to cook: your bookmarks. Each says what it still needs ("Ready now", "Need 2: bread, cheese"); ones you can make come first. Anything with an allergen for whoever you\'re cooking for is flagged and sorted last. ✕ removes it.',
        h2: '♥ Liked feeds your taste profile. Favorites are 4–5 stars. Saved holds recipes you added, imported, or saved from AI. Also rated holds the rest.',
        h3: 'Bookmarks don\'t change suggestions; likes and ratings do. Tonight shows up to three bookmarks you can make now or with one more thing.',
      },
      check: {
        c1: 'Tap Bookmark on a recipe. It shows under Want to cook, with what it needs.',
      },
    },
    'recipe-search': {
      name: 'Recipe search and "Made with" filter',
      where: 'Collections → search box at the top; Tonight and Week plan → Search recipes; "Made with…" on Collections, Tonight and Week plan',
      how: {
        h1: 'One search box finds collections and recipes by name, ingredient, cuisine, tag and gear: "chicken", "italian", "no cook", "microwave", "air fryer", "food processor". Brand names work: Vitamix, Blendtec and "high-speed" mean the high-speed blender; Creami the Ninja Creami; Instant Pot the pressure cooker; Crock-Pot the slow cooker; Blackstone the flat-top griddle; KitchenAid the stand mixer (src/domain/search.ts).',
        h2: 'It runs on this device over the recipes already downloaded: no server, works offline, with a short pause while you type, a clear (✕) button and a "Nothing matches" message.',
        h3: '"Made with" filters by appliance, each with its count ("Ninja Creami · 15"), most first. Picking several means any of them. On Collections it combines with search and the No-cook / No-bake / Microwave chips; on Tonight and Week plan it sits next to "Kind of recipe". It opens as a dialog in the middle of the screen. On Tonight it only counts tonight\'s ideas, so its dialog also links to every recipe by appliance on Collections.',
        h4: 'Picking an appliance you haven\'t marked in My kitchen gear wins over "Only recipes I have the gear for": those recipes show, with a note saying so.',
        h5: 'Collections also gets a set per appliance with 8+ recipes: Air fryer, Instant Pot, Slow cooker, Vitamix & high-speed blender, Ninja Creami, Food processor, Sous vide, Flat-top griddle, Waffle iron, Stand mixer, Smoker and more. Never for pans or bakeware.',
        h6: 'Search recipes on Tonight and Week plan has its own "Browse by appliance" picker: every recipe made with that appliance, whatever tonight\'s filters say or what you have. The top 5 show, with a link to all of them on Collections.',
      },
      check: {
        c1: 'Open Collections and type "vitamix", then "creami", then "no cook": each shows the matching collection and recipes. Type "zzz": "Nothing matches" with a button to clear.',
        c2: 'On Collections pick Ninja Creami under Made with, then tap No-cook: the list narrows to both.',
        c3: 'On Tonight, with "Only recipes I have the gear for" on, tap "Made with…" and pick a tool you don\'t own: its recipes show, with a note.',
        c4: 'On Tonight, under Search recipes → Browse by appliance, pick Ninja Creami with the search box empty: Creami recipes show even if none fit tonight\'s filters, with "See all … in Collections".',
      },
    },
    'simple-meals': {
      name: 'Simple meals',
      where: 'Tonight → Simple meals, or Collections → Simple meals (sidebar: Simple meals)',
      how: {
        h1: 'Every recipe made from only 2, 3 or 4 ingredients, including the recipe bank\'s set written for this. Salt, black pepper, plain cooking oil and water are free; everything else counts, butter, sugar, flour, soy sauce and spices included. Optional garnishes don\'t count (src/domain/simpleMeals.ts).',
        h2: 'Filter by number of ingredients (Any, 2, 3, 4; a 1-ingredient dish goes with the 2s) and kind of dish (Breakfast, Lunch & dinner, Snacks & sides, Sweets), each with its count. The filters stay in the address, so Back from a recipe keeps them.',
        h3: '"You can make now" uses My Food, with your staples counted as had. "Worth picking up" names the one thing that finishes the most meals you\'re one thing away from. "+ List" adds what a meal is missing.',
        h4: 'Ingredients name the kind of product, with a brand as a tip: "garlic and herb cheese spread (e.g. Boursin)". Brand names and other spellings in My Food match too: Boursin, SPAM, Nutella, scallions for green onion, za\'atar.',
        h5: 'Allergens that packaged foods hide (pesto, curry roux, chili crisp, tsuyu, kimchi…) count for the allergy filter everywhere. Meals with an allergen for whoever you\'re cooking for are left out.',
        h6: 'The recipe page of any 2-4 ingredient dish says "3 ingredients + salt, pepper and oil" and links back here.',
      },
      check: {
        c1: 'Open Simple meals and tap 2: only 2-ingredient dishes show, and the kind chips count 2-ingredient dishes.',
        c2: 'With eggs in My Food, egg dishes that need one more thing show under "One thing away"; "+ List" puts that thing on the shopping list.',
        c3: 'Add a tree-nut allergy in Taste: dishes with pesto disappear.',
        c4: 'Open a 3-ingredient dish: under Ingredients it says "3 ingredients + …", and "More simple meals ›" opens this screen on 3.',
      },
    },
    collections: {
      name: 'Collections',
      where: 'Sidebar → Collections (phone: Taste & settings → Collections, or My recipes → Browse collections)',
      how: {
        h1: 'Recipe-bank dishes, built-in recipes, and your saved recipes grouped into sets: Weeknight in 20, One-pot & sheet-pan, High-protein, Vegetarian, Baby-friendly, Breakfast & brunch, Comfort food, Under 500 calories, No-cook, No-bake desserts, Microwave meals, and each cuisine with at least 12 dishes.',
        h2: 'No-cook, No-bake desserts and Microwave meals go by the bank recipe\'s tags (no-cook, no-bake, microwave), then the title ("No-Cook …", "No-Bake …", "Microwave …", "Mug …"). A recipe that only says "microwave to reheat" isn\'t a microwave meal. The same three are chips under "Kind of recipe" on Tonight and Week plan.',
        h3: 'Every set is a rule over the recipe\'s own fields (minutes, tags, cuisine, nutrition, ingredients), not a hand-picked list, so new bank recipes land in the right sets by themselves (src/domain/collections.ts). Sets with fewer than 8 recipes are skipped.',
        h4: '"Uses what\'s expiring" shows up when at least 3 recipes use food from My Food that expires soon. "New this week" lists bank recipes added or changed in the last 7 days, but is skipped when that\'s most of the bank (right after a first download).',
        h5: 'Each set says how many you can make now from My Food. Order by "Can make now" to put those first; "See all" opens the full list with more sorts.',
        h6: 'Recipes with an allergen for whoever you\'re cooking for are left out of every set, as on Tonight.',
        h7: 'Your collections come first: "New collection" makes one with a name, an icon and a note. Add any recipe to it with "Add recipes" (search, Want to cook, your recipes, or any other collection) or "Add to collection" on a recipe; "Write a recipe" adds one you write (or the AI writes); "Ideas with AI" suggests new dishes that fit it. Rename or delete yours any time; the ready-made sets can\'t be changed. One with an allergen stays in yours, last, and says so. Yours are kept on this device.',
      },
      check: {
        c1: 'Open Collections: Weeknight in 20, High-protein, Italian, and others show, each with "N you can make now".',
        c2: 'Add spaghetti and parmesan to My Food: the count goes up on sets with pasta, and "Can make now" puts those first.',
        c3: 'Add a peanut allergy in Taste: peanut recipes disappear from every set.',
        c4: 'Tap "New collection", name it, add two recipes from Weeknight in 20, then open a recipe and tap "Add to collection": it shows "In 1 collection". Delete the collection: the recipes are still there.',
      },
    },
    'add-recipe': {
      name: 'Add a recipe or idea',
      where: 'My recipes → + Add a recipe or idea',
      how: {
        h1: 'Only a name is needed ("avocado toast with pickled onions"). Ingredients, steps, minutes, and servings are optional.',
        h2: '"Write the full recipe with AI" fills in the rest from the name and what you know.',
        h3: 'Save to Want to cook and/or Liked. Your own recipes can be edited or deleted from their page.',
      },
      check: {
        c1: 'Add "avocado toast" with no steps. It saves; its page offers "Write the full recipe with AI".',
      },
      needs: 'Writing it with AI needs {ai}',
    },
    'recipe-bank': {
      name: 'Recipe bank',
      where: 'Behind the scenes (Supabase recipe_bank)',
      how: {
        h1: 'Ready-made recipes stored in Supabase. Every phone downloads them, so they\'re instant, free, and work offline. Checked at start and when the app comes back, at most every 6 hours, signed in or not.',
        h2: 'Only published recipes reach phones. Retired ones are removed. Quick and high-protein versions are linked to their main dish and swapped in by the filters.',
        h3: 'Filled with scripts/recipe-bank (see its README) and by AI ideas saved as drafts.',
      },
      check: {
        c1: 'In Supabase, count rows: select status, count(*) from recipe_bank group by status.',
        c2: 'On Tonight, pick 15 min and High protein: bank dishes appear in their quick or high-protein versions.',
      },
      needs: 'Migration 0007_recipe_bank.sql, and published recipes.',
    },
    'share-recipe': {
      name: 'Share a recipe (public recipe pages)',
      where: 'Any recipe → ↗ Share',
      how: {
        h1: 'Recipe bank dishes share a link to their public page, /r/<id>: title, time, servings, ingredients, steps, and a "Get Already Dinner · Open this recipe" button. It opens fast without loading the app, and search engines can read it (sitemap.xml lists every published recipe).',
        h2: 'Phones open the share menu. On the web, the browser\'s share menu where there is one, otherwise the link is copied.',
        h3: 'Your own recipes and AI ideas live only on this device, so they\'re shared as text (ingredients with amounts, steps, the original link) with a link to Already Dinner. Personal notes stay private. Nothing is uploaded.',
        h4: 'Pages are made by netlify/functions/share.mts from published recipe_bank rows, read with the public anon key. Cached for a day by Netlify; a new deploy refreshes them.',
      },
      check: {
        c1: 'Open a bank recipe and tap ↗ Share. On a laptop browser the link is copied (or the share menu opens). Paste it in a new tab: the recipe page loads, and its button opens the recipe in the app.',
        c2: 'Open /r/not-a-recipe: a "Recipe not found" page (404).',
        c3: 'Open /sitemap.xml and /robots.txt.',
        c4: 'Share one of your own recipes: the share menu (or clipboard) gets the recipe as text.',
      },
      needs: 'Public pages need SUPABASE_URL and SUPABASE_ANON_KEY on Netlify (Functions scope), and published recipes. Phones link to EXPO_PUBLIC_SITE_URL (default https://alreadydinner.com). The live site must be public: while Netlify Visitor access (team login) covers production, anyone outside your Netlify team, and search engines, get a login page instead of the recipe.',
    },
    copycats: {
      name: 'Restaurant and bakery copycats',
      where: 'Taste & settings → Favorite restaurants & bakeries',
      how: {
        h1: 'Built-in cheaper homemade versions of dishes from Chipotle, Panera, Chick-fil-A, Taco Bell, Panda Express, and Starbucks.',
        h2: "Coffee-shop and bakery treats too: Starbucks lemon and pumpkin loaves, Panera blueberry muffins, Cinnabon rolls, Crumbl cookies, Magnolia Bakery banana pudding, Cheesecake Factory cheesecake, and Auntie Anne's pretzels. All of them are in the Copycats collection.",
        h3: 'Places in your favorites rank higher and show the savings per serving against their price. For a bakery, "Get copycat ideas" asks the AI for desserts; for other restaurants, the AI makes home versions of their menu.',
      },
      check: {
        c1: 'Add Chipotle to favorites. A Chipotle-style recipe shows on Tonight (if you have its foods) with savings.',
        c2: 'Add Cinnabon. At Dessert on Tonight, the Cinnabon-style rolls show "saves about $4/serving" (if you have their foods).',
      },
    },
    drinks: {
      name: 'Drinks',
      where: 'Taste & settings → Drinks (off by default); then Tonight → Drinks (sidebar: Drinks)',
      how: {
        h1: 'Off unless you turn it on, and kept on this device only. The phone app has zero-proof drinks only. On the web, "All drinks" adds about 50 classic cocktails after asking your age (21 or older in the US, the legal drinking age elsewhere).',
        h2: 'Drinks never show up in Tonight\'s suggestions, the week plan, search or collections. Spirits, wine and beer go in a Bar section of My Food, and restock never suggests them.',
        h3: 'The Drinks screen lists what you can make now, what\'s one thing away, and the one thing to buy that opens up the most drinks (never alcohol). It knows brands ("Cointreau" is orange liqueur), mixers that are the same thing (club soda, seltzer) and what you can make (simple syrup from sugar, lime juice from limes).',
        h4: 'A drink\'s page shows bar measures (oz, or ml at 30 ml to the ounce), the glass and the garnish, and, for a cocktail, about how many US standard drinks it is. A drink only counts as zero-proof when nothing in it is alcohol: no bitters, no "non-alcoholic" beer or wine, no cocktail name.',
      },
      check: {
        c1: 'Turn on Drinks in Taste & settings: Drinks shows on Tonight. Add limes, sugar, mint and soda water to My Food: Lime & mint fizz is under Make now.',
        c2: 'On the web, choose All drinks and answer the age question: cocktails show, each with a link to its zero-proof version. In the phone app the setting offers only Off and Zero-proof drinks.',
      },
    },
    'week-plan': {
      name: 'Week plan',
      where: 'Plan tab (sidebar: Week plan)',
      how: {
        h1: 'A dinner for each of the next 7 nights from what you have, using what expires first.',
        h2: 'Choose how much you\'re willing to buy per dinner, a weeknight time limit, and the kinds of dinners. Only dinners are planned: no breakfast dishes, sides or desserts. Turn on "Breakfast for dinner" for one breakfast night a week.',
        h3: 'Swap a night, take a night off, or re-plan. "To buy this week" adds everything to the shopping list. "Won\'t get used in time" lists food the plan doesn\'t use before it expires.',
        h4: 'Dinners stay put; what you need and what\'s expiring update as your food changes.',
        h5: 'Meals: Breakfast · Lunch · Dinner. Dinner only is the default; turn on Breakfast or Lunch (or turn Dinner off) and each day plans those too, breakfast first, so the same eggs aren\'t counted twice. Breakfasts take up to 25 minutes and lunches up to 30. High protein, vegetarian and light apply to every meal; the other kinds, "Made with" and "Breakfast for dinner" to dinner. Each meal can be swapped, skipped and given a cook. "Leftovers for lunch" cooks dinner double and makes the next day\'s lunch its leftovers (not salads, sandwiches or tacos, which don\'t keep).',
      },
      check: {
        c1: 'Tap "Plan my week": 7 nights appear. Tap Swap on one: it changes.',
        c2: 'Turn on "Breakfast for dinner": one night shows "🍳 Breakfast for dinner".',
        c3: 'Turn on Breakfast and Lunch: each day shows a breakfast, a lunch and a dinner, and "To buy this week" covers them all.',
        c4: 'Turn on "Leftovers for lunch": lunches show "Leftovers: …" from the night before, and those dinners say to cook a double batch.',
      },
    },
    'meal-prep': {
      name: 'Meal prep',
      where: 'Tonight → Meal prep (sidebar: Meal prep)',
      how: {
        h1: 'Choose 2–5 dishes, how much you\'d buy per dish, and the batch size.',
        h2: 'Picks dishes with different proteins that use up expiring food, without counting the same food twice.',
        h3: 'Shows total servings, a game plan (longest dish first), and a combined shopping list.',
        h4: '"🧁 Make-ahead treat" adds one dessert or sweet bake that lasts as long as the prep (cookies, brownies, banana bread, bars), from what the dishes leave. Muffins and cakes come with "Freeze half on prep day". Swap offers another.',
      },
      check: {
        c1: 'Pick 3 dishes, "Up to 2". Three different dishes and a game plan appear.',
        c2: 'Turn on "🧁 Make-ahead treat". A treat card says how long it keeps, and its ingredients join "To buy".',
      },
    },
    trip: {
      name: 'Going away (Trip mode)',
      where: 'Tonight → Going away? (sidebar: Going away; My food → "Going away? Plan your food")',
      how: {
        h1: 'Pick the day you leave (a chip for the next week, or any day in the calendar) and the day you\'re back, or the number of nights.',
        h2: 'Food in the fridge or pantry that won\'t last until the day after you\'re back is sorted: cooked before you go, Freeze it, Cook it then freeze, Give it away, or Past its date. The freezer is left alone.',
        h3: 'Dinners before you go use the food that won\'t last first. Freeze it shows how to freeze each food (blanch, slice, portion), with Freeze it and Freeze all buttons. Recipes, on any food to freeze, cook or give away, opens recipes that use it.',
        h4: '"Save my trip" keeps it, and Tonight shows the trip and how many foods need something done until you\'re back.',
      },
      check: {
        c1: 'Add chicken, lettuce and mushrooms dated in 2 days. Pick Today, 5 nights: chicken is under Freeze it, lettuce under Give it away, mushrooms under Cook it, then freeze.',
        c2: 'Tap Freeze it on the chicken: it moves to the freezer with a new date and leaves the list.',
        c3: 'Pick a day three days ahead and tap "Save my trip". Tonight shows the trip card.',
      },
    },
    'shopping-list': {
      name: 'Shopping list',
      where: 'List tab (sidebar: Shopping list)',
      how: {
        h1: 'Add items by typing, or from recipes, Worth picking up, the week plan, meal prep, store meals, and the Food report.',
        h2: 'Suggestions explain themselves: foods you regularly use and are out of, ingredients that unlock recipes, new foods you\'d likely enjoy. Allergens are never suggested. "Show all by category" opens the full list, grouped like My Food.',
        h3: 'Tick items off at the store, then "Home from the store: add to My Food" moves them into your food.',
        h4: 'Items from store meals are grouped under their store, then "Anywhere". "Send to… → Share…" sends it by text or email.',
      },
      check: {
        c1: 'Add "eggs, limes", tick both, tap "Home from the store". They show in My Food.',
      },
    },
    restock: {
      name: 'Running low soon (restock predictions)',
      where: 'List tab → Running low soon',
      how: {
        h1: 'Learns how often you buy each food from the history on this device: the days things were added to My Food (kept locally even after they\'re removed), or, failing that, the days they were used up.',
        h2: 'The interval is the median gap between purchases. It needs at least 3 different days; gaps far from the usual one (a trip away, stocking up) are ignored. Each suggestion shows high, medium or low confidence.',
        h3: '"Milk: you usually buy it every 6 days; last bought 5 days ago" shows a day or two before it\'s due. "+ Add" puts it on the list, "Dismiss" hides it until you next buy it, "Never for this item" hides it for good (undo under "Show never-suggest list").',
        h4: 'Never suggests something already on the list, in good supply in My Food (anything but "a little" left), an allergen, or a leftover. Not bought for three of its intervals: treated as no longer bought.',
        h5: '"Add these to the list automatically" (off by default) adds each due food once per purchase cycle.',
        h6: 'Works offline. With household sync on it uses the shared food history this device already has; nothing new is synced.',
      },
      check: {
        c1: 'Add "milk" in My Food three times with bought dates 6 days apart, the last 5 days ago, then use it up. The List tab shows "Running low soon: Milk".',
        c2: 'Tap Dismiss: it goes away. Turn on "Add automatically": due foods appear on the list.',
      },
    },
    'send-to-delivery': {
      name: 'Send the list to Instacart or Walmart',
      where: 'List tab → To buy → Send to…',
      how: {
        h1: 'Sends only unchecked items, leaves out staples you always have (Taste → Staples), and keeps an amount at the start of a name ("2 lb ground beef").',
        h2: 'Instacart: with INSTACART_API_KEY on the server, "Shop on Instacart" makes one shoppable list page where you pick a store and add everything to the cart. Without it, the list is copied and Instacart opens so you can paste it.',
        h3: 'Walmart: a search link per item (walmart.com/search). With the three EXPO_PUBLIC_WALMART_AFFILIATE_* ids set, the links go through your Walmart affiliate link.',
        h4: '"Copy list" and "Share…" always work.',
      },
      check: {
        c1: 'Add "milk, eggs, salt" (salt is a staple), tap Send to…: it says 2 items to send and 1 staple left out.',
        c2: 'Tap "Walmart: search each item", then "Search Walmart for milk": Walmart\'s milk search opens.',
        c3: 'Without the key, tap "Instacart: copy list & open": Instacart opens and the list is on the clipboard.',
      },
      needs: 'Nothing for links, copy and share. The Instacart list page needs INSTACART_API_KEY in Netlify (see the README, "Send the list to a delivery service").',
    },
    'gear-wishlist': {
      name: 'Gear wishlist (Kitchen gear on the List)',
      where: 'Bottom of a recipe → ☆ Save for later; Taste & settings → My kitchen gear → Want this; List → Kitchen gear',
      how: {
        h1: 'Under "Need a …?" at the bottom of a recipe, ☆ Save for later puts that tool on your gear wishlist, remembering the recipe. In My kitchen gear, switch to "Want this" and tap tools you don\'t have.',
        h2: 'The List tab shows them in their own Kitchen gear section, separate from groceries: never in the store groups, the copy/share text, or Send to…. Each shows the recipes that wanted it, View on Amazon / or Walmart (US only, rel="sponsored", the disclosure once), Got it ✓ and remove.',
        h3: 'Got it ✓ takes it off the wishlist and adds it to My kitchen gear, so those recipes stop showing "needs: …".',
        h4: 'Saved in the profile on this device only. It isn\'t part of the household\'s shared list and nothing goes to a server. No badges or pop-ups.',
      },
      check: {
        c1: 'Open an air fryer recipe (gear not marked), tap ☆ Save for later: it turns to ★ Saved.',
        c2: 'Open the List: Kitchen gear shows Air fryer, "Wanted for:" the recipe, and the store links.',
        c3: 'Tap Got it ✓: it leaves the list, and Taste & settings → My kitchen gear shows ✓ Air fryer.',
      },
    },
    'kitchen-basics': {
      name: 'Kitchen basics (starter kit)',
      where: 'Taste & settings → My kitchen gear → Kitchen basics',
      how: {
        h1: 'The everyday things every kitchen needs, in groups: cookware, knives, prep, utensils, straining and baking, storage. One hand-picked, well-reviewed, mid-priced Amazon product each (src/domain/equipment.ts, BASIC_GEAR; the kit is src/domain/kitchenBasics.ts). For a first kitchen or a gift.',
        h2: 'Each item has View on Amazon / or Walmart (US only, rel="sponsored", the disclosure once) and ☆ Save for later (List → Kitchen gear). The cookware set and the knife block set are marked "All at once".',
        h3: 'A few special tools are part of the kit too (sheet pan, 9x13 baking dish, cast iron skillet, Dutch oven, kitchen scale, meat thermometer); if they\'re ticked in My kitchen gear they show ✓ In your gear.',
        h4: 'Basics are never read from recipes: no "Need a whisk?", no "needs" tag, not in the gear filter, search or collections. Got it ✓ on a saved basic only takes it off the wishlist.',
      },
      check: {
        c1: 'Open Taste & settings → My kitchen gear → Kitchen basics: six groups show, each item with store links.',
        c2: 'Tap View on Amazon next to Whisk: the OXO balloon whisk product page opens (with tag= when EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG is set).',
        c3: 'Tap ☆ Save for later on Knife block set, open the List: Kitchen gear shows it. Got it ✓ takes it off, and My kitchen gear is unchanged.',
      },
      needs: 'Nothing. Optional tracking ids, as for the other gear links.',
    },
    'kitchen-gear': {
      name: 'Kitchen gear filter and "get the gear" links',
      where: 'Taste & settings → My kitchen gear (and the first step of the setup); Tonight → "Only recipes I have the gear for"; bottom of a recipe',
      how: {
        h1: 'Tick the special tools you have (air fryer, slow cooker, Dutch oven, Vitamix, Ninja Creami, smoker, flat-top griddle, pizza oven...). Saved on this device only. Pots, pans, knives, the oven and the stovetop always count.',
        h2: 'Each recipe\'s gear is read from its title, steps and notes (src/domain/equipment.ts). "A skillet or wok" doesn\'t need a wok; "no skewers needed" and "(cast iron is best)" don\'t count. "High-speed blender" or "Vitamix" wins over a plain blender; "smoked paprika" is never a smoker.',
        h3: 'Once your gear is set, Tonight shows only recipes you have the gear for (a chip turns it off), and recipes that need something else get a "needs: …" tag.',
        h4: 'At the bottom of a recipe that needs gear you haven\'t marked: "Need a …?" with View on Amazon and "or Walmart", and the Amazon Associates disclosure. US only, every plan, no pop-ups. Hand-picked products when an ASIN or Walmart item id is filled in, a store search otherwise.',
      },
      check: {
        c1: 'Open Taste & settings → My kitchen gear and tap "keep these". On Tonight, the "Only recipes I have the gear for" chip appears and is on.',
        c2: 'Open a recipe with "9x13-inch baking dish" in its steps (e.g. stuffed shells), untick 9x13 baking dish: the recipe shows "Need a 9x13 baking dish?" at the bottom; tick it again and the section goes away.',
        c3: 'Tap View on Amazon: an Amazon search for the tool opens (with tag= when EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG is set).',
      },
      needs: 'Nothing. Optional tracking ids: EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG and the EXPO_PUBLIC_WALMART_AFFILIATE_* ids (README, "Kitchen gear and affiliate links").',
    },
    'store-meals': {
      name: 'Store meals',
      where: 'Tonight → Store meals (sidebar: Store meals)',
      how: {
        h1: 'Dinners from two or three products at Trader Joe\'s, Costco, Aldi, Target, Walmart, or Sprouts, plus a protein. 8–12 meals per store.',
        h2: 'Each lists the products by their shelf names, the extras, and how many you have; closest to making first. Meals that break your allergies are hidden (it errs on hiding too much) and each reminds you to check the label.',
        h3: '"+ List" adds what\'s missing under that store. "I shop here" (or Taste → Stores you shop at) puts that store\'s meals on Tonight when you have part of one.',
        h4: 'Product names come from general knowledge and haven\'t been checked in stores.',
      },
      check: {
        c1: 'Pick Trader Joe\'s, tap "+ List" on a meal: the items show on the list under Trader Joe\'s.',
      },
    },
    'import-link': {
      name: 'Import a recipe by link',
      where: 'Tonight → Find recipes on your sites (sidebar: Web recipes)',
      how: {
        h1: 'Paste a recipe link. Most recipe sites publish structured recipe data; the app saves the ingredients (matched against your food), steps, time, and servings, and always links back.',
        h2: 'YouTube and Instagram links work here too.',
        h3: 'Goes through the server, because browsers can\'t read other sites\' pages.',
      },
      check: {
        c1: 'Paste a recipe link from a big recipe site. It saves, and its page has "Full recipe on … ↗".',
      },
      needs: 'The server (EXPO_PUBLIC_AI_URL on phones, Netlify on the web).',
    },
    'search-sites': {
      name: 'Search my sites',
      where: 'Web recipes → Find on your sites',
      how: {
        h1: 'Add favorite recipe sites (here or on Taste). Each site\'s own search comes first, as free links: with two or more foods picked, a row for each food and one for all together.',
        h2: '"Search my sites for me" uses AI web search limited to those sites, looking for recipes that use what\'s expiring; foods that don\'t go together are searched one at a time. Every link is checked to be on one of your sites.',
        h3: 'Many big recipe sites (allrecipes.com, seriouseats.com, bonappetit.com and others) block AI search. They\'re skipped, and the app says so as soon as you add one; their links still work. An admin can switch to Brave Search (Admin → Features), which searches every site, once its paid key is on the server.',
      },
      check: {
        c1: 'Add budgetbytes.com, tap "Search my sites for me". Results link only to budgetbytes.com.',
        c2: 'Add seriouseats.com: a note says it doesn\'t allow AI search, and its search links open seriouseats.com\'s own search.',
      },
      needs: '{ai} Claude\'s web search tool may need turning on in the Claude Console. Brave Search needs BRAVE_SEARCH_API_KEY on the server.',
    },
    videos: {
      name: 'Recipe videos (YouTube)',
      where: 'Tonight → Recipe videos (sidebar: Recipe videos)',
      how: {
        h1: 'Add favorite creators (YouTube channels by name, @handle, or link). Recipe videos opens on their latest uploads.',
        h2: 'Search all of YouTube or just your creators; your expiring food is offered as search words. Tap a food chip to add it to the search and tap again to remove it. "All N foods…" opens Pick from your kitchen: every food you have, by place, with a filter box, to add any of them.',
        h3: '"Get recipe" finds the written recipe: from the description first, then a recipe page the creator links to, then AI reading the description (marked "AI copied this"; it never invents amounts). Search results say which videos have a written recipe; when one has none, "Write one with AI" writes a recipe for the dish you name, marked as AI-written and not the creator\'s own.',
      },
      check: {
        c1: 'Search "chicken thighs". Videos appear; "Get recipe" on one saves it with "▶ Watch on YouTube".',
      },
      needs: 'YOUTUBE_API_KEY on the server. Without it, a "Search YouTube ↗" link still works.',
    },
    instagram: {
      name: 'Instagram recipes',
      where: 'Recipe videos → Instagram, or paste a post link into any import box',
      how: {
        h1: 'Instagram has no public search, so the app links to your Instagram creators and a few hashtag pages.',
        h2: 'Paste a post link (Share → Copy link). The server tries the post\'s public preview; Instagram often hides it, so the app then asks you to paste the caption, which always works.',
      },
      check: {
        c1: 'Paste an Instagram post link. Either the recipe imports, or you\'re asked for the caption.',
      },
    },
    limits: {
      name: 'Allowances and the shared cache',
      where: 'Behind the scenes; Recipe videos shows "N of M YouTube searches left today"',
      how: {
        h1: 'Each signed-in person gets an allowance. Free: 3 AI requests a day, 2 recipe-site searches a month, 5 YouTube searches a day. Individual: 15, 10 and 50. Family: 30, 15 and 100, shared by the household. Daily ones reset at midnight UTC, monthly ones on the 1st.',
        h2: 'An AI request is any call to Claude except searching your sites (ideas, receipts, food photos, reading lists, reading recipes). Searching your sites has its own monthly count because it runs web searches. A failed call is given back.',
        h3: 'YouTube answers are saved in Supabase and shared, so a search anyone already made today is free.',
        h4: 'Change limits or make someone paid in the SQL Editor (README, "Allowances"). If Supabase can\'t be reached, requests are allowed.',
      },
      check: {
        c1: 'Search YouTube once: the count of searches left goes down by one.',
      },
      needs: 'Migrations 0004_usage_limits.sql and 0014_family_plan.sql, and SUPABASE_SECRET_KEY on Netlify. Without them nothing is limited.',
    },
    'taste-lists': {
      name: 'Likes, dislikes, allergies, staples',
      where: 'Taste & settings',
      how: {
        h1: 'Likes rank suggestions up and find similar foods. "Don\'t suggest" is strongly avoided.',
        h2: 'Allergies are a hard rule: never suggested anywhere. Groups like dairy, gluten, and nuts are expanded to the foods in them.',
        h3: 'Always on hand (salt, oil) are assumed and don\'t count toward 2- or 3-ingredient recipes.',
      },
      check: {
        c1: 'Add "dairy" to allergies. No recipe with milk, cheese, or butter shows on Tonight.',
      },
    },
    favorites: {
      name: 'Stores, restaurants, sites, creators',
      where: 'Taste & settings',
      how: {
        h1: 'Stores you shop at put their store meals on Tonight. Favorite restaurants rank copycats higher. Favorite sites are searched by Web recipes. Favorite creators feed Recipe videos.',
      },
      check: {
        c1: 'Tick Costco under Stores. Store meals for Costco show "✓".',
      },
    },
    goal: {
      name: 'Goal and protein target',
      where: 'Taste & settings → Your goal',
      how: {
        h1: 'Cut / Maintain / Bulk sets the default version of every recipe (Lighter, Classic, Hearty).',
        h2: 'A daily protein target shows on Tonight\'s Today line.',
      },
      check: {
        c1: 'Pick Cut. Open a recipe: it opens on Lighter.',
      },
    },
    reminders: {
      name: 'Expiring-soon reminder',
      where: 'Taste & settings → Expiring-soon reminder',
      how: {
        h1: 'How many days ahead counts as "expiring soon" (1–5), used everywhere in the app.',
        h2: 'A daily notification at 3–6 pm listing food inside that window. The next 7 days are scheduled ahead and redone when your food changes.',
        h3: 'Not on the web yet: Tonight\'s "Use these up soon" card shows the same warnings.',
      },
      check: {
        c1: 'On a phone, tap "Turn on reminders" and allow notifications. One arrives at the chosen time if something is expiring.',
      },
      needs: 'The phone app (notifications aren\'t on the web).',
    },
    'plan-reminder': {
      name: 'Weekly plan reminder',
      where: 'Taste & settings → Weekly plan reminder  ·  Tonight (web card)',
      how: {
        h1: 'Off by default. Turn it on and pick a day and time (Sunday 5 pm is suggested).',
        h2: 'Phones: a notification like "Plan next week: 5 dinners ready from what you have; 4 things to buy". Tapping it opens the week plan.',
        h3: 'The next reminder carries this week\'s numbers; the few after it carry a general message. All are redone when the app opens or your food, plan or settings change.',
        h4: 'Web: from that time on the chosen day, Tonight shows a dismissible "Plan next week" card with the same summary and a button to the week plan.',
        h5: 'The numbers come from the week planner (src/domain/planReminder.ts): dinners you can make without buying anything, things to buy, and food that will go off first. They respect the allergies of whoever you cook for, and keep your current plan\'s nights off and locked dinners.',
        h6: 'Each person sets their own reminder on their own device. It isn\'t shared with the household.',
      },
      check: {
        c1: 'Web: turn it on and pick today with a time that has passed. Tonight shows the "Plan next week" card; ✕ hides it until next week.',
        c2: 'Phone: turn it on, allow notifications, and pick a time a few minutes ahead (or check the scheduled list in a dev build).',
      },
    },
    'whos-cooking': {
      name: 'Who\'s cooking tonight',
      where: 'Plan → Cook chip on each meal  ·  Tonight  ·  Taste & settings → Your turn to cook',
      how: {
        h1: 'Each planned meal (dinner, and breakfast and lunch when the plan has them) has a "Cook: Anyone" chip. Tap it to pick Anyone (default), Me, a household member, or someone without an account. The cook shows as a small initial. Leftover lunches have nothing to cook, so no chip.',
        h2: '"Rotate cooks this week" shares the meals without a cook between whoever takes turns: fewest of that meal first, then fewest meals in all, leaving assigned meals alone. Tap names above the button to choose who takes turns (saved on this device); until you do, it\'s everyone but young children.',
        h3: 'Tonight shows "Tonight: Sam is cooking …" or "You\'re cooking … tonight" when tonight\'s dinner has a cook, and "Breakfast: …" / "Lunch: …" lines for the meals still ahead today.',
        h4: 'Phones: a reminder the day before, 6 pm by default ("You\'re cooking … tomorrow. Ingredients missing: 2"), one per day that names every meal you\'re cooking, for meals assigned to the person signed in on that phone ("Me" when nobody is). People without an account have no phone to remind them, so every phone with "Also remind me when someone without an account is cooking" on (the default) also gets "Mia is cooking … tomorrow", one per day for each of them. Uses its own cook-reminder- ids; other reminders are never touched.',
        h5: 'Saved on the device, so it works without Supabase. In a household, dinner cooks sync live through meal_plan_cooks, breakfast and lunch cooks through meal_plan_daytime_cooks. If a table doesn\'t exist yet, its sync turns itself off quietly for the session and those cooks stay on the device.',
      },
      check: {
        c1: 'Plan a week, tap "Cook: Anyone" on tonight\'s dinner and pick Me. Tonight shows "You\'re cooking … tonight".',
        c2: 'Pick Anyone again: the line goes away.',
        c3: 'With a child under Household → People without an account, tap their name in Who\'s cooking, then "Rotate cooks this week": they get dinners too.',
        c4: 'Phone: assign tomorrow\'s dinner to Me, set the time to one a few minutes ahead, and wait for the reminder.',
      },
      needs: 'To share cooks with the household: migration 0011_meal_plan_cooks.sql (run after 0010), and 0015_meal_plan_daytime_cooks.sql for breakfast and lunch cooks. Without them, cooks stay on each device.',
    },
    'sign-in': {
      name: 'Sign in',
      where: 'Taste & settings → Household (sidebar: Household)',
      how: {
        h1: 'Email: a sign-in link and a 6-digit code, no password. On the web there is also "Continue with Google".',
        h2: 'Signing in turns on sync, sharing, and AI on the web.',
      },
      check: {
        c1: 'Enter your email, tap "Email me a code", and sign in with the code.',
      },
      needs: '{signIn} The email templates must include {{ .Token }} to send a code.',
    },
    households: {
      name: 'Create or join a household',
      where: 'Household',
      how: {
        h1: 'Create a household, or join one with a 6-character invite code like K7Q-2MX. "Share invite" sends the code.',
        h2: 'Members are listed with their allergies (from their own Taste tab). Leave household and Sign out are at the bottom.',
        h3: 'Each household\'s data is private, enforced by Supabase row-level security.',
      },
      check: {
        c1: 'Create a household on one phone and join with its code on another. Both show 2 members.',
      },
      needs: 'Migration 0001_household.sql (and 0002, 0003).',
    },
    sharing: {
      name: 'Share with your household',
      where: 'Taste & settings or Household → Share with your household',
      how: {
        h1: 'Each person chooses: My food, Shopping list, Saved recipes, Food history, Want to cook list. All but Want to cook are on by default.',
        h2: 'Shared things go both ways. Something you don\'t share stays on this device and you don\'t get the household\'s. Turning one on later adds what\'s on your device.',
        h3: 'Likes, ratings, nutrition, and the week plan always stay personal.',
      },
      check: {
        c1: 'With food sharing on for both people, add milk on one phone. It shows on the other within seconds.',
      },
      needs: 'Migrations up to 0008_bookmarks.sql for every category (0006 for list stores).',
    },
    offline: {
      name: 'Offline and sync',
      where: 'Household → Sync now; sidebar footer shows Synced / Syncing / Offline',
      how: {
        h1: 'Everything is saved on the device first, so the app works offline. Changes sync when you\'re back online.',
        h2: 'If two people change the same item, the change that reaches the server last wins.',
      },
      check: {
        c1: 'Turn on airplane mode, add an item, turn it off. It reaches the other phone.',
      },
    },
    'paid-plan': {
      name: 'Your plan: Individual and Family',
      where: 'Taste & settings → Your plan',
      how: {
        h1: 'Shows your plan (Free, Individual or Family), this period\'s use against each allowance, and what Individual and Family add. On Family it says who pays and how many of the 6 places are used; the whole household shares one allowance.',
        h2: 'On the web, "Upgrade" opens Stripe Checkout for a monthly subscription. Stripe charges the STRIPE_PRICE_ID price; the price shown is read from Stripe (EXPO_PUBLIC_PAID_PLAN_PRICE if it can\'t be). With STRIPE_PRICE_ID_FAMILY set, an Individual / Family choice appears; someone their household\'s Family plan already covers sees no Upgrade.',
        h3: 'With STRIPE_PRICE_ID_YEARLY set, a Monthly / Yearly toggle shows the savings ("2 months free"). With STRIPE_TRIAL_DAYS set, people who never subscribed see "Start 7-day free trial" (card required); while trialing, Your plan says "Trial ends …".',
        h4: 'Stripe tells the server when you pay, change, cancel, or a payment fails (a webhook). The server sets your plan in Supabase. A failed payment keeps paid for 3 days while Stripe retries.',
        h5: 'Paid people get "Manage subscription", Stripe\'s Customer Portal, to change plans, cancel, or update their card. Cancelling keeps paid until the end of the month already paid for.',
        h6: 'Phones show the plan and usage only: the App Store and Google Play don\'t allow selling a subscription in the app through Stripe.',
      },
      check: {
        c1: 'With Stripe in test mode, sign in on the web, open Your plan, tap Upgrade, and pay with card 4242 4242 4242 4242. Back on Your plan it says "Individual plan" (or "Family plan") within a minute.',
        c2: 'Tap Manage subscription and cancel. Your plan says "Cancelled. Paid until …".',
      },
      needs: '{signIn} Migration 0009_billing.sql, and STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_ID in Netlify (see the README, "Individual and Family plans with Stripe"). The live site must be public: while Netlify Visitor access (team login) covers production, Stripe\'s webhook gets a 401, so paying never switches anyone to Paid, and only your Netlify team can reach Checkout.',
    },
    'invite-friend': {
      name: 'Invite a friend',
      where: 'Taste & settings → Your plan → Invite a friend  ·  invite links open /i/<code>',
      how: {
        h1: 'Everyone signed in gets a personal link, <site>/i/<code> (a random 10-character code). Share and Copy link are on the Invite a friend card, with "2 friends joined · 2 free weeks earned".',
        h2: 'Opening the link saves the code on that device and asks the friend to sign up. In the app, alreadydinner://i/<code> does the same. After they sign in, the app sends the code to the server.',
        h3: 'The server (POST /api/referral/redeem) decides who is redeeming from their login, then checks: the code exists and isn’t yours, the account is under 7 days old and has never used an invite, and the email is confirmed. Redeeming twice does nothing extra.',
        h4: 'Both people get 7 days of the paid plan, stacking. A referrer earns at most 10 weeks a year; after that the friend still gets theirs. Free weeks are kept apart from Stripe (referral_rewards), so a subscription change never wipes them. Subscribers get the week recorded but no Stripe credit.',
        h5: 'Your plan shows "Free week from inviting a friend: until …". Until migration 0012 is run, the card is hidden and nothing changes.',
      },
      check: {
        c1: 'Sign in on the web, open Your plan: the Invite a friend card shows your link. Copy it.',
        c2: 'In a private window, open the link, sign up with a new email, then open Your plan: "Paid plan ✓ Free week" and "Free week from inviting a friend: until …". Back in the first account, the card says "1 friend joined · 1 free week earned".',
        c3: 'Open your own link while signed in: it says it’s your own link, and nothing changes.',
      },
      needs: '{signIn} Migration 0012_referrals.sql, and SUPABASE_SECRET_KEY in Netlify (see the README, "Invite a friend"). The live site must be public: while Netlify Visitor access (team login) covers production, a friend who opens your link gets a login page.',
    },
    'food-report': {
      name: 'Food report',
      where: 'My Food → Food report (sidebar: Food report)',
      how: {
        h1: 'Counts what you marked Used it vs Tossed, and the share eaten, not wasted. This month\'s numbers, and whether waste is up or down from last month.',
        h2: 'Use these soon: food at or near its date, what it\'s worth, and Find recipes that use them.',
        h3: 'Money saved: what cooking saved this month minus what tossed food cost, so you see whether you came out ahead. Tossed food is priced by how much of it was left, at what you paid when it came off a receipt. Below it, Spending shows this month\'s receipts and opens the Spending page.',
        h4: 'Why food gets tossed: past its date vs. went bad before it, where it was kept, opened or sealed, how much was left, and the reasons you gave. Food tossed before this update has no details.',
        h5: 'What you toss by kind of food, Tossed most, Cooking (meals this month, last month, made most, average calories and protein), tips with "Add to shopping list" or "Open recipe", and the full history.',
      },
      check: {
        c1: 'Mark one item Used it and one Tossed. The report shows 1 used, 1 tossed, 50%.',
        c2: 'Toss an item past its date and answer "Forgot about it". Why food gets tossed shows 1 sat past its date and "Forgot about it 1"; History shows the answer.',
        c3: 'Mark an item Use soon on My food: it shows under Use these soon with its value, and Find recipes that use them opens Cook with these.',
      },
      needs: 'To share the details (where it was, its date, how much was left, the reason) with the household: migration 0022_food_report_details.sql. Until then the history is shared without them.',
    },
    spending: {
      name: 'Spending',
      where: 'Sidebar → Spending (wide screens), Food report → See spending, or See spending after scanning a receipt',
      how: {
        h1: 'This month: what your receipts add up to (before tax), how many things and shopping trips, what tossed food cost and its share of what you spent, and last month\'s total.',
        h2: 'Month by month: a bar for each of the last 12 months with a dashed line at your usual month (the average of past months with prices). Tap a bar to see that month; Show as a table lists the figures.',
        h3: 'Where it went: spend and share by kind of food (the My food sections) for that month or the last 3 / 12 months, and for one month how each kind compares with your usual month. Tap a kind for its groups.',
        h4: 'What you spend the most on, and Where you shop: the store most of the money goes to, then each store with delivery apart from shopping in the store (an online order is a store of its own), trips and what a trip comes to. Which store is cheaper, for the period chosen: for the same food in the same size (or per pound), any brand, each store\'s middle price ("based on 1 price" when there\'s only one; online orders marked delivery), and which store was cheapest for how many foods of each kind. A store is named cheaper only when the two cheapest both have 2 or more prices. Habits worth a look: a few plain observations from your own prices and tossed food. What tossed food cost, by kind, over the last 3 months.',
        h5: 'Meals you cooked this month (from "I made this"): each one\'s cost a serving and for the whole recipe, using your prices where you have them.',
        h6: 'Your prices: what you paid, by food, newest first, with how your price compares with typical. Tap a food to fix a misread price or take one out. Add a price types one in for food bought without a receipt.',
        h7: 'Your price for a food is the middle of your last 3 purchases from the past 6 months: the same brand and size first, then the same store, then any. Recipe costs, tossed food and the budget bar use it; foods you have no price for use the typical-price table. Prices are matched strictly, so chicken breast never prices rotisserie chicken.',
        h8: 'Paid by default (Admin → Features). Receipt prices are still saved on the free plan, and the budget bar uses them.',
      },
      check: {
        c1: 'Scan a receipt and add the food. Spending shows the receipt\'s total under This month and each food under Your prices.',
        c2: 'Tap a food, change its price and save: This month\'s total changes. Remove it: it\'s gone, and the food stays on My food.',
        c3: 'Add a price for "chicken breast" at twice the typical price. A recipe with chicken breast costs more a serving than before.',
        c4: 'With receipts from a few months, Month by month shows a bar for each and your usual month. Tap an earlier month: Where it went shows that month by kind, and how each kind compares with your usual month.',
        c5: 'Buy 1 gal of milk twice at two stores, cheaper at one. Which store is cheaper names that store for milk · 1 gal, with both prices and how much less it is. Pick Last 12 months if the prices fall in different months. With a single price at one store it says Too few prices to say, and that price is marked based on 1 price; another size isn\'t compared.',
      },
      needs: 'To share prices with the household: migration 0023_prices.sql. Until then prices stay on the phone they were added on.',
    },
    'first-run': {
      name: 'First-run setup',
      where: 'Opens by itself on a fresh start; Taste & settings → Run setup again',
      how: {
        h1: 'Four steps, about a minute: staples you always have, allergies and dislikes (plus people you cook for), add food, then done.',
        h2: 'Add food reuses quick add, voice add (🎤), Import a list, and Photo of food. Photo of food is the only step that uses AI (1 AI request), and only when you choose it.',
        h3: 'Every step can be skipped, and "Skip setup" leaves at any point. Done goes to Tonight, showing what you can make.',
        h4: 'Choices are saved in your usual profile and My Food, the same as entering them on those screens.',
        h5: 'It opens by itself only once, and only when there is no food (ever), no saved profile, no other history (ratings, cooked meals, shopping list, recipes, people, sync), and you are not signed in. Existing users never see it automatically.',
      },
      check: {
        c1: 'Open the site in a private window: the setup opens on top of Tonight.',
        c2: 'Pick a few staples, an allergy, tap "+ eggs" and "+ bread", then "Show me what I can make": Tonight shows "You can make".',
        c3: 'Reload: the setup doesn\'t come back. Taste & settings → Run setup again opens it.',
      },
    },
    web: {
      name: 'Web app and desktop layout',
      where: 'Any browser; the hosted site on Netlify',
      how: {
        h1: 'The same app runs as a website. Data lives in the browser and, once signed in, in Supabase.',
        h2: 'On wide screens (900 px and up) a sidebar replaces the bottom tabs, with multiple columns. Phones keep the mobile layout.',
        h3: 'It works in several tabs at once: the first tab holds the data and the others use it through that tab. A change in one tab shows in the others, and if the first tab closes, another takes over. After an update, a tab with the old version offers "Use Already Dinner here" or "Reload".',
      },
      check: {
        c1: 'Open the site on a computer: the sidebar shows. Narrow the window: bottom tabs come back.',
        c2: 'Open My Food in one tab and a recipe in another: both work. Add a food in one: it shows in the other. Close the first tab: the second keeps working.',
      },
    },
    spanish: {
      name: 'Spanish',
      where: 'Taste & settings → Language',
      how: {
        h1: 'The app follows the phone or browser language: Spanish when it starts with "es", English otherwise.',
        h2: 'Taste & settings → Language lets you pick Automatic (the device\'s language), English, or Español. The app switches right away.',
        h3: 'AI answers (recipe ideas, ingredient swaps) come back in Spanish.',
        h4: 'Recipe-bank recipes stay in English for now.',
        h5: 'You can type food in Spanish ("2 cebollas, leche, pechuga de pollo") and it still matches recipes.',
        h6: 'Public recipe pages (/r/<id>) show their buttons and labels in Spanish when the browser prefers Spanish; the recipe itself stays in English.',
      },
      check: {
        c1: 'Taste & settings → Language → Español: the tabs, buttons and this guide switch to Spanish.',
        c2: 'Ask for AI ideas on Tonight: the new ideas come back in Spanish.',
        c3: 'Add "cebolla" in My Food: onion recipes show up on Tonight.',
        c4: 'Pick Automatic with the phone set to Spanish: the app stays in Spanish. With the phone in English, it switches to English.',
      },
    },
  },
};

export const es: typeof en = {
  ui: {
    title: 'Guía de funciones',
    intro: 'Las {total} funciones de la app: dónde encontrar cada una, cómo funciona y cómo comprobarla tú mismo. Toca una función para abrirla.',
    search: '🔍  Buscar funciones',
    closeAll: 'Cerrar todo',
    openAll: 'Abrir todo',
    noMatch: 'Nada coincide con “{query}”.',
    where: 'Dónde: {where}',
    how: 'Cómo funciona',
    check: 'Compruébalo tú mismo',
    needs: 'Necesita: ',
    goThere: 'Ir ahí ›',
  },
  shared: {
    ai: 'El servidor de IA: EXPO_PUBLIC_AI_URL en teléfonos, o las funciones de Netlify con ANTHROPIC_API_KEY en la web. En la web solo lo pueden usar personas con sesión iniciada.',
    signIn: 'Inicio de sesión (Hogar). Ajustes de Supabase en .env.local / Netlify.',
  },
  groups: {
    admin: {
      title: 'Admin',
      blurb: 'Qué hace esta pantalla y quién puede verla.',
    },
    food: {
      title: 'Mi comida',
      blurb: 'Lo que hay en tu cocina y cuándo se echa a perder.',
    },
    tonight: {
      title: 'Esta noche',
      blurb: 'La pantalla principal: lo que puedes cocinar ahora.',
    },
    recipes: {
      title: 'Recetas',
      blurb: 'La página de cada receta, tus recetas guardadas y de dónde salen las recetas.',
    },
    planning: {
      title: 'Planeación',
      blurb: 'Una semana de cenas, o una sesión para cocinar en tanda.',
    },
    shopping: {
      title: 'Compras',
      blurb: 'La lista de compras y las comidas de la tienda.',
    },
    finding: {
      title: 'Buscar recetas',
      blurb: 'Recetas de sitios web, YouTube e Instagram.',
    },
    taste: {
      title: 'Gustos y ajustes',
      blurb: 'Lo que a cada persona le gusta, lo que evita y los recordatorios que quiere.',
    },
    household: {
      title: 'Hogar y sincronización',
      blurb: 'Iniciar sesión, compartir con quienes vives y usar la app sin conexión.',
    },
    report: {
      title: 'Reporte de comida',
      blurb: 'Lo que se aprovecha y lo que se desperdicia.',
    },
    app: {
      title: 'La app',
      blurb: 'Web, computadora y cómo se mantiene al día.',
    },
  },
  features: {
    'ai-offer': {
      name: 'Cuándo ofrecer ideas con IA',
      where: 'Admin → AI → When to offer AI ideas',
      how: {
        h1: 'Esta noche sugiere primero recetas del banco de recetas, recetas incluidas en la app y recetas guardadas.',
        h2: 'Una buena coincidencia usa al menos dos de tus alimentos, o algo que está por vencer. Cuando hay menos buenas coincidencias que este número, Esta noche muestra una tarjeta "✨ Ideas nuevas".',
        h3: 'Un número más alto significa más llamadas a la IA. Con 0 nunca se ofrece. El valor predeterminado es 3; se permite de 0 a 20.',
        h4: 'Se guarda en Supabase (app_settings). Cada teléfono guarda una copia. Las apps abiertas reciben un cambio en segundos; las demás revisan cuando arrancan o vuelven al frente.',
      },
      check: {
        c1: 'Ponlo en 20 y guarda. En Esta noche (con algo de comida en Mi comida) aparece la tarjeta de ideas nuevas.',
        c2: 'Ponlo en 0 y guarda. La tarjeta desaparece.',
        c3: 'Regrésalo a 3.',
      },
      needs: 'La migración 0005_app_settings.sql y una cuenta de administrador.',
    },
    'paid-features': {
      name: 'Funciones gratis y de pago',
      where: 'Admin → Features',
      how: {
        h1: 'Cada función costosa es gratis o de pago: versiones altas en proteína con IA, ideas de recetas con IA, recetas escritas con IA, escaneo de tickets, fotos de comida, el lector de artículos con IA, la búsqueda en sitios de recetas, recetas de videos, la búsqueda en YouTube y la página de Gastos. Hasta que guardes, solo la versión alta en proteína con IA y la página de Gastos son de pago.',
        h2: 'En el plan gratis, una función de pago muestra un candado con "Ver planes", y el servidor responde "Esto es parte del plan de pago" sin usar una solicitud de IA. Los planes Individual y Familiar (también un plan Familiar que paga alguien de tu hogar), una prueba gratis, el tiempo de pago que regalaste y una semana gratis por invitación cuentan como de pago.',
        h3: 'Se guarda en Supabase (app_settings, paid_features). El servidor lo lee en menos de un minuto; las apps abiertas, en segundos. Tu plan muestra las funciones solo de pago en "Pásate al plan de pago".',
      },
      check: {
        c1: 'Pon Receipt scanning como Paid y guarda. Con sesión iniciada en el plan gratis, Escanear un ticket muestra el candado (o, antes de que el teléfono se actualice, el mensaje del servidor).',
        c2: 'Vuelve a ponerla gratis y guarda.',
      },
      needs: '{signIn} Las migraciones 0004_usage_limits.sql y 0005_app_settings.sql, SUPABASE_SECRET_KEY en Netlify y una cuenta de administración (ver el README, "Free and paid features").',
    },
    'admin-switches': {
      name: 'Apagar una función, o dejarla solo para testers',
      where: 'Admin → Features',
      how: {
        h1: 'Cada función costosa (las funciones de IA, la búsqueda en sitios de recetas, recetas de videos y la búsqueda en YouTube) está en On, Testers only u Off. Hasta que guardes, todo está activo.',
        h2: 'Off: nadie puede usarla, en ningún plan, ni los administradores. La app muestra un candado que dice que está fuera de servicio por ahora, y el servidor la rechaza sin usar una solicitud de IA.',
        h3: 'Testers only: solo las cuentas marcadas como testers (Admin → People → una cuenta → Access) y los administradores, sea cual sea su plan. Los demás ven que todavía está en pruebas. La página Features muestra la lista de testers.',
        h4: 'El servidor lo lee en menos de un minuto. Las apps abiertas muestran el cambio en segundos; las demás, la próxima vez que se abren.',
      },
      check: {
        c1: 'Pon Receipt scanning en Off y guarda. En segundos, Escanear un ticket dice "fuera de servicio por ahora". Vuelve a ponerlo en On.',
        c2: 'Pon Food photos en Testers only. Con una cuenta de prueba que no es tester, dice "todavía en pruebas"; marca la cuenta como tester y funciona. Vuelve a ponerlo en On.',
      },
      needs: '{signIn} Las migraciones 0005_app_settings.sql y 0019_admin_accounts.sql, SUPABASE_SECRET_KEY en Netlify y una cuenta de administrador.',
    },
    'who-is-admin': {
      name: 'Quién ve la pantalla Admin',
      where: 'Gustos y ajustes → Admin (solo la ven los administradores)',
      how: {
        h1: 'Una cuenta es de administrador cuando aparece en la tabla app_admins de Supabase. La app se lo pregunta a la base de datos (is_admin()) después de que inicias sesión.',
        h2: 'Los demás no ven la tarjeta Admin, y la base de datos rechaza sus cambios aunque abran /admin directamente.',
        h3: 'No hay un botón para agregar administradores. Agrégalos en el SQL Editor de Supabase (ver el README, "Admin").',
      },
      check: {
        c1: 'Inicia sesión con tu correo de administrador. La tarjeta Admin aparece en Gustos y ajustes, y en la barra lateral en pantallas anchas.',
        c2: 'Inicia sesión con otra cuenta: no hay tarjeta Admin, y /admin dice "Not available".',
      },
      needs: 'La migración 0005_app_settings.sql, y tu cuenta agregada a app_admins.',
    },
    'owner-stats': {
      name: 'Panel del dueño (Stats)',
      where: 'Admin → Overview (Stats)',
      how: {
        h1: 'Recuadros con registros (total, últimos 7 y 30 días), personas activas hoy, solicitudes de IA y su costo estimado en 30 días, cuentas de pago vs. gratis, hogares y el tamaño del banco de recetas.',
        h2: 'Dos gráficas de barras de 30 días: personas activas por día y solicitudes de IA por día. "Activa" significa al menos una solicitud de IA o una búsqueda de videos ese día (de usage_daily).',
        h3: 'El costo de IA se mide en cada solicitud cuando el servidor lo registra (ai_calls, 0013_ai_calls.sql). Antes de eso se estima en unos $0.0016 por solicitud (EST_AI_COST_PER_REQUEST_USD en server/aiEstimate.ts: 3,000 tokens de entrada y 2,500 de salida al precio de lista del modelo predeterminado). En cualquier caso, la factura real está en la Claude Console.',
        h4: 'Los números vienen de GET /api/admin/stats. El servidor sabe quién eres por tu token de sesión y revisa app_admins por su cuenta, así que quien no es administrador recibe "Only the app\'s admin…" (403) aunque lo llame directamente. Solo lee, y guarda la respuesta por 3 minutos.',
        h5: 'Un número cuya tabla todavía no existe (p. ej. subscriptions antes de 0009_billing.sql) muestra "—" con una nota en vez de romper la página.',
      },
      check: {
        c1: 'Abre Admin como administrador en la app web: se llenan los recuadros de Stats y las dos gráficas.',
        c2: 'Usa la IA una vez (p. ej. Esta noche → ideas nuevas), espera 3 minutos y presiona Refresh: la barra de IA de hoy sube.',
        c3: 'Inicia sesión con una cuenta que no es de administrador y abre /admin: "Not available", y no se carga ningún número.',
      },
      needs: 'La app web alojada (Netlify) con SUPABASE_URL, SUPABASE_ANON_KEY y SUPABASE_SECRET_KEY configuradas para Functions (ya lo están para /api), la migración 0005 y tu cuenta en app_admins. Los números por día necesitan 0004_usage_limits.sql.',
    },
    'admin-people': {
      name: 'Personas: buscar a alguien, regalar tiempo de pago, reiniciar límites',
      where: 'Admin → People',
      how: {
        h1: 'Busca por parte de un correo o por el id completo de la cuenta; al abrir muestra las cuentas más nuevas. Toca a alguien para ver cuándo se registró y su último inicio de sesión, su plan y por qué (suscripción, prueba, plan Familiar y quién lo paga, tiempo regalado, invitación), el estado y los ids de Stripe, el uso del periodo actual frente a sus límites, invitaciones, hogar y lo que los administradores cambiaron en la cuenta.',
        h2: 'Regalar tiempo de pago: 7, 30, 90 días, un año o cualquier número hasta 3,650, con una nota opcional. Se suma al tiempo que ya regalaste, desbloquea el plan de pago sin tocar Stripe y se puede terminar antes.',
        h3: 'Reiniciar borra un tipo (solicitudes de IA, búsquedas de YouTube o búsquedas en sitios de recetas) o todos, para el día o el mes actual. En un plan Familiar reinicia el límite compartido del hogar. Stats sigue contando lo que usaron.',
        h4: 'Cada acción corre en la base de datos como una función solo para administradores y escribe el registro de actividad en el mismo paso.',
      },
      check: {
        c1: 'Abre People y busca una cuenta de prueba. Regálale 7 días: su línea dice "Paid · time you gave" y Tu plan en esa cuenta muestra el plan de pago.',
        c2: 'Termina el tiempo de pago: vuelve a gratis. Las dos cosas aparecen en el registro de actividad.',
      },
      needs: 'La migración 0016_admin_controls.sql y una cuenta de administrador.',
    },
    'admin-access': {
      name: 'Testers, y bloquear la IA a una cuenta',
      where: 'Admin → People → una cuenta → Access',
      how: {
        h1: 'Tester: la cuenta puede usar las funciones que pusiste en Testers only, sea cual sea su plan. Los administradores cuentan como testers sin marcarlos.',
        h2: 'Bloqueada para la IA: la cuenta no puede usar las funciones de IA ni la búsqueda en YouTube (ve "sin acceso en esta cuenta"); todo lo demás sigue funcionando. Para un abuso o un gasto que se dispara. Las cuentas de administrador no se pueden bloquear.',
        h3: 'Una nota que solo ven los administradores explica por qué. El servidor usa un cambio en unos 30 segundos y su app en unos minutos. Cada cambio queda en el registro de actividad.',
      },
      check: {
        c1: 'Bloquea la IA a una cuenta de prueba y guarda. Un minuto después, pedir ideas nuevas en Esta noche con esa cuenta dice que la IA está desactivada para ella. Desbloquéala.',
      },
      needs: '{signIn} La migración 0019_admin_accounts.sql, SUPABASE_SECRET_KEY en Netlify y una cuenta de administrador.',
    },
    'admin-delete': {
      name: 'Eliminar una cuenta',
      where: 'Admin → People → una cuenta → Delete account',
      how: {
        h1: 'Para cuando alguien te pide eliminar su cuenta. La tarjeta dice lo que va a pasar; escribe su correo para confirmar.',
        h2: 'El servidor cancela cualquier suscripción de Stripe que siga activa (sin reembolso) y, si lo eliges, también lo elimina en Stripe. Luego sale de su hogar (se elimina si nadie más está en él; las noches en que cocinaba vuelven a "cualquiera"), y se eliminan su inicio de sesión y todo lo guardado para la cuenta.',
        h3: 'Si Stripe falla, no se elimina nada. Lo que costaron sus solicitudes de IA sigue en Stats, y el registro de actividad guarda una línea sin su correo. La comida y las recetas guardadas en su propio teléfono se quedan ahí. Las cuentas de administrador y la tuya no se pueden eliminar aquí.',
      },
      check: {
        c1: 'Crea una cuenta de prueba, inicia sesión con ella una vez y luego elimínala aquí: ya no aparece en People, y el registro de actividad dice que se eliminó una cuenta.',
      },
      needs: 'La migración 0019_admin_accounts.sql, SUPABASE_SECRET_KEY en Netlify (y STRIPE_SECRET_KEY para cancelar una suscripción) y una cuenta de administrador.',
    },
    'admin-revenue': {
      name: 'Ingresos: ingreso mensual, pruebas, bajas, pagos fallidos',
      where: 'Admin → Revenue',
      how: {
        h1: 'El servidor lo lee de Stripe: el ingreso mensual recurrente (suscripciones activas y con pago atrasado, después de descuentos; la anual cuenta como una doceava parte), cuántas pagan, están en prueba, tienen problemas de pago o se van a cancelar, y mensual frente a anual.',
        h2: 'Los últimos 30 días: dinero cobrado y reembolsado, suscripciones y pruebas gratis nuevas, suscripciones que terminaron, la tasa de bajas (de las que pagaban hace 30 días, cuántas terminaron) y cómo salieron las pruebas gratis de los últimos 90 días.',
        h3: 'El dinero cobrado por mes durante seis meses, las renovaciones que fallaron (monto, intentos, próximo intento, un enlace a la factura y a la persona en Admin) y quién se va a cancelar.',
        h4: 'El servidor guarda los números 2 minutos; Refresh vuelve a preguntar a Stripe. Arriba dice si está en modo de prueba.',
      },
      check: {
        c1: 'Con Stripe en modo de prueba, suscribe una cuenta de prueba con la tarjeta 4242 4242 4242 4242: Paying y el ingreso mensual suben después de Refresh.',
        c2: 'Usa la tarjeta 4000 0000 0000 0341 en una suscripción de prueba y adelántala en Stripe: la renovación fallida aparece en Payments that failed.',
      },
      needs: 'STRIPE_SECRET_KEY en Netlify y una cuenta de administrador.',
    },
    'admin-billing': {
      name: 'Cobros: planes a la venta, códigos promocionales, periodo de gracia, configuración de Stripe',
      where: 'Admin → Billing',
      how: {
        h1: 'Elige qué planes se venden (mensual, anual o los dos; el anual necesita STRIPE_PRICE_ID_YEARLY) y cuál elige primero la pantalla del plan. El pago rechaza un plan que está apagado.',
        h2: 'Códigos promocionales: activa o apaga la casilla de código en la página de pago de Stripe, crea códigos (porcentaje o monto de descuento, una vez, por unos meses o siempre, con límite de usos, vencimiento y solo para primeros clientes opcionales) y apágalos. Cada cambio queda en el registro de actividad.',
        h3: 'Periodo de gracia: cuántos días (0 a 30) se conserva el plan de pago después de que falla el pago de una renovación, mientras Stripe vuelve a intentar con la tarjeta.',
        h4: 'Configuración de Stripe: si cada clave está puesta (nunca la clave), modo de prueba o real, los precios y si el webhook envía todos los eventos que la app necesita. Aquí no se cambian los precios.',
      },
      check: {
        c1: 'Activa los códigos promocionales, crea un código de 100% en el primer pago y abre Mejorar en una cuenta de prueba: la página de Stripe tiene la casilla del código y el código funciona.',
        c2: 'Apaga el plan mensual (con un precio anual puesto): la pantalla del plan ofrece solo el anual.',
      },
      needs: 'STRIPE_SECRET_KEY en Netlify y una cuenta de administrador.',
    },
    'admin-limits': {
      name: 'Límites de los planes y la prueba gratis',
      where: 'Admin → Plans & limits',
      how: {
        h1: 'Cuántas solicitudes de IA y búsquedas de YouTube tiene cada plan (gratis, de pago y Familiar) por día, y búsquedas en sitios de recetas por mes (0 significa ninguna en ese plan). Un hogar con el plan Familiar comparte un mismo límite. El servidor usa los nuevos límites en la siguiente solicitud.',
        h2: 'La prueba gratis al pagar, en días (0 para ninguna, hasta 730). Hasta que guardes una, decide la configuración STRIPE_TRIAL_DAYS en Netlify; "Use the Netlify setting" vuelve a ella. Solo los pagos nuevos de personas que nunca se suscribieron reciben prueba.',
        h3: 'Los precios se quedan en Stripe.',
      },
      check: {
        c1: 'Pon las solicitudes de IA del plan gratis en 1 y guarda. En una cuenta gratis, la segunda solicitud de IA de hoy dice que se llegó al límite.',
        c2: 'Devuélvelo (3 por defecto).',
      },
      needs: 'Las migraciones 0014_family_plan.sql y 0016_admin_controls.sql y una cuenta de administrador; la prueba también necesita los pagos configurados (0009_billing.sql y la configuración de Stripe).',
    },
    'admin-invites': {
      name: 'Reglas de invitaciones',
      where: 'Admin → Invites',
      how: {
        h1: 'Activa o desactiva invitar a un amigo, y elige los días gratis que recibe cada persona, qué tan nueva debe ser la cuenta del amigo y cuántas recompensas puede recibir quien invita al año.',
        h2: 'Desactivarlas oculta la tarjeta de invitación y los códigos dejan de funcionar (la gente ve que las invitaciones están en pausa); el tiempo ya dado se mantiene.',
        h3: 'El servidor lee las reglas en menos de un minuto.',
      },
      check: {
        c1: 'Desactiva las invitaciones y guarda. En menos de un minuto, la tarjeta de invitación en Tu plan desaparece.',
        c2: 'Vuelve a activarlas.',
      },
      needs: 'Las migraciones 0012_referrals.sql y 0016_admin_controls.sql, y una cuenta de administrador.',
    },
    'admin-ai-switch': {
      name: 'Pausar la IA y el tope de gasto diario',
      where: 'Admin → AI',
      how: {
        h1: 'Pausar la IA detiene todas las funciones de IA para todos a la vez, con un mensaje que puedes escribir (y uno en español). Todo lo demás sigue funcionando y nada cuenta para los límites diarios.',
        h2: 'El tope de gasto diario es una cantidad en dólares para toda la app. Cuando lo que costó la IA hoy llega a ella, la IA se detiene hasta la medianoche UTC con un mensaje que lo dice. El servidor suma el costo medido de cada solicitud (ai_calls); si no puede leerlo, cuenta las solicitudes según la estimación (unos $0.0016 cada una). 0 significa sin tope.',
        h3: 'El servidor lee los dos en menos de un minuto.',
        h4: 'Para mantenimiento, haz que la pausa detenga todas las funciones en línea: también se detienen los enlaces de recetas y las importaciones de YouTube e Instagram, con su propio mensaje. El inicio de sesión, los pagos, las invitaciones, compartir y Admin siguen funcionando, así que siempre puedes volver a activarlo.',
      },
      check: {
        c1: 'Pausa la IA, espera un minuto y pide ideas nuevas en Esta noche: ves el mensaje de pausa. Vuelve a activar la IA.',
        c3: 'Haz que la pausa detenga todas las funciones en línea y pausa: en menos de un minuto, pegar el enlace de una receta muestra el mensaje de mantenimiento. Vuelve a activarlo.',
        c2: 'Cuando Admin → AI muestre más de $1 gastado hoy, pon el tope en $1: en menos de un minuto, la siguiente solicitud de IA dice que la IA se detuvo por hoy. Vuelve a ponerlo en 0 o en tu tope real.',
      },
      needs: 'Las migraciones 0013_ai_calls.sql y 0016_admin_controls.sql, SUPABASE_SECRET_KEY en Netlify y una cuenta de administrador.',
    },
    'admin-models': {
      name: 'El modelo de IA de cada función',
      where: 'Admin → AI → AI model for each feature',
      how: {
        h1: 'Para cada función de IA, elige Server default, Haiku, Sonnet u Opus, y un esfuerzo (bajo, medio o alto). Server default sigue los ajustes de Netlify (AI_MODEL_RECIPES, AI_MODEL_READING), que se muestran en la tarjeta.',
        h2: 'Los modelos más grandes escriben mejores recetas pero cuestan más: Sonnet unas 20 veces Haiku, Opus unas 40 veces. Más esfuerzo usa más tokens. La tarjeta muestra los precios.',
        h3: 'El servidor usa la elección en menos de un minuto. Cada solicitud se sigue cobrando según lo que cuesta, así que el tope de gasto diario se mantiene, y Stats muestra los modelos usados.',
      },
      check: {
        c1: 'Pon AI recipe ideas en Sonnet y guarda. Un minuto después, pide ideas nuevas en Esta noche: la tarjeta de costo de la IA en el resumen de Admin muestra claude-sonnet-5-5.',
        c2: 'Vuelve a ponerlo en Server default.',
      },
      needs: 'Las migraciones 0005_app_settings.sql y 0016_admin_controls.sql, SUPABASE_SECRET_KEY en Netlify y una cuenta de administrador.',
    },
    'admin-activity': {
      name: 'Registro de actividad',
      where: 'Admin → Activity log',
      how: {
        h1: 'Cada cambio de administración, del más nuevo al más viejo: ajustes (incluido lo que se vende, el contenido, qué funciones están activas y los modelos de IA), límites diarios, tiempo de pago regalado o terminado, reinicios de límites, testers, bloqueos de IA, cuentas eliminadas, códigos promocionales y cambios en el banco de recetas, con quién lo hizo y cuándo.',
        h2: 'La base de datos lo escribe por su cuenta, así que también aparecen los cambios hechos en el SQL Editor de Supabase (sin nombre).',
      },
      check: {
        c1: 'Cambia cualquier ajuste en Admin y abre el registro de actividad: está arriba.',
      },
      needs: 'La migración 0016_admin_controls.sql y una cuenta de administrador.',
    },
    'admin-bank': {
      name: 'Banco de recetas',
      where: 'Admin → Recipe bank',
      how: {
        h1: 'Cuántas recetas hay publicadas, en borrador y retiradas; busca por título o id, y filtra por estado, por de dónde vino la receta o solo recetas principales.',
        h2: 'La página de una receta la muestra como la reciben los teléfonos. Publica un borrador (sus versiones en borrador van con él), retira una receta (sus versiones también), vuelve a publicar una retirada o borra un borrador que nunca llegó a los teléfonos.',
        h3: 'Editar corrige el título, los tiempos, las porciones, las etiquetas, los ingredientes y los pasos, o toda la receta como JSON. Antes de guardar, la página revisa la receta como la leen los teléfonos; la base de datos la revisa otra vez. Cambiar ingredientes o pasos quita la revisión de apta para bebés hasta que la herramienta del banco la revise de nuevo.',
        h4: 'Los teléfonos descargan los cambios en su siguiente revisión (en unas 6 horas). Cada cambio queda en el registro de actividad. Escribir recetas nuevas, versiones y nutrición sigue usando la herramienta del banco (scripts/recipe-bank).',
      },
      check: {
        c1: 'Abre Admin → Recipe bank: los totales coinciden con el banco, y buscar un título lo encuentra.',
        c2: 'Abre una receta publicada, corrige un error en un paso con Editar y guarda: "Saved (steps)", y aparece en el registro de actividad.',
        c3: 'Retira una receta de prueba y luego vuelve a publicarla: sus versiones siguen retiradas hasta que publiques cada una.',
      },
      needs: 'Las migraciones 0007_recipe_bank.sql, 0016_admin_controls.sql y 0017_admin_recipe_bank.sql, y una cuenta de administrador.',
    },
    'admin-content': {
      name: 'Anuncios y otro contenido',
      where: 'Admin → Content',
      how: {
        h1: 'Un anuncio arriba de Esta noche, Plan, Mi comida y Lista, en inglés y español, como noticia o aviso, con un enlace opcional (una página web o una pantalla de la app) y una fecha de fin. La gente puede cerrarlo salvo que digas lo contrario; vuelve cuando cambias el texto.',
        h2: 'Una nota en la tarjeta para pasarte al plan de pago (pantalla del plan), para una oferta o un código promocional.',
        h3: 'Enlaces de tiendas: activa o desactiva los enlaces de utensilios, de proteína en polvo y de compras en Walmart, y pon los ids de afiliado de Amazon y Walmart (en blanco usa los de la compilación).',
        h4: 'Las apps abiertas reciben los cambios en segundos; las demás, la próxima vez que se abren.',
      },
      check: {
        c1: 'Escribe un anuncio y muéstralo: aparece en Esta noche. Ciérralo y cambia el texto: vuelve a aparecer.',
        c2: 'Agrega una nota a la tarjeta del plan de pago y abre Gustos y ajustes → Tu plan con una cuenta gratis: la nota está debajo de las ventajas.',
        c3: 'Desactiva los enlaces de utensilios y abre una receta que necesite uno: no hay enlaces para conseguirlo.',
      },
      needs: 'Las migraciones 0005_app_settings.sql y 0016_admin_controls.sql, y una cuenta de administrador.',
    },
    'quick-add': {
      name: 'Agregar rápido',
      where: 'Mi comida → Agregar comida',
      how: {
        h1: 'Escribe una lista como "2 cebollas, leche, media bolsa de espinacas, una docena de huevos" y cada alimento se agrega con su cantidad.',
        h2: 'También lee los detalles: "sin abrir", "consumir antes del 4/1", "úsalo pronto", tamaños y marcas.',
        h3: 'Dónde: Automático pone cada alimento donde suele ir (la leche en el refri, el arroz en la despensa), o elige Refri, Congelador o Despensa.',
      },
      check: {
        c1: 'Agrega "2 onions, milk, cream cheese best by Jan 4".',
        c2: 'Obtienes tres artículos: 2 cebollas, leche en el refri y queso crema con la fecha impresa (sin ~).',
      },
    },
    expiry: {
      name: 'Fechas de vencimiento estimadas',
      where: 'Mi comida, en cada artículo',
      how: {
        h1: 'Si no tiene fecha impresa, se estima según el tipo de alimento y dónde se guarda. Las estimaciones llevan ~ ("~3 días").',
        h2: 'Abrir algo acorta su fecha. Pasarlo al congelador la alarga.',
        h3: 'Lo que entra en tu margen de aviso (Gustos → Aviso de por vencer) queda fijo arriba, en "⏰ Por vencer".',
      },
      check: {
        c1: 'Agrega "pechuga de pollo" al refri: muestra unos 2 días, con ~.',
        c2: 'Tócala y elige "Pasar al congelador": la fecha salta a meses.',
      },
    },
    'item-actions': {
      name: 'Acciones de un artículo',
      where: 'Mi comida → toca un artículo',
      how: {
        h1: 'Usé la mitad deja la mitad (½ cebolla). Lo usé y Lo tiré quitan el artículo y lo anotan en tu historial de comida.',
        h2: 'Ya lo abrí / Sigue cerrado, Úsalo pronto, Pasar al refri/congelador/despensa, Poner fecha (la impresa), Editar (nombre, cantidad, categoría, marca, tamaño, notas) y Eliminar.',
        h3: 'Eliminar no anota nada en tu historial de comida; Lo usé y Lo tiré sí.',
      },
      check: {
        c1: 'Toca una cebolla y elige "Usé la mitad": ahora dice ½.',
        c2: 'Elige "Lo tiré": desaparece y aparece en Tirado en el Reporte de comida. Una barra pregunta "¿Qué pasó?" (Se echó a perder, Se me olvidó, No me gustó, Compré de más, u Omitir); la respuesta es opcional.',
      },
    },
    views: {
      name: 'Vistas, búsqueda y Seleccionar',
      where: 'Mi comida, arriba de la lista',
      how: {
        h1: 'Por categoría agrupa la comida por sección (frutas y verduras, lácteos, carne...). Refri / congelador / despensa la agrupa por lugar.',
        h2: 'Buscar filtra la lista mientras escribes.',
        h3: 'Seleccionar te deja elegir varios artículos y marcarlos de una vez como Usado, Tirado, Úsalo pronto, Abierto o Eliminar, o tocar "🍳 Cocinar con esto".',
      },
      check: {
        c1: 'Cambia entre las dos vistas.',
        c2: 'Toca Seleccionar, elige dos artículos y toca "Úsalo pronto": los dos pasan a Por vencer.',
      },
    },
    'cook-with': {
      name: 'Cocinar con esto',
      where: 'Mi comida → Seleccionar → elige alimentos → 🍳 Cocinar con esto',
      how: {
        h1: 'Muestra recetas que usan los alimentos que elegiste, para una comida (desayuno, comida, cena...) y un número de personas.',
        h2: 'Con la IA configurada, "Pedir ideas de recetas" pide recetas nuevas, con una nota opcional ("para niños, en un solo sartén"). Sin IA solo usa tus recetas guardadas y las incluidas en la app.',
        h3: 'Las alergias siempre se filtran.',
      },
      check: {
        c1: 'Selecciona huevos y espinacas, toca "Cocinar con esto" y elige Desayuno.',
        c2: 'Ves recetas que usan los dos. Toca "Pedir ideas de recetas" para ver ideas de la IA.',
      },
      needs: 'Las ideas con IA necesitan: {ai}',
    },
    'import-list': {
      name: 'Importar una lista',
      where: 'Mi comida → Importar una lista (barra lateral: Importar una lista)',
      how: {
        h1: 'Pega tus notas de cocina de Google Keep, Docs o Notas. Encabezados como "Refri", "Congelador" o "Despensa" indican dónde va cada cosa.',
        h2: 'De cada línea lee la cantidad, la marca, si está abierto o no, y la fecha y de qué tipo es (consumir antes de, caduca, empacado el).',
        h3: 'Las líneas de las que no está seguro quedan marcadas. "Corregir N problemas" te lleva por ellas una por una, o "Que lo intente la IA" las lee con IA.',
        h4: 'Desmarca lo que no quieras y toca "Importar N artículos".',
      },
      check: {
        c1: 'Pega "Fridge" en una línea y "Two cream cheese, unopened, best by January 4th 2027" en la siguiente.',
        c2: 'Toca "Leer mi lista": encuentra queso crema, 2, sin abrir, consumir antes del 4 de enero de 2027, en el refri.',
      },
      needs: '"Que lo intente la IA" necesita: {ai}',
    },
    'scan-barcode': {
      name: 'Escanear un código de barras',
      where: 'Mi comida → Escanear código de barras, ticket o foto de comida → Código de barras',
      how: {
        h1: 'Apunta la cámara a un empaque o escribe el número. El producto se busca en Open Food Facts (gratis, sin clave).',
        h2: 'Obtienes el nombre del producto, una mejor estimación de vencimiento según su categoría y la información nutricional por 100 g. Elige un nombre corto para guardarlo, así coincide con las recetas.',
        h3: 'Abajo, "Cenas fáciles con esto" muestra comidas de la tienda que usan el producto; para marcas propias de una tienda (Kirkland, Great Value...) primero las de esa tienda.',
        h4: 'Si no está en la base de datos, escribe qué es y agrégalo de todos modos.',
      },
      check: {
        c1: 'Escribe 0041190468836 y toca "Buscar". Aparece un producto con nombre y "Agregar a Mi comida".',
      },
      needs: 'La cámara funciona en la app del teléfono; en la web, escribir el número siempre funciona.',
    },
    'scan-receipt': {
      name: 'Escanear un ticket',
      where: 'Mi comida → Escanear código de barras, ticket o foto de comida → Ticket',
      how: {
        h1: 'Tómale una foto a un ticket (o elige una). La IA lo lee, descifra las abreviaturas ("BNLS CHKN BRST" → pechuga de pollo) y se salta lo que no es comida.',
        h2: 'Desmarca lo que no te vas a quedar y agrega el resto con un toque. Luego la pantalla dice cuántos se agregaron, con Ver gastos e Ir a Mi comida.',
        h3: 'Cuenta como una solicitud de IA del límite diario.',
        h4: 'También vuelve el precio de cada línea: después del cupón de esa línea, antes de impuestos, con el peso para lo que se vende por libra. Corrige un precio mal leído antes de agregar. Los precios van a la página de Gastos y a las estimaciones de costo; Mi comida se ve igual.',
      },
      check: {
        c1: 'Tómale una foto a un ticket del súper. Los alimentos vuelven como una lista que puedes marcar.',
        c2: 'Cada línea muestra su precio y el total de comida. Cambia uno, agrega la comida, y la página de Gastos muestra el precio que escribiste.',
      },
      needs: '{ai}',
    },
    'online-order': {
      name: 'Leer un pedido en línea',
      where: 'Mi comida → Escanear código de barras, ticket o foto de comida → Pedido en línea (o Gastos → Leer un pedido en línea)',
      how: {
        h1: 'Para el súper pedido en línea (Instacart, Walmart, Amazon Fresh...): abre el pedido en esa app, haz capturas de pantalla de la lista de productos y elige hasta 6 a la vez. No importa si las capturas se repiten; cada producto sale una vez.',
        h2: 'La IA enumera lo que se entregó: un reemplazo entra con su propio precio, y se dejan fuera los productos reembolsados o agotados, las tarifas, las propinas y los impuestos.',
        h3: 'La tienda se lee como "Safeway · Instacart", así los precios a domicilio quedan aparte de lo que cobra la misma tienda en persona.',
        h4: 'Las capturas se reducen primero en tu dispositivo, y todas juntas cuentan como una solicitud de IA. Luego funciona como un ticket: corrige cualquier precio, desmarca lo que no te vas a quedar y agrega el resto.',
      },
      check: {
        c1: 'Toca "Pedido en línea", luego "Elegir capturas", y elige dos capturas de un mismo pedido que se repitan en parte. Cada alimento vuelve una sola vez, con su precio.',
        c2: 'Agrégalos. La página de Gastos cuenta el pedido como una sola compra, bajo la tienda y la app de entregas.',
      },
      needs: '{ai}',
    },
    'photo-of-food': {
      name: 'Foto de comida',
      where: 'Mi comida → Escanear código de barras, ticket o foto de comida → Foto de comida',
      how: {
        h1: 'Tómale una foto a una repisa del refri, a la despensa o a tus compras sobre la barra (o elige una foto). La IA enumera los alimentos que ve, con cantidades aproximadas ("medio lleno", "como 1 lb") cuando se puede saber.',
        h2: 'La foto se reduce en tu dispositivo antes de enviarse, así sube rápido.',
        h3: 'No se agrega nada hasta que revisas la lista: desmarca, corrige nombres y cantidades, y elige refri, congelador o despensa. Luego cada alimento recibe una categoría y un vencimiento estimado, igual que con agregar rápido.',
        h4: 'Toma una foto del refri, otra del congelador y otra de la despensa, y elige Combinar o Reemplazar en cada una. Combinar pregunta si un alimento que ya está en tu lista es más de lo mismo o un reemplazo. Reemplazar vacía primero solo ese lugar.',
        h5: '¿Cambiaste de opinión? Deshacer, en Mi comida, deja la lista como estaba, durante 7 días o hasta que guardes otra foto.',
        h6: 'Cuenta como una solicitud de IA del límite diario; debajo de los botones dice "Te quedan N de M solicitudes de IA hoy".',
      },
      check: {
        c1: 'Toca "Foto de comida" y elige la foto de una repisa del refri. Vuelve una lista de alimentos con casillas y opciones de refri/congelador/despensa.',
        c2: 'Desmarca uno, cámbiale el nombre a otro y toca "Guardar en Mi comida". Solo los marcados aparecen en Mi comida, con fechas estimadas con ~.',
      },
      needs: '{ai}',
    },
    'voice-add': {
      name: 'Agregar por voz',
      where: 'Mi comida → Agregar comida → 🎤',
      how: {
        h1: 'Toca 🎤 junto a la caja de agregar rápido y di lo que compraste: "acabo de comprar pollo, dos pimientos y arroz". Las palabras aparecen mientras se escuchan.',
        h2: 'Lo que dijiste pasa por el lector de agregar rápido (frases como "acabo de comprar" se ignoran; "helado en el congelador" indica el lugar) y luego por la misma revisión que Foto de comida.',
        h3: 'Web: usa el reconocimiento de voz del navegador (Chrome, Edge, Safari); en navegadores sin él, 🎤 no aparece. Teléfonos: 🎤 abre una caja para usar el micrófono de dictado de tu teclado.',
      },
      check: {
        c1: 'En Chrome, toca 🎤, permite el micrófono y di "pollo, dos pimientos y arroz". Aparecen tres alimentos para revisar; toca Agregar.',
        c2: 'En un teléfono, toca 🎤, usa el micrófono del teclado y toca Revisar.',
      },
      needs: 'Web: un navegador con reconocimiento de voz y acceso al micrófono. No usa solicitudes de IA.',
    },
    leftovers: {
      name: 'Sobras',
      where: 'Receta → Lo cociné → ¿Sobró algo?  ·  Esta noche → Cómete primero tus sobras',
      how: {
        h1: 'Después de "Lo cociné", di cuántas porciones sobraron. Se guardan con un vencimiento de 4 días.',
        h2: 'Esta noche las muestra primero, con un botón "Me comí una". Las sobras nunca cuentan como ingredientes para otras recetas.',
      },
      check: {
        c1: 'Cocina una receta y elige "2 porciones" de sobras.',
        c2: 'Esta noche muestra "Cómete primero tus sobras". "Me comí una" deja 1.',
      },
    },
    'leftover-remix': {
      name: 'Dale otra vida a tus sobras',
      where: 'Esta noche → O conviértelo en…  ·  Receta → Lo cociné → Ideas para tus sobras',
      how: {
        h1: 'Convierte unas sobras en un platillo nuevo: pollo rostizado que sobró → arroz frito con pollo o quesadillas; chili que sobró → chili mac o papas al horno cargadas. También lo horneado: pastel que sobró → trifle o trufas de pastel; galletas → sándwiches de helado; pan, pan de plátano o rollos de canela → budín de pan o pan francés; arroz blanco → arroz con leche.',
        h2: 'Deduce qué puede reemplazar la sobra a partir de la receta de la que salió (su proteína principal, arroz, pasta, papas y frijoles) más una lista corta de tipos de platillo (chili, pollo rostizado, platillos de arroz, cerdo deshebrado, verduras asadas...). Las sopas, ensaladas y sándwiches se dejan como están. Lo horneado se queda entero: el pastel reemplaza pastel, las galletas, galletas, y un pan, bolillos, cuernitos, muffins o donas reemplazan pan (no pan pita, pan de ajo ni pan sin gluten).',
        h3: 'Una sobra dulce solo va en algo dulce (un postre, pan francés, hot cakes), y una salada nunca va en un postre: nada de arroz con leche con arroz frito con pollo ni de strata con pan de plátano. El arroz blanco y el pan simple sirven para ambos.',
        h4: 'Luego busca recetas incluidas, del banco y guardadas donde la sobra cubre uno o más ingredientes, ordenadas por lo poco que te faltaría. De 2 a 3 ideas por sobra, nunca el mismo platillo otra vez.',
        h5: 'Las alergias de quienes van a comer nunca se relajan: ninguna idea con un alérgeno, y ninguna en absoluto si la sobra misma tiene uno. Se saltan los platillos con un ingrediente que no te gusta.',
        h6: 'Si abres una idea y tocas "Lo cociné", se usa la sobra (más o menos una porción por cada porción del platillo nuevo) en vez de comida del refri.',
        h7: '16 recetas para sobras incluidas en la app (etiqueta remix) cubren lo que el banco de recetas no tiene, 3 de ellas dulces: trifle, trufas de pastel y sándwiches de helado. El budín de pan, el pan francés y la strata vienen del banco.',
      },
      check: {
        c1: 'Cocina una receta con pollo (p. ej. Chicken stir-fry) y guarda 2 porciones de sobras. Con arroz y huevos en Mi comida, Esta noche muestra "O conviértelo en…" con Chicken fried rice.',
        c2: 'Tócalo y luego "Lo cociné": la lista para confirmar muestra la sobra como usada.',
        c3: 'Pon una alergia al huevo (Gustos) y revisa que Chicken fried rice ya no esté entre las ideas.',
        c4: 'Hornea Thick chocolate chip cookies (Crumbl-style) y guarda 4 porciones de sobras. Con helado en Mi comida, "O conviértelo en…" muestra Ice cream sandwiches from leftover cookies, y ningún platillo salado.',
      },
    },
    'share-kitchen': {
      name: 'Compartir lo que hay en mi cocina',
      where: 'Mi comida → Compartir lo que hay en mi cocina',
      how: {
        h1: 'Abre el menú para compartir del teléfono (mensaje, correo...) con una lista de tu comida.',
      },
      check: {
        c1: 'Tócalo: se abre el menú para compartir con tu comida en la lista.',
      },
    },
    suggestions: {
      name: 'Puedes preparar',
      where: 'Esta noche',
      how: {
        h1: 'Ordena las recetas que puedes preparar con lo que tienes. Primero va la comida que está por vencer, luego lo que te gusta, tus calificaciones y tus restaurantes favoritos. Lo que no te gusta baja; las alergias nunca se muestran.',
        h2: 'Las recetas vienen de la biblioteca incluida en la app, del banco de recetas compartido, de las recetas que guardaste o agregaste, y de ideas de la IA.',
        h3: 'Cada tarjeta dice por qué ("usa tus espinacas antes de que se echen a perder") y lleva etiquetas: 🔖 Quiero cocinarla, Sin receta, Idea nueva, Tu receta, Estilo Chipotle, Comida de Trader Joe\'s, YouTube.',
        h4: 'Lo básico (Gustos → Siempre tengo) se da por hecho y no cuenta como ingrediente.',
      },
      check: {
        c1: 'Agrega espinacas que vencen mañana. Una receta con espinacas sube al primer lugar, con "usa tus espinacas" entre sus razones.',
      },
    },
    filters: {
      name: 'Filtros',
      where: 'Esta noche, arriba de las sugerencias',
      how: {
        h1: 'Tiempo: 15, 30, 45 minutos, o Cualquiera. Ingredientes: 2, 3, o Cualquiera.',
        h2: 'Compras: Lo que tengo, o Hasta 1, 2 o 3. Si permites comprar, las sugerencias se agrupan según cuántas cosas comprarías, de más a menos, para que veas qué te abre ese artículo extra.',
        h3: 'Comida: Desayuno, Comida, Cena o Cualquiera. Empieza según la hora (desayuno antes de las 11, comida antes de las 3 de la tarde, luego cena); toca Desayuno en la noche para desayunar de cena. Tipo de receta: alto en proteína, vegetariano, ligero y saludable, reconfortante, apto para bebés, sopa y guisado, ensalada, pasta y fideos, bowl, sándwich, wrap y taco, mariscos, y cómo se prepara: Sin cocinar, Sin horno, Microondas (las mismas reglas que esas Colecciones). "Hecho con…", al lado, elige recetas por aparato (ver Búsqueda de recetas).',
        h4: 'Con un límite de tiempo, un platillo del banco de recetas se cambia por su versión de 20 minutos si la tiene. Con Alta en proteína, por su versión alta en proteína.',
        h5: 'Cuando ya marcaste tus utensilios de cocina, el chip "Solo recetas con mis utensilios" oculta las recetas que piden utensilios que no tienes (ver Filtro de utensilios).',
        h6: 'El tiempo incluye las esperas largas que necesita una receta antes de poder comer, de una hora o más, cuando sus minutos no las cuentan: congelar, refrigerar, remojar, leudar, marinar. Un helado de 10 minutos que se congela 24 horas muestra "10 min + congelar 24 h", no cuenta como rápido y sale del filtro de 15 minutos. Si la espera es de toda la noche o de 6 horas o más, su tarjeta en Esta noche dice "Empieza un día antes: congelar 24 h" en lugar de "Listo en 10 min" (src/domain/waitTime.ts).',
      },
      check: {
        c1: 'Elige 15 min: cada tarjeta dice 15 min o menos, sin espera de "+ congelar" ni "+ refrigerar".',
        c2: 'Elige "Hasta 2" en Compras: aparecen los grupos "Compra 2 cosas", "Compra 1 cosa" y "Listo ya".',
        c3: 'Abre Esta noche en la noche: Comida está en Cena y no aparecen avena ni hot cakes. Toca Desayuno: aparecen.',
        c4: 'Abre una receta de Ninja Creami (Colecciones, o /recipe/ninja-creami-mango-sorbet en la web): dice "10 min + congelar 24 h".',
      },
    },
    'ai-ideas': {
      name: 'Ideas con IA',
      where: 'Esta noche → ✨ Ideas nuevas, y Pide algo específico',
      how: {
        h1: 'Cuando pocas sugerencias son buenas coincidencias (el número que se pone en esta pantalla Admin), Esta noche ofrece "✨ Ideas nuevas".',
        h2: '"Pide algo específico" siempre está: Ligera / Clásica / Abundante, más una petición ("un bowl estilo Chipotle barato").',
        h3: 'Cuando un grupo "Compra N cosas" tiene menos de 3 recetas, "✨ Buscar ideas que necesiten N más" pide recetas que necesiten exactamente esa cantidad de cosas.',
        h4: 'Envía tu comida, tus gustos y las alergias (de quienes van a comer). Los resultados se revisan otra vez contra las alergias. Las ideas se guardan como borradores en el banco de recetas cuando el servidor tiene SUPABASE_SECRET_KEY.',
      },
      check: {
        c1: 'Escribe "algo creativo" en Pide algo específico y toca "Ideas nuevas". Aparecen tarjetas nuevas con la etiqueta "Idea nueva".',
      },
      needs: '{ai}',
    },
    'use-soon': {
      name: 'Úsalo pronto, y Congélalo',
      where: 'Esta noche → Úsalos pronto',
      how: {
        h1: 'Muestra la comida que entra en tu margen de aviso (Gustos → Aviso de por vencer).',
        h2: '"Congélalo" aparece para comida del refri que se congela bien y está por echarse a perder (carne, pescado...), no para hojas verdes, huevos ni salsas. Pasa el artículo al congelador con una fecha nueva.',
        h3: 'El pan, los muffins y la bollería a temperatura ambiente también muestran "Congélalo".',
        h4: 'Los horneados se conservan a su propio ritmo (src/domain/bakeKeeping.ts). Después de "Lo cociné" en un horneado o postre, "¿Sobró algo?" dice cuánto dura y dónde: las galletas 5 días a temperatura ambiente, el pan de plátano 4, los muffins 3, el pay de queso 5 en el refri, los pays de crema y los pudines 3 (y no se congelan). "❄️ Al congelador" las guarda en el congelador (la mayoría de los horneados 3 meses, el pay de queso 2). En las recetas de galletas, "¿Congelaste masa para después?" guarda bolitas de masa en el congelador por 3 meses, con cómo hornearlas congeladas.',
        h5: 'En "Primero acábate tus sobras", un horneado por echarse a perder muestra "Congélalo", con su propio tiempo en el congelador.',
      },
      check: {
        c1: 'Agrega "carne molida" al refri. Aparece aquí con "Congélalo". Tócalo: pasa al congelador.',
        c2: 'En Chocolate chip cookies toca "Lo cociné" y luego Confirmar. "¿Sobró algo?" dice que se conservan 5 días a temperatura ambiente, o 3 meses en el congelador. Toca "12 bolitas" en "¿Congelaste masa para después?" y luego "6 porciones". En Mi comida aparecen las galletas en la despensa por 5 días y la masa en el congelador por 3 meses.',
      },
    },
    'seasonal-picks': {
      name: 'De temporada',
      where: 'Esta noche → 🍃 De temporada (pantallas anchas: columna derecha); Colecciones → 🍃 De temporada',
      how: {
        h1: 'De 4 a 8 recetas del banco, incluidas y guardadas que usan frutas y verduras de temporada este mes, según una tabla fija por mes para EE. UU. (src/domain/seasonal.ts). Sin IA y sin conexión.',
        h2: 'Primero van las recetas que casi puedes preparar con Mi comida, luego las más de temporada: cuenta cada ingrediente de temporada que se necesita, más la comida reconfortante de la época (sopas y guisos de noviembre a febrero, asados y ensaladas de junio a agosto, repostería navideña del 20 de noviembre a fin de diciembre).',
        h3: 'Colecciones tiene una opción 🍃 De temporada que deja en cada colección solo recetas de temporada. La página de la receta muestra un pequeño 🍃 junto a los ingredientes de temporada.',
        h4: 'Se dejan fuera las recetas con un alérgeno para quienes van a comer.',
      },
      check: {
        c1: 'En diciembre, Esta noche muestra "De temporada" con platillos de invierno (sopas, calabaza, kale, cítricos) y la lista de frutas y verduras del mes.',
        c2: 'Agrega a Mi comida los ingredientes de una de ellas: sube al primer lugar con "Puedes prepararla ya".',
        c3: 'Toca Ver todo: se abre Colecciones con 🍃 De temporada activado. Tócalo otra vez para ver todo.',
        c4: 'Abre una receta con brócoli o camote: aparece un 🍃 junto a él.',
      },
    },
    'worth-picking-up': {
      name: 'Vale la pena comprar',
      where: 'Esta noche → Vale la pena comprar (solo con Compras: Lo que tengo)',
      how: {
        h1: 'El ingrediente que te abriría más recetas, con las recetas que te abre. "+ Lista" lo agrega a la lista de compras.',
        h2: 'Primero salen los tres mejores. "Ver todo por categoría" muestra el resto (hasta 30) bajo las secciones de Mi comida: Verduras, Lácteos y huevos, Carne y mariscos, etc.',
      },
      check: {
        c1: 'Toca "+ Lista" en uno: aparece en la lista de compras con "abre N recetas".',
        c2: 'Toca "Ver todo por categoría": los ingredientes aparecen bajo encabezados de sección, el mejor primero.',
      },
    },
    'you-might-like': {
      name: 'Te podría gustar',
      where: 'Esta noche → Te podría gustar',
      how: {
        h1: 'Alimentos parecidos a los que te gustan ("chalotes, porque te gusta la cebolla"), con la razón.',
        h2: 'Después de pedir ideas a la IA, aquí también aparece lo que la IA sugiere "probar después".',
      },
      check: {
        c1: 'Agrega "cebolla" a lo que te gusta en Gustos. Aquí aparece un alimento relacionado.',
      },
    },
    'cooking-for': {
      name: 'Cocinar para',
      where: 'Esta noche → Cocinar para (en un hogar, o cuando agregas a alguien en Personas sin cuenta)',
      how: {
        h1: 'Todos evita las alergias de cada miembro. Solo yo evita solo las tuyas. O elige personas específicas.',
        h2: 'La línea "Evitando: …" muestra qué alergias se están aplicando. Aplica a las sugerencias, las ideas con IA, Quiero cocinarla y la lista de compras.',
      },
      check: {
        c1: 'Con un miembro que tiene alergia al cacahuate, elige Todos: "Evitando" incluye cacahuate.',
      },
      needs: 'Un hogar con más de un miembro, o una persona sin cuenta (Hogar → Personas sin cuenta).',
    },
    'people-profiles': {
      name: 'Personas sin cuenta (niños y quisquillosos)',
      where: 'Hogar → Personas sin cuenta',
      how: {
        h1: 'Agrega personas sin cuenta, casi siempre niños: nombre, alergias, alimentos que no le gustan, tamaño de porción (adulto, adolescente, niño, niño pequeño) y "Prefiere sin picante". Funciona sin iniciar sesión; en un hogar cualquier miembro puede editarlas y todos ven el cambio.',
        h2: 'Aparecen en Cocinar para, en Esta noche, junto a los miembros, y en la opción Cocina de cada plato en Plan: también pueden cocinar, y su recordatorio te llega a ti. Sus alergias siempre se evitan: en Esta noche, el plan de la semana, las colecciones y en todos lados.',
        h3: 'Lo que no le gusta y "Prefiere sin picante" solo bajan las recetas en la lista, con una nota como "A Sam no le gustan los champiñones" o "Picante: Mia lo prefiere sin picante", así que igual puedes elegirlas. Picante significa una etiqueta de picante o un ingrediente que pica (chile, jalapeño, sriracha…).',
        h4: 'Los tamaños de porción (1, 1.25, 0.6, 0.4 de una porción de adulto) se suman para saber cuántas porciones necesitas. Una receta se abre con un tamaño de tanda que alcanza para todos y dice cuántas sobras esperar. Tú y los demás miembros ponen su propia porción y si prefieren sin picante en Gustos → Tu porción; lo que no les gusta también sale de su pestaña Gustos.',
      },
      check: {
        c1: 'Agrega a "Sam", niño, alérgico al cacahuate, no le gustan los champiñones, prefiere sin picante. En Esta noche, Cocinar para muestra a Sam, "Evitando: cacahuate" y "Más abajo: A Sam no le gustan los champiñones".',
        c2: 'Una receta con champiñones muestra "A Sam no le gustan los champiñones" en rojo. Una receta de 2 porciones para ti y Sam (1.6 porciones) abre en Tanda sencilla; si Sam es Adolescente (2.25 porciones) abre en Doble, con más o menos 1 porción de sobras.',
      },
      needs: 'Para compartir las personas y lo que no les gusta a los miembros con el hogar: la migración 0010_household_people.sql. Antes de correrla, las personas se quedan en cada dispositivo y se suben después.',
    },
    'tonight-extras': {
      name: 'Nutrición de hoy y datos de tu comida',
      where: 'Esta noche, hasta abajo',
      how: {
        h1: '"Hoy: ≈1,450 kcal · 98 g de proteína de 130 g" suma las comidas que registraste hoy con "Lo cociné".',
        h2: '"Aprovechaste N de M artículos antes de que se echaran a perder" lleva al Reporte de comida.',
      },
      check: {
        c1: 'Cocina una receta con "Lo cociné". Aparece la línea de Hoy.',
      },
    },
    'money-saved': {
      name: 'Dinero ahorrado vs. comida para llevar',
      where: 'Esta noche, cerca del final  ·  Reporte de comida  ·  Página de la receta y Mis recetas (costo por porción)',
      how: {
        h1: '"Ahorraste ≈$38 este mes vs. comida para llevar" compara cada comida que registraste con "Lo cociné" (una porción cada una) contra una comida para llevar, este mes y desde siempre. "Cómo se calcula" lo explica.',
        h2: 'El costo en casa sale de una tabla incluida de precios aproximados del súper en EE. UU. (src/domain/cost.ts), con un respaldo por grupo de alimentos. Sin precios en vivo ni llamadas de pago. Cada cifra lleva ≈ porque es una estimación.',
        h3: 'La comida para llevar se calcula en ≈$15 por porción (60% de eso para comidas sin receta, como sándwiches). Las recetas que imitan a un restaurante usan su propia cifra de "como $N más barato". Cambia el precio de la comida para llevar en Gustos y ajustes → Tu meta.',
        h4: 'Las páginas de receta muestran "≈$2.40 por porción · ≈$9.60 por 4"; Mis recetas muestra el costo por porción. El Reporte de comida agrega el dinero desperdiciado en comida tirada.',
        h5: 'Los básicos de repostería también están en la tabla: harina, azúcar, mantequilla, huevos, chispas de chocolate, cacao, vainilla, crema para batir, queso crema, leche condensada y más, con precio según la cantidad ("2¼ tazas", "4 paquetes de 8 oz", "1 taza + 2 cdas"). La sal y el agua cuentan como gratis.',
      },
      check: {
        c1: 'Cocina una receta con "Lo cociné". La tarjeta de dinero ahorrado aparece en Esta noche.',
        c2: 'Cambia el precio de la comida para llevar en Gustos y ajustes: la cifra cambia.',
        c3: 'Marca un artículo como Tirado: el Reporte de comida muestra una cifra en dólares "desperdiciada".',
        c4: 'Abre Chocolate chip cookies: como $0.20 por galleta. Abre Original cheesecake (Cheesecake Factory-style): como $1.50 por rebanada.',
      },
    },
    'budget-mode': {
      name: 'Modo presupuesto',
      where: 'Gustos y ajustes → Modo presupuesto  ·  Esta noche y Mis recetas ("💵 Comer barato")  ·  Plan de la semana y Lista de compras (barra de presupuesto)',
      how: {
        h1: 'Viene apagado. Actívalo y, si quieres, elige un presupuesto semanal para el súper ($50–$200). Se guarda en el perfil solo en este dispositivo; nada se envía a Supabase.',
        h2: 'Las sugerencias y el plan de la semana suben las cenas más baratas. Solo cuenta lo que todavía tendrías que comprar, así que las recetas que aprovechan tu refri cuentan como más baratas (src/domain/budget.ts, sobre la tabla de precios de cost.ts). El impulso tiene un tope, así que la comida por vencer sigue yendo primero.',
        h3: '"💵 Comer barato" en Esta noche y Mis recetas ordena por costo por porción, de menor a mayor (primero lo que gastarías, luego el costo total).',
        h4: 'Las tarjetas de receta muestran "como $2.40/porción (est.)". En el plan de la semana, "Para comprar esta semana" y la lista de compras muestran "Como $32 de $75 esta semana (est.)" con una barra tranquila: un paquete típico de cada artículo, contado una vez. Si te pasas, la barra se pone ámbar, sin advertencias.',
        h5: 'Con tickets escaneados esta semana (desde el domingo), la barra empieza por lo que de verdad gastaste: "Gastado $62 de $75 esta semana · aprox. $18 más en la lista". La parte oscura es lo gastado; la clara, lo que falta comprar.',
      },
      check: {
        c1: 'Gustos y ajustes → Modo presupuesto → Activado, y elige $75.',
        c2: 'Esta noche: las tarjetas muestran "como $X/porción (est.)", y la opción 💵 Comer barato pone primero lo más barato.',
        c3: 'Plan de la semana y Lista de compras: aparece la barra "Como $X de $75 esta semana (est.)". Apaga el Modo presupuesto: desaparece.',
        c4: 'Escanea un ticket (o escribe un precio en la página de Gastos). La barra ahora dice "Gastado $X de $75 esta semana".',
      },
    },
    'recipe-page': {
      name: 'Página de la receta',
      where: 'Toca cualquier receta',
      how: {
        h1: 'Versiones Ligera / Clásica / Abundante con calorías por porción. Ligera cambia ingredientes (res → pavo, crema → yogur griego) y agrega verduras; Abundante duplica la proteína. Nunca agrega un alérgeno ni te manda a comprar algo para un cambio. Tu meta (Gustos) elige la versión predeterminada.',
        h2: 'Por porción: calorías, proteína, carbohidratos, grasa. Los platillos del banco de recetas tienen datos nutricionales reales; los demás son estimaciones aproximadas.',
        h3: 'El tamaño de tanda o las porciones ajustan las cantidades, en unidades de EE. UU. o métricas (ver "Unidades de EE. UU. o métricas"). Los ingredientes muestran lo que tienes y lo que te falta; "Agregar N que faltan a la lista de compras".',
        h4: 'Tiene un enlace al sitio web o al video de donde salió.',
      },
      check: {
        c1: 'Abre una receta y cambia a Ligera: cambian los ingredientes y las calorías.',
        c2: 'Toca "Agregar N que faltan a la lista de compras": aparecen en la lista.',
      },
    },
    'i-made-this': {
      name: 'Lo cociné, y calificaciones',
      where: 'Página de la receta → Lo cociné',
      how: {
        h1: 'Antes de confirmar, muestra qué se va a descontar de Mi comida (y cuánto). Luego pregunta por las sobras.',
        h2: 'Califícala de 1 a 5 estrellas. Las calificaciones influyen en lo que se sugiere; con 4 o 5 estrellas pasa a Favoritas.',
        h3: 'La comida cuenta para la nutrición de hoy en Esta noche.',
      },
      check: {
        c1: 'Toca "Lo cociné" → Confirmar. Los ingredientes salen de Mi comida.',
        c2: 'Dale 5 estrellas: aparece en Favoritas en Mis recetas.',
      },
    },
    'cook-mode': {
      name: 'Modo cocina',
      where: 'Página de la receta → Empezar a cocinar',
      how: {
        h1: 'Pantalla completa, un paso a la vez con letra grande, con Atrás y Siguiente (o desliza en el teléfono) y "Paso 3 de 7".',
        h2: 'Primero, una lista de ingredientes para ir marcando, con las cantidades de la tanda que elegiste y los cambios que escogiste.',
        h3: 'Los pasos que mencionan un tiempo ("hierve a fuego lento 10 minutos", "hornea 25–30 min") tienen un temporizador que se inicia con un toque. Si es un rango, cuenta el tiempo más corto. Pueden correr varios temporizadores a la vez en la barra de arriba; cuando uno termina, el teléfono vibra (el navegador suena) y aparece un aviso.',
        h4: 'La pantalla se mantiene encendida mientras el modo cocina está abierto, donde el dispositivo o el navegador lo permiten.',
        h5: 'El último paso termina con "Lo cociné", que te regresa al flujo de Lo cociné de la página de la receta (Mi comida, sobras, calificación).',
        h6: 'Las ideas rápidas y las recetas sin pasos muestran los ingredientes y un solo paso, "Júntalo todo".',
      },
      check: {
        c1: 'Abre una receta, pon una tanda de 2x y toca "Empezar a cocinar": la lista muestra las cantidades al doble.',
        c2: 'Ve a un paso con tiempo e inicia su temporizador: corre en la barra. Inicia otro: corren los dos.',
        c3: 'En el último paso toca "Lo cociné": vuelves a la página de la receta con "¿Actualizar tu comida?" abierto.',
      },
    },
    'units-scaling': {
      name: 'Unidades de EE. UU. o métricas, y cualquier número de porciones',
      where: 'Página de la receta → Tamaño de tanda y Porciones; Gustos y ajustes → Unidades',
      how: {
        h1: 'Unidades: EE. UU. (tazas, oz, lb, °F) o Métricas (g, ml, °C). Hasta que elijas, sigue la región del teléfono o del navegador: EE. UU. (y Liberia y Myanmar) usan unidades de EE. UU., el resto del mundo métricas. Se guarda con tu perfil en este dispositivo.',
        h2: 'La página de la receta y el modo cocina muestran las cantidades y el texto de los pasos en tus unidades. Los volúmenes se convierten a volúmenes y los pesos a pesos. Las tazas pasan a gramos solo en alimentos con un peso estable por taza (harina, azúcares, mantequilla, arroz crudo, avena, cacao, miel, queso y algunos más, en src/domain/units.ts); lo demás se queda como volumen. Las cucharaditas y cucharadas se quedan como cucharas hasta un cuarto de taza.',
        h3: 'Las temperaturas del horno en los pasos se convierten: "350°F" → "175°C" (al múltiplo de 5 °C más cercano), "200°C" → "400°F" (al múltiplo de 25 °F más cercano). Las temperaturas de la comida ("165°F por dentro") se convierten al grado.',
        h4: 'Porciones: el selector de tanda sigue haciendo 2x, 3x...; a su lado, un selector de porciones elige cualquier número (de 1 a 48), incluso menos de lo que rinde la receta. Las cantidades se redondean a algo que puedas medir: ¼, ⅓, ½ taza, media cucharada, huevos, dientes y rebanadas enteros, pasos de 5 o 10 g. "Al gusto", "un puñado" y similares se quedan como están.',
        h5: 'Solo cambia lo que se muestra: la receta guardada nunca cambia, y la comparación con Mi comida usa los ingredientes originales. "Lo cociné" descuenta de Mi comida la cantidad habitual multiplicada por porciones ÷ porciones de la receta.',
        h6: 'Horneados: en otro tamaño, la tarjeta de pasos y el modo cocina dicen qué molde usar y cómo cambia el tiempo, según el molde de los pasos de la receta (src/domain/pans.ts). Los brownies al doble pasan de un molde de 8x8 a uno de 9x13 con más o menos el tiempo de siempre; un pan de molde al doble son dos panes; los muffins cuentan cavidades y moldes; las galletas se hornean en más tandas; los pasteles de capas siguen en capas; los pays solo se multiplican. Los huevos de un horneado conservan la mitad (1½ huevos), con una nota para medir medio huevo.',
        h7: 'Hornear por peso: en Unidades, "Hornear por peso (gramos)", o el botón "⚖️ Gramos para hornear" en cualquier horneado o postre. Sus ingredientes, pasos y el modo cocina muestran entonces en gramos la harina, los azúcares, la mantequilla, el cacao, la avena, las nueces, el chocolate y otros alimentos con un peso estable por taza (de la tabla de pesos de King Arthur), y cualquier oz o lb. Los líquidos, los huevos y las cucharaditas se quedan como están; las recetas saladas no cambian.',
      },
      check: {
        c1: 'Gustos y ajustes → Unidades → Métricas. Abre una receta con tazas de harina o azúcar: aparecen en gramos, y la leche en ml. Un paso con "350°F" dice "175°C".',
        c2: 'Vuelve a EE. UU.: la receta se lee exactamente como está escrita.',
        c3: 'En una receta de 4 porciones toca dos veces el + de Porciones (6 porciones): 2 huevos pasan a 3, ⅓ de taza pasa a ½ taza. Toca "Empezar a cocinar": la lista coincide.',
        c4: 'Toca el − de Porciones hasta 1: las cantidades se reducen y se redondean (¼ cdita, 1 huevo), y "al gusto" se queda igual.',
        c5: 'Abre Fudgy cocoa brownies y elige una tanda de 2x: arriba de los pasos, "Molde: usa un molde de 9x13 pulgadas en lugar de un molde de 8x8 pulgadas." Abre el pan de plátano y baja a la mitad de porciones: dos moldes mini, empieza a revisar a la mitad del tiempo, y ½ huevo con cómo medirlo.',
        c6: 'En Fudgy cocoa brownies toca "⚖️ Gramos para hornear": la mantequilla aparece en 115 g, el azúcar en 200 g, el cacao en 28 g y la harina en 63 g; los huevos, la vainilla y las cucharaditas no cambian. Toca "Empezar a cocinar": la lista muestra los mismos gramos.',
      },
    },
    'dark-mode': {
      name: 'Modo oscuro',
      where: 'Gustos y ajustes → Apariencia',
      how: {
        h1: 'Sistema (la opción predeterminada) sigue la configuración del teléfono o del navegador y cambia con ella, incluso con la app abierta. Claro y Oscuro siempre usan ese aspecto.',
        h2: 'Se guarda con tu perfil solo en este dispositivo; no se comparte con tu hogar. En la web el navegador también recuerda tu elección, así que la página abre con los colores correctos antes de que carguen tus datos.',
        h3: 'Todas las pantallas, la barra de pestañas y los encabezados, la barra lateral de escritorio, las ventanas emergentes, el modo cocina y la página de invitación usan los mismos colores (src/components/theme.ts). El texto cumple el contraste WCAG AA en ambos aspectos (lo revisa __tests__/theme.test.ts).',
        h4: 'La página pública de receta que compartes (/r/…) sigue la configuración del navegador de quien la visita.',
      },
      check: {
        c1: 'Gustos y ajustes → Apariencia → Oscuro: toda la app se oscurece al instante, sin recargar. Esta noche, Mi comida, la Lista, el Plan, una receta y el modo cocina se leen bien.',
        c2: 'Toca Claro: vuelve el aspecto claro. Toca Sistema y cambia tu teléfono o computadora a modo oscuro: la app lo sigue.',
        c3: 'Con Oscuro elegido, recarga la página web: abre en oscuro, sin destello blanco.',
      },
    },
    'high-protein': {
      name: 'Alta en proteína',
      where: 'Gustos y ajustes → Primero la proteína  ·  las versiones de una receta',
      how: {
        h1: 'Alta en proteína significa 30 g o más por porción (25 g en el desayuno), según la nutrición de la propia receta o, si no, la estimación por las cantidades de sus ingredientes.',
        h2: 'Primero la proteína (apagada al inicio) pone primero los platos altos en proteína en Esta noche, el plan semanal y la preparación de comidas, sin ocultar nada, y las recetas se abren en su versión alta en proteína.',
        h3: 'El chip "Alta en proteína · 38 g" bajo las versiones de una receta es una versión con reglas, gratis: más de la proteína del plato, cambios e ingredientes con proteína, nunca un alérgeno ni algo que no te gusta.',
        h4: '"Versión alta en proteína con IA" (del plan de pago al inicio) le pide a Claude reescribir un plato principal que no llega para que llegue, guarda la receta nueva en tus recetas, marcada, y la abre.',
      },
      check: {
        c1: 'Activa Primero la proteína. Esta noche muestra "38 g de proteína" en las tarjetas y pone primero los platos altos en proteína.',
        c2: 'Abre un plato de pasta o arroz con menos de 30 g. Con el plan de pago, toca "Versión alta en proteína con IA": se abre una receta nueva con unos 30 g o más por porción y una nota con los cambios. En el plan gratis, el botón es un candado.',
      },
      needs: '{ai}',
    },
    'baby-friendly': {
      name: 'Apto para bebés',
      where: 'Esta noche y Plan de la semana → Tipo de receta → Apto para bebés  ·  Colecciones → Aptas para bebés  ·  una receta → nota Apto para bebés',
      how: {
        h1: 'Platos que una familia puede compartir con un bebé de 6 meses o más que ya come sólidos. Un solo conjunto de reglas para bebés y niños pequeños: el más estricto, así que sirve para los dos (src/domain/baby.ts).',
        h2: 'Nunca: miel, chile o salsa picante, alcohol o cafeína, nueces enteras, palomitas y otros riesgos de atragantamiento, pescado crudo o salsas con huevo crudo, pescado con mucho mercurio, postres, más de una cucharadita por porción de azúcar o de salsa salada, carnes procesadas saladas, ni ensaladas de hojas crudas. Las especias suaves están bien.',
        h3: 'Los cambios pequeños están bien y salen como consejos en la nota Apto para bebés de la receta: aparta la porción del bebé antes de salar, deja fuera las hojuelas de chile, corta las uvas en cuartos, deshebra el pollo. La nota menciona los alérgenos comunes (huevo, lácteos, cacahuate…) en vez de descartarlos.',
        h4: 'La búsqueda también lo encuentra ("bebé", "para bebés", "alimentación complementaria", "baby"), y la colección Aptas para bebés pone primero los platos más sencillos.',
        h5: 'Los platos del banco de recetas también pueden llevar una revisión única de Claude: su "no" quita la etiqueta, su "sí" igual tiene que pasar las reglas, y puede agregar consejos. Tus propias recetas y las ideas de IA se revisan solo con las reglas; editar una receta quita su revisión.',
      },
      check: {
        c1: 'En Esta noche, elige Apto para bebés en Tipo de receta: no salen recetas con miel, picantes ni postres.',
        c2: 'Abre una de ellas: la nota Apto para bebés aparece debajo de los ingredientes. Toca "Ver consejos para el bebé" para ver los consejos y los alérgenos.',
        c3: 'En Colecciones, busca "bebé": salen la colección Aptas para bebés y sus recetas.',
      },
    },
    'ingredient-swaps': {
      name: 'Cambios de ingredientes',
      where: 'Página de la receta → Ingredientes (debajo de lo que te falta)',
      how: {
        h1: 'Para un ingrediente que te falta, sugiere un cambio con comida que ya tienes, p. ej. "¿No tienes buttermilk? Usa leche + limón (tienes los dos)", con una proporción y un consejo. Más de 70 cambios comunes (src/domain/swaps.ts).',
        h2: 'Solo cambios cuyos alimentos están todos en Mi comida o en lo básico. Nunca uno con un alérgeno para quienes van a comer, ni algo que no te gusta. Si ninguno funciona, te dice qué podrías comprar para el cambio.',
        h3: 'Toca un cambio para usarlo: el ingrediente cuenta como cubierto para "Agregar lo que falta a la lista de compras" y el modo cocina, y "Lo cociné" descuenta de Mi comida los alimentos del cambio. Los cambios duran solo esta visita.',
      },
      check: {
        c1: 'Ten leche y un limón, sin buttermilk. Abre una receta con buttermilk y toca el cambio. Dice "cambiado" y "Agregar lo que falta" no lo agrega.',
        c2: 'Pon una alergia a los lácteos: el cambio con leche ya no aparece.',
        c3: 'Toca "Lo cociné": la leche y el limón están en la lista de cambios.',
      },
    },
    'my-recipes': {
      name: 'Mis recetas',
      where: 'Gustos y ajustes → Mis recetas (barra lateral: Mis recetas)',
      how: {
        h1: '🔖 Quiero cocinarla: tus marcadores. Cada una dice lo que todavía le falta ("Lista ya", "Faltan 2: pan, queso"); las que puedes preparar van primero. Lo que tenga un alérgeno para quienes van a comer se marca y va al final. ✕ la quita.',
        h2: '♥ Me gusta alimenta tu perfil de gustos. Favoritas son las de 4 o 5 estrellas. Guardadas tiene las recetas que agregaste, importaste o guardaste de la IA. También calificadas tiene el resto.',
        h3: 'Los marcadores no cambian las sugerencias; lo que te gusta y las calificaciones sí. Esta noche muestra hasta tres marcadores que puedes preparar ya o con una cosa más.',
      },
      check: {
        c1: 'Marca una receta con Quiero cocinarla. Aparece en Quiero cocinarla, con lo que le falta.',
      },
    },
    'recipe-search': {
      name: 'Búsqueda de recetas y filtro "Hecho con"',
      where: 'Colecciones → buscador arriba; Esta noche y Plan de la semana → Buscar recetas; "Hecho con…" en Colecciones, Esta noche y Plan de la semana',
      how: {
        h1: 'Un solo buscador encuentra colecciones y recetas por nombre, ingrediente, cocina, etiqueta y utensilio: "pollo", "italiana", "sin cocinar", "microondas", "freidora de aire", "procesador de alimentos". Las marcas funcionan: Vitamix, Blendtec y "high-speed" son la licuadora de alta potencia; Creami la Ninja Creami; Instant Pot la olla de presión; Crock-Pot la olla de cocción lenta; Blackstone la plancha para exterior; KitchenAid la batidora de pedestal (src/domain/search.ts).',
        h2: 'Funciona en este dispositivo con las recetas ya descargadas: sin servidor, sin conexión, con una pausa corta mientras escribes, un botón para borrar (✕) y un mensaje de "Nada coincide".',
        h3: '"Hecho con" filtra por aparato, cada uno con su número ("Ninja Creami · 15"), de más a menos. Elegir varios significa cualquiera de ellos. En Colecciones se combina con la búsqueda y las opciones Sin cocinar / Sin horno / Microondas; en Esta noche y el Plan de la semana está junto a "Tipo de receta". Se abre como un cuadro en el centro de la pantalla. En Esta noche solo cuenta las ideas de esta noche, así que su cuadro también enlaza a todas las recetas por aparato en Colecciones.',
        h4: 'Elegir un aparato que no marcaste en Mis utensilios de cocina gana sobre "Solo recetas con mis utensilios": esas recetas se muestran, con una nota que lo explica.',
        h5: 'Colecciones también tiene una colección por aparato con 8 o más recetas: Freidora de aire, Instant Pot, Olla de cocción lenta, Vitamix y licuadoras de alta velocidad, Ninja Creami, Procesador de alimentos, Sous vide, Plancha para exteriores, Wafflera, Batidora de pedestal, Ahumador y más. Nunca para sartenes ni moldes.',
        h6: 'Buscar recetas en Esta noche y el Plan de la semana tiene su propio selector "Buscar por aparato": todas las recetas hechas con ese aparato, sin importar los filtros de esta noche ni lo que tienes. Se muestran las 5 primeras, con un enlace a todas en Colecciones.',
      },
      check: {
        c1: 'Abre Colecciones y escribe "vitamix", luego "creami", luego "sin cocinar": cada una muestra la colección y las recetas que coinciden. Escribe "zzz": "Nada coincide" con un botón para borrar.',
        c2: 'En Colecciones elige Ninja Creami en Hecho con y luego toca Sin cocinar: la lista se reduce a ambas.',
        c3: 'En Esta noche, con "Solo recetas con mis utensilios" activado, toca "Hecho con…" y elige un utensilio que no tienes: sus recetas aparecen, con una nota.',
        c4: 'En Esta noche, en Buscar recetas → Buscar por aparato, elige Ninja Creami con el buscador vacío: aparecen recetas de Creami aunque ninguna encaje con los filtros de esta noche, con "Ver los … resultados en Colecciones".',
      },
    },
    'simple-meals': {
      name: 'Comidas sencillas',
      where: 'Esta noche → Comidas sencillas, o Colecciones → Comidas sencillas (barra lateral: Comidas sencillas)',
      how: {
        h1: 'Todas las recetas con solo 2, 3 o 4 ingredientes, incluida la colección del banco de recetas escrita para esto. La sal, la pimienta negra, el aceite común y el agua no cuentan; todo lo demás sí, incluidos la mantequilla, el azúcar, la harina, la salsa de soya y las especias. Las guarniciones opcionales no cuentan (src/domain/simpleMeals.ts).',
        h2: 'Filtra por número de ingredientes (Cualquiera, 2, 3, 4; un platillo de 1 ingrediente va con los de 2) y tipo de platillo (Desayuno, Comida y cena, Botanas y guarniciones, Dulces), cada uno con su número. Los filtros quedan en la dirección, así que Atrás desde una receta los conserva.',
        h3: '"Puedes preparar ya" usa Mi comida y cuenta tus básicos como que los tienes. "Vale la pena comprar" muestra la cosa que completa más comidas a las que les falta una. "+ Lista" agrega lo que le falta a una comida.',
        h4: 'Los ingredientes dicen el tipo de producto, con una marca como sugerencia: "queso untable de ajo y finas hierbas (p. ej. Boursin)". Las marcas y otras formas de escribir en Mi comida también coinciden: Boursin, SPAM, Nutella, scallions por cebollín, za\'atar.',
        h5: 'Los alérgenos que esconden los alimentos empacados (pesto, roux de curry, chili crisp, tsuyu, kimchi…) cuentan para el filtro de alergias en toda la app. Se omiten las comidas con un alérgeno para quienes van a comer.',
        h6: 'La página de cualquier receta de 2 a 4 ingredientes dice "3 ingredientes + sal, pimienta y aceite" y enlaza de vuelta aquí.',
      },
      check: {
        c1: 'Abre Comidas sencillas y toca 2: solo aparecen platillos de 2 ingredientes, y las opciones de tipo cuentan los de 2 ingredientes.',
        c2: 'Con huevos en Mi comida, los platillos de huevo a los que les falta una cosa aparecen en "Te falta una cosa"; "+ Lista" pone esa cosa en la lista de compras.',
        c3: 'Agrega una alergia a las nueces en Gustos: desaparecen los platillos con pesto.',
        c4: 'Abre un platillo de 3 ingredientes: bajo Ingredientes dice "3 ingredientes + …", y "Más comidas sencillas ›" abre esta pantalla en 3.',
      },
    },
    collections: {
      name: 'Colecciones',
      where: 'Barra lateral → Colecciones (teléfono: Gustos y ajustes → Colecciones, o Mis recetas → Ver colecciones)',
      how: {
        h1: 'Platillos del banco de recetas, recetas incluidas y tus recetas guardadas, agrupados en colecciones: Entre semana en 20, En una olla y en charola, Alta en proteína, Vegetariana, Aptas para bebés, Desayuno y brunch, Comida reconfortante, Menos de 500 calorías, Sin cocinar, Postres sin horno, Comidas en microondas, y cada cocina con al menos 12 platillos.',
        h2: 'Sin cocinar, Postres sin horno y Comidas en microondas se basan en las etiquetas de la receta del banco (no-cook, no-bake, microwave), y luego en el título ("No-Cook …", "No-Bake …", "Microwave …", "Mug …"). Una receta que solo dice "calienta en el microondas" no es una comida de microondas. Las mismas tres son opciones en "Tipo de receta" en Esta noche y en el Plan de la semana.',
        h3: 'Cada colección es una regla sobre los datos de la receta (minutos, etiquetas, cocina, nutrición, ingredientes), no una lista hecha a mano, así que las recetas nuevas del banco caen solas en las colecciones correctas (src/domain/collections.ts). Las colecciones con menos de 8 recetas se omiten.',
        h4: '"Usa lo que está por vencer" aparece cuando al menos 3 recetas usan comida de Mi comida que vence pronto. "Nuevo esta semana" muestra recetas del banco agregadas o cambiadas en los últimos 7 días, pero se omite cuando son casi todo el banco (justo después de la primera descarga).',
        h5: 'Cada colección dice cuántas puedes preparar ya con Mi comida. Ordena por "Puedes preparar ya" para ponerlas primero; "Ver todo" abre la lista completa con más formas de ordenar.',
        h6: 'Las recetas con un alérgeno para quienes van a comer quedan fuera de todas las colecciones, igual que en Esta noche.',
        h7: 'Tus colecciones van primero: "Nueva colección" crea una con nombre, ícono y nota. Agrégale cualquier receta con "Agregar recetas" (búsqueda, Quiero cocinarla, tus recetas o cualquier otra colección) o con "Agregar a una colección" en una receta; "Escribir una receta" agrega una que escribes tú (o la IA); "Ideas con IA" sugiere platillos nuevos que encajan con ella. Cámbiale el nombre o elimínala cuando quieras; las colecciones listas no se pueden cambiar. Una receta con un alérgeno se queda en las tuyas, al final, y lo dice. Las tuyas se guardan en este dispositivo.',
      },
      check: {
        c1: 'Abre Colecciones: aparecen Entre semana en 20, Alta en proteína, Italiana y otras, cada una con "N que puedes preparar ya".',
        c2: 'Agrega espagueti y parmesano a Mi comida: el número sube en las colecciones con pasta, y "Puedes preparar ya" las pone primero.',
        c3: 'Agrega una alergia al cacahuate en Gustos: las recetas con cacahuate desaparecen de todas las colecciones.',
        c4: 'Toca "Nueva colección", ponle nombre, agrega dos recetas de Entre semana en 20, luego abre una receta y toca "Agregar a una colección": dice "En 1 colección". Elimina la colección: las recetas siguen ahí.',
      },
    },
    'add-recipe': {
      name: 'Agregar una receta o idea',
      where: 'Mis recetas → + Agregar una receta o idea',
      how: {
        h1: 'Solo hace falta un nombre ("pan tostado con aguacate y cebolla encurtida"). Los ingredientes, pasos, minutos y porciones son opcionales.',
        h2: '"Escribir la receta completa con IA" completa el resto a partir del nombre y de lo que sepas.',
        h3: 'Guárdala en Quiero cocinarla y/o Me gusta. Tus propias recetas se pueden editar o eliminar desde su página.',
      },
      check: {
        c1: 'Agrega "pan tostado con aguacate" sin pasos. Se guarda; su página ofrece "Escribir la receta completa con IA".',
      },
      needs: 'Escribirla con IA necesita: {ai}',
    },
    'recipe-bank': {
      name: 'Banco de recetas',
      where: 'Tras bambalinas (recipe_bank de Supabase)',
      how: {
        h1: 'Recetas listas guardadas en Supabase. Cada teléfono las descarga, así que son instantáneas, gratis y funcionan sin conexión. Se revisan al arrancar y cuando la app vuelve al frente, como máximo cada 6 horas, con o sin sesión.',
        h2: 'Solo las recetas publicadas llegan a los teléfonos. Las retiradas se quitan. Las versiones rápidas y altas en proteína están ligadas a su platillo principal y los filtros las cambian.',
        h3: 'Se llena con scripts/recipe-bank (ver su README) y con ideas de la IA guardadas como borradores.',
      },
      check: {
        c1: 'En Supabase, cuenta las filas: select status, count(*) from recipe_bank group by status.',
        c2: 'En Esta noche, elige 15 min y Alta en proteína: los platillos del banco aparecen en su versión rápida o alta en proteína.',
      },
      needs: 'La migración 0007_recipe_bank.sql y recetas publicadas.',
    },
    'share-recipe': {
      name: 'Compartir una receta (páginas públicas de recetas)',
      where: 'Cualquier receta → ↗ Compartir',
      how: {
        h1: 'Los platillos del banco de recetas comparten un enlace a su página pública, /r/<id>: título, tiempo, porciones, ingredientes, pasos y un botón "Descarga Already Dinner · Abre esta receta". Abre rápido sin cargar la app, y los buscadores la pueden leer (sitemap.xml incluye todas las recetas publicadas).',
        h2: 'En el teléfono se abre el menú para compartir. En la web, el menú para compartir del navegador si lo tiene; si no, se copia el enlace.',
        h3: 'Tus propias recetas y las ideas de la IA solo viven en este dispositivo, así que se comparten como texto (ingredientes con cantidades, pasos, el enlace original) con un enlace a Already Dinner. Las notas personales quedan privadas. No se sube nada.',
        h4: 'Las páginas las hace netlify/functions/share.mts a partir de filas publicadas de recipe_bank, leídas con la clave pública anon. Netlify las guarda en caché un día; un nuevo deploy las actualiza.',
      },
      check: {
        c1: 'Abre una receta del banco y toca ↗ Compartir. En el navegador de una laptop se copia el enlace (o se abre el menú para compartir). Pégalo en una pestaña nueva: carga la página de la receta, y su botón abre la receta en la app.',
        c2: 'Abre /r/not-a-recipe: una página de "Receta no encontrada" (404).',
        c3: 'Abre /sitemap.xml y /robots.txt.',
        c4: 'Comparte una de tus propias recetas: el menú para compartir (o el portapapeles) recibe la receta como texto.',
      },
      needs: 'Las páginas públicas necesitan SUPABASE_URL y SUPABASE_ANON_KEY en Netlify (alcance Functions) y recetas publicadas. Los teléfonos enlazan a EXPO_PUBLIC_SITE_URL (por defecto https://alreadydinner.com). El sitio en vivo debe ser público: mientras Netlify Visitor access (team login) proteja producción, quien no esté en tu equipo de Netlify, y los buscadores, ven una página de inicio de sesión en lugar de la receta.',
    },
    copycats: {
      name: 'Imitaciones de restaurantes y panaderías',
      where: 'Gustos y ajustes → Restaurantes y panaderías favoritos',
      how: {
        h1: 'Versiones caseras y más baratas, incluidas en la app, de platillos de Chipotle, Panera, Chick-fil-A, Taco Bell, Panda Express y Starbucks.',
        h2: 'También antojos de cafetería y panadería: los panqués de limón y de calabaza de Starbucks, los muffins de mora azul de Panera, los rollos de Cinnabon, las galletas de Crumbl, el pudín de plátano de Magnolia Bakery, el pay de queso de The Cheesecake Factory y los pretzels de Auntie Anne\'s. Todos están en la colección Versiones caseras.',
        h3: 'Los lugares de tus favoritos suben en la lista y muestran el ahorro por porción frente a su precio. Para una panadería, "Ideas de versiones caseras" le pide postres a la IA; para otros restaurantes, la IA hace versiones caseras de su menú.',
      },
      check: {
        c1: 'Agrega Chipotle a tus favoritos. Una receta estilo Chipotle aparece en Esta noche (si tienes sus ingredientes) con el ahorro.',
        c2: 'Agrega Cinnabon. En Postre, en Esta noche, los rollos estilo Cinnabon muestran "ahorras unos $4 por porción" (si tienes sus ingredientes).',
      },
    },
    drinks: {
      name: 'Bebidas',
      where: 'Gustos y ajustes → Bebidas (desactivado de inicio); luego Esta noche → Bebidas (barra lateral: Bebidas)',
      how: {
        h1: 'Desactivado a menos que lo actives, y se guarda solo en este dispositivo. La app del teléfono solo tiene bebidas sin alcohol. En la web, "Todas las bebidas" agrega unos 50 cócteles clásicos después de preguntar tu edad (21 años o más en EE. UU.; la edad legal para beber en otros lugares).',
        h2: 'Las bebidas nunca aparecen en las sugerencias de Esta noche, el plan de la semana, la búsqueda ni las colecciones. Los destilados, el vino y la cerveza van en una sección Bar de Mi comida, y las sugerencias para reponer nunca los incluyen.',
        h3: 'La pantalla Bebidas muestra lo que puedes preparar ya, lo que está a una cosa de distancia y la única cosa que conviene comprar para preparar más bebidas (nunca alcohol). Reconoce marcas ("Cointreau" es licor de naranja), mezcladores que son lo mismo (agua mineral, agua con gas) y lo que puedes preparar tú (jarabe simple con azúcar, jugo de limón con limones).',
        h4: 'La página de una bebida muestra medidas de bar (oz, o ml a 30 ml por onza), el vaso y la decoración y, en un cóctel, aproximadamente cuántos tragos estándar de EE. UU. tiene. Una bebida solo cuenta como sin alcohol cuando nada en ella es alcohol: ni amargos, ni cerveza o vino "sin alcohol", ni nombre de cóctel.',
      },
      check: {
        c1: 'Activa Bebidas en Gustos y ajustes: Bebidas aparece en Esta noche. Agrega limones, azúcar, menta y agua mineral a Mi comida: Lime & mint fizz aparece en Prepáralas ya.',
        c2: 'En la web, elige Todas las bebidas y responde la pregunta de la edad: aparecen los cócteles, cada uno con un enlace a su versión sin alcohol. En la app del teléfono el ajuste solo ofrece Desactivado y Bebidas sin alcohol.',
      },
    },
    'week-plan': {
      name: 'Plan de la semana',
      where: 'Pestaña Plan (barra lateral: Plan de la semana)',
      how: {
        h1: 'Una cena para cada una de las próximas 7 noches con lo que tienes, usando primero lo que vence antes.',
        h2: 'Elige cuánto estás dispuesto a comprar por cena, un límite de tiempo entre semana y los tipos de cena. Solo se planean cenas: nada de desayunos, guarniciones ni postres. Activa "Desayuno para cenar" para tener una noche de desayuno a la semana.',
        h3: 'Cambia una noche, toma una noche libre o vuelve a planear. "Para comprar esta semana" agrega todo a la lista de compras. "No se va a usar a tiempo" muestra la comida que el plan no usa antes de que venza.',
        h4: 'Las cenas no se mueven; lo que te falta y lo que está por vencer se actualizan cuando cambia tu comida.',
        h5: 'Comidas del día: Desayuno · Comida · Cena. Por defecto solo la cena; activa Desayuno o Comida (o apaga la Cena) y cada día planea también esos platos, empezando por el desayuno, para no contar dos veces los mismos huevos. El desayuno tarda hasta 25 minutos y la comida hasta 30. Alto en proteína, vegetariano y ligero se aplican a todo el día; los demás tipos, "Hecho con" y "Desayuno para cenar", a la cena. Cada plato se puede cambiar, saltar y asignar a alguien. "Sobras para la comida" cocina la cena doble y la comida del día siguiente son sus sobras (no ensaladas, sándwiches ni tacos, que no aguantan).',
      },
      check: {
        c1: 'Toca "Planear mi semana": aparecen 7 noches. Toca Cambiar en una: cambia.',
        c2: 'Activa "Desayuno para cenar": una noche muestra "🍳 Desayuno para cenar".',
        c3: 'Activa Desayuno y Comida: cada día muestra un desayuno, una comida y una cena, y "Para comprar esta semana" los incluye todos.',
        c4: 'Activa "Sobras para la comida": las comidas muestran "Sobras: …" de la noche anterior, y esas cenas dicen que se cocine el doble.',
      },
    },
    'meal-prep': {
      name: 'Preparación de comidas',
      where: 'Esta noche → Preparación de comidas (barra lateral: Preparación de comidas)',
      how: {
        h1: 'Elige de 2 a 5 platillos, cuánto comprarías por platillo y el tamaño de la tanda.',
        h2: 'Escoge platillos con proteínas distintas que aprovechen la comida por vencer, sin contar dos veces el mismo alimento.',
        h3: 'Muestra el total de porciones, un plan de trabajo (primero el platillo más largo) y una lista de compras combinada.',
        h4: '"🧁 Postre para la semana" agrega un postre u horneado dulce que dura lo mismo que la preparación (galletas, brownies, pan de plátano, barras), con lo que dejan los platillos. Los muffins y pasteles vienen con "Congela la mitad el día que cocinas". Cambiar ofrece otro.',
      },
      check: {
        c1: 'Elige 3 platillos, "Hasta 2". Aparecen tres platillos distintos y un plan de trabajo.',
        c2: 'Activa "🧁 Postre para la semana". Una tarjeta dice cuánto dura el postre y sus ingredientes se suman a "Para comprar".',
      },
    },
    trip: {
      name: 'Me voy de viaje (modo viaje)',
      where: 'Esta noche → ¿Te vas de viaje? (barra lateral: Me voy de viaje; Mi comida → "¿Te vas de viaje? Planea tu comida")',
      how: {
        h1: 'Elige el día en que te vas (un botón para la próxima semana, o cualquier día en el calendario) y el día en que regresas, o el número de noches.',
        h2: 'La comida del refri o la despensa que no aguantará hasta el día después de tu regreso se ordena: se cocina antes de irte, Congélalo, Cocínalo y luego congélalo, Regálalo o Ya pasó su fecha. El congelador no se toca.',
        h3: 'Las cenas antes de irte usan primero lo que no aguantará. Congélalo explica cómo congelar cada alimento (escaldar, rebanar, porcionar), con los botones Congelar y Congelar todo. Recetas, en cualquier alimento para congelar, cocinar o regalar, abre recetas que lo usan.',
        h4: '"Guardar mi viaje" lo guarda, y Esta noche muestra el viaje y cuántos alimentos necesitan algo hasta que regreses.',
      },
      check: {
        c1: 'Agrega pollo, lechuga y champiñones con fecha en 2 días. Elige Hoy, 5 noches: el pollo sale en Congélalo, la lechuga en Regálalo y los champiñones en Cocínalo y luego congélalo.',
        c2: 'Toca Congelar en el pollo: pasa al congelador con una nueva fecha y sale de la lista.',
        c3: 'Elige un día dentro de tres días y toca "Guardar mi viaje". Esta noche muestra la tarjeta del viaje.',
      },
    },
    'shopping-list': {
      name: 'Lista de compras',
      where: 'Pestaña Lista (barra lateral: Lista de compras)',
      how: {
        h1: 'Agrega artículos escribiéndolos, o desde recetas, Vale la pena comprar, el plan de la semana, la preparación de comidas, las comidas de la tienda y el Reporte de comida.',
        h2: 'Las sugerencias dicen por qué: alimentos que usas seguido y se te acabaron, ingredientes que te abren recetas, alimentos nuevos que probablemente te gusten. Nunca se sugieren alérgenos. "Ver todo por categoría" abre la lista completa, agrupada como Mi comida.',
        h3: 'Marca los artículos en la tienda y luego "De vuelta de la tienda: agregar a Mi comida" los pasa a tu comida.',
        h4: 'Los artículos de comidas de la tienda se agrupan bajo su tienda, y luego "En cualquier lugar". "Enviar a… → Compartir…" la manda por mensaje o correo.',
      },
      check: {
        c1: 'Agrega "huevos, limones", marca los dos y toca "De vuelta de la tienda". Aparecen en Mi comida.',
      },
    },
    restock: {
      name: 'Se está acabando (predicción para reponer)',
      where: 'Pestaña Lista → Se está acabando',
      how: {
        h1: 'Aprende cada cuánto compras cada alimento con el historial de este dispositivo: los días en que se agregaron cosas a Mi comida (se guardan aquí aunque después se quiten) o, si no hay, los días en que se terminaron.',
        h2: 'El intervalo es la mediana del tiempo entre compras. Necesita al menos 3 días distintos; los intervalos muy distintos al usual (un viaje, una compra grande) se ignoran. Cada sugerencia muestra confianza alta, media o baja.',
        h3: '"Leche: sueles comprarla cada 6 días; la última vez fue hace 5 días" aparece uno o dos días antes de que toque. "+ Agregar" la pone en la lista, "Descartar" la oculta hasta tu próxima compra, "Nunca para este artículo" la oculta para siempre (se deshace en "Ver lista de nunca sugerir").',
        h4: 'Nunca sugiere algo que ya está en la lista, que tienes de sobra en Mi comida (cualquier cosa menos "un poco"), un alérgeno ni unas sobras. Si no se compra durante tres de sus intervalos, se da por hecho que ya no lo compras.',
        h5: '"Agregar estos a la lista automáticamente" (apagado por defecto) agrega cada alimento que toca una vez por ciclo de compra.',
        h6: 'Funciona sin conexión. Con la sincronización del hogar usa el historial de comida compartido que ya tiene este dispositivo; no se sincroniza nada nuevo.',
      },
      check: {
        c1: 'Agrega "leche" en Mi comida tres veces con fechas de compra separadas por 6 días, la última hace 5 días, y luego úsala. La pestaña Lista muestra "Se está acabando: Leche".',
        c2: 'Toca Descartar: desaparece. Activa "Agregar automáticamente": los alimentos que tocan aparecen en la lista.',
      },
    },
    'send-to-delivery': {
      name: 'Enviar la lista a Instacart o Walmart',
      where: 'Pestaña Lista → Por comprar → Enviar a…',
      how: {
        h1: 'Envía solo los artículos sin marcar, deja fuera lo básico que siempre tienes (Gustos → Lo básico) y conserva la cantidad al inicio del nombre ("2 lb de carne molida").',
        h2: 'Instacart: con INSTACART_API_KEY en el servidor, "Comprar en Instacart" crea una página con la lista lista para comprar, donde eliges una tienda y agregas todo al carrito. Sin ella, se copia la lista y se abre Instacart para que la pegues.',
        h3: 'Walmart: un enlace de búsqueda por artículo (walmart.com/search). Con los tres ids EXPO_PUBLIC_WALMART_AFFILIATE_* configurados, los enlaces pasan por tu enlace de afiliado de Walmart.',
        h4: '"Copiar lista" y "Compartir…" siempre funcionan.',
      },
      check: {
        c1: 'Agrega "leche, huevos, sal" (la sal es básica) y toca Enviar a…: dice 2 artículos para enviar y 1 básico que se deja fuera.',
        c2: 'Toca "Walmart: buscar cada artículo" y luego "Buscar leche en Walmart": se abre la búsqueda de leche en Walmart.',
        c3: 'Sin la clave, toca "Instacart: copiar lista y abrir": se abre Instacart y la lista queda en el portapapeles.',
      },
      needs: 'Nada para los enlaces, copiar y compartir. La página de la lista en Instacart necesita INSTACART_API_KEY en Netlify (ver el README, "Send the list to a delivery service").',
    },
    'gear-wishlist': {
      name: 'Lista de utensilios deseados (Utensilios de cocina en la Lista)',
      where: 'Final de una receta → ☆ Guardar para después; Gustos y ajustes → Mis utensilios de cocina → Lo quiero; Lista → Utensilios de cocina',
      how: {
        h1: 'Bajo "¿Necesitas un …?" al final de una receta, ☆ Guardar para después pone ese utensilio en tu lista de deseos y recuerda la receta. En Mis utensilios de cocina, cambia a "Lo quiero" y toca los que no tienes.',
        h2: 'La pestaña Lista los muestra en su propia sección Utensilios de cocina, aparte de las compras: nunca en los grupos por tienda, el texto para copiar o compartir, ni en Enviar a…. Cada uno muestra las recetas que lo pedían, Ver en Amazon / o Walmart (solo EE. UU., rel="sponsored", el aviso una vez), Ya lo tengo ✓ y quitar.',
        h3: 'Ya lo tengo ✓ lo quita de la lista de deseos y lo agrega a Mis utensilios de cocina, así esas recetas dejan de mostrar "necesita: …".',
        h4: 'Se guarda en el perfil solo en este dispositivo. No es parte de la lista compartida del hogar y nada va a un servidor. Sin avisos ni ventanas emergentes.',
      },
      check: {
        c1: 'Abre una receta con freidora de aire (sin marcarla como tuya) y toca ☆ Guardar para después: cambia a ★ Guardado.',
        c2: 'Abre la Lista: Utensilios de cocina muestra la freidora de aire, "Para:" la receta y los enlaces a tiendas.',
        c3: 'Toca Ya lo tengo ✓: sale de la lista, y Gustos y ajustes → Mis utensilios de cocina muestra ✓ Freidora de aire.',
      },
    },
    'kitchen-basics': {
      name: 'Básicos de cocina (kit para empezar)',
      where: 'Gustos y ajustes → Mis utensilios de cocina → Básicos de cocina',
      how: {
        h1: 'Lo de todos los días que toda cocina necesita, por grupos: ollas y sartenes, cuchillos, para preparar, utensilios, para colar y hornear, para guardar. Un producto de Amazon elegido a mano, bien calificado y de precio medio para cada uno (src/domain/equipment.ts, BASIC_GEAR; el kit está en src/domain/kitchenBasics.ts). Para una primera cocina o para regalar.',
        h2: 'Cada artículo tiene Ver en Amazon / o Walmart (solo EE. UU., rel="sponsored", el aviso una vez) y ☆ Guardar para después (Lista → Utensilios de cocina). La batería de cocina y el juego de cuchillos con bloque dicen "Todo de una vez".',
        h3: 'Algunos utensilios especiales también son parte del kit (charola para horno, refractario de 9x13, sartén de hierro fundido, olla de hierro, báscula, termómetro para carne); si están marcados en Mis utensilios de cocina muestran ✓ Ya lo tienes.',
        h4: 'Los básicos nunca se leen de las recetas: no hay "¿Necesitas un batidor?", ni etiqueta "necesita", ni aparecen en el filtro de utensilios, la búsqueda o las colecciones. Ya lo tengo ✓ en un básico guardado solo lo quita de la lista de deseos.',
      },
      check: {
        c1: 'Abre Gustos y ajustes → Mis utensilios de cocina → Básicos de cocina: se ven seis grupos, cada artículo con enlaces a tiendas.',
        c2: 'Toca Ver en Amazon junto a Batidor de globo: se abre la página del batidor OXO (con tag= cuando EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG está configurada).',
        c3: 'Toca ☆ Guardar para después en Juego de cuchillos con bloque y abre la Lista: aparece en Utensilios de cocina. Ya lo tengo ✓ lo quita, y Mis utensilios de cocina no cambia.',
      },
      needs: 'Nada. Ids de seguimiento opcionales, como en los demás enlaces de utensilios.',
    },
    'kitchen-gear': {
      name: 'Filtro de utensilios y enlaces para "conseguir el utensilio"',
      where: 'Gustos y ajustes → Mis utensilios de cocina (y el primer paso de la configuración inicial); Esta noche → "Solo recetas con mis utensilios"; final de una receta',
      how: {
        h1: 'Marca los utensilios especiales que tienes (freidora de aire, olla de cocción lenta, olla de hierro, Vitamix, Ninja Creami, ahumador, plancha, horno para pizza...). Se guarda solo en este dispositivo. Las ollas, sartenes, cuchillos, el horno y la estufa siempre cuentan.',
        h2: 'Los utensilios de cada receta se leen de su título, pasos y notas (src/domain/equipment.ts). "Un sartén o wok" no necesita wok; "no se necesitan brochetas" y "(lo mejor es hierro fundido)" no cuentan. "Licuadora de alta velocidad" o "Vitamix" gana sobre una licuadora normal; el "pimentón ahumado" nunca es un ahumador.',
        h3: 'Cuando ya configuraste tus utensilios, Esta noche muestra solo recetas para las que tienes los utensilios (una opción lo apaga), y las recetas que necesitan algo más llevan una etiqueta "necesita: …".',
        h4: 'Al final de una receta que necesita un utensilio que no marcaste: "¿Necesitas un …?" con Ver en Amazon y "o Walmart", y el aviso de Amazon Associates. Solo en EE. UU., en todos los planes, sin ventanas emergentes. Productos elegidos a mano cuando hay un ASIN o un id de artículo de Walmart; si no, una búsqueda en la tienda.',
      },
      check: {
        c1: 'Abre Gustos y ajustes → Mis utensilios de cocina y toca "conservar estos". En Esta noche aparece la opción "Solo recetas con mis utensilios", activada.',
        c2: 'Abre una receta con "9x13-inch baking dish" en sus pasos (p. ej. stuffed shells) y desmarca el refractario de 9x13: la receta muestra "¿Necesitas un refractario de 9x13?" al final; márcalo otra vez y la sección desaparece.',
        c3: 'Toca Ver en Amazon: se abre una búsqueda del utensilio en Amazon (con tag= cuando EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG está configurada).',
      },
      needs: 'Nada. Ids de seguimiento opcionales: EXPO_PUBLIC_AMAZON_ASSOCIATE_TAG y los ids EXPO_PUBLIC_WALMART_AFFILIATE_* (README, "Kitchen gear and affiliate links").',
    },
    'store-meals': {
      name: 'Comidas de la tienda',
      where: 'Esta noche → Comidas de la tienda (barra lateral: Comidas de la tienda)',
      how: {
        h1: 'Cenas con dos o tres productos de Trader Joe\'s, Costco, Aldi, Target, Walmart o Sprouts, más una proteína. De 8 a 12 comidas por tienda.',
        h2: 'Cada una muestra los productos con su nombre en el anaquel, los extras y cuántos tienes; primero las que tienes más cerca de preparar. Las comidas que no respetan tus alergias se ocultan (prefiere ocultar de más) y cada una te recuerda revisar la etiqueta.',
        h3: '"+ Lista" agrega lo que falta bajo esa tienda. "Compro aquí" (o Gustos → Tiendas donde compras) pone las comidas de esa tienda en Esta noche cuando tienes parte de una.',
        h4: 'Los nombres de los productos vienen de conocimiento general y no se han revisado en las tiendas.',
      },
      check: {
        c1: 'Elige Trader Joe\'s y toca "+ Lista" en una comida: los artículos aparecen en la lista bajo Trader Joe\'s.',
      },
    },
    'import-link': {
      name: 'Importar una receta con un enlace',
      where: 'Esta noche → Busca recetas en tus sitios (barra lateral: Recetas de la web)',
      how: {
        h1: 'Pega el enlace de una receta. La mayoría de los sitios de recetas publican datos estructurados; la app guarda los ingredientes (comparados con tu comida), los pasos, el tiempo y las porciones, y siempre enlaza al original.',
        h2: 'Los enlaces de YouTube e Instagram también funcionan aquí.',
        h3: 'Pasa por el servidor, porque los navegadores no pueden leer páginas de otros sitios.',
      },
      check: {
        c1: 'Pega el enlace de una receta de un sitio grande de recetas. Se guarda, y su página tiene "Receta completa en … ↗".',
      },
      needs: 'El servidor (EXPO_PUBLIC_AI_URL en teléfonos, Netlify en la web).',
    },
    'search-sites': {
      name: 'Buscar en mis sitios',
      where: 'Recetas de la web → Busca en tus sitios',
      how: {
        h1: 'Agrega tus sitios de recetas favoritos (aquí o en Gustos). Primero aparece la búsqueda de cada sitio, como enlaces gratis: con dos o más alimentos elegidos, una fila para cada alimento y otra para todos juntos.',
        h2: '"Buscar en mis sitios" usa la búsqueda web de la IA limitada a esos sitios, buscando recetas que usen lo que está por vencer; los alimentos que no combinan se buscan uno por uno. Se revisa que cada enlace sea de uno de tus sitios.',
        h3: 'Muchos sitios grandes de recetas (allrecipes.com, seriouseats.com, bonappetit.com y otros) bloquean la búsqueda con IA. Se omiten, y la app lo dice en cuanto agregas uno; sus enlaces siguen funcionando. Un administrador puede cambiar a Brave Search (Admin → Features), que busca en todos los sitios, cuando su clave de pago esté en el servidor.',
      },
      check: {
        c1: 'Agrega budgetbytes.com y toca "Buscar en mis sitios". Los resultados enlazan solo a budgetbytes.com.',
        c2: 'Agrega seriouseats.com: una nota dice que no permite búsquedas con IA, y sus enlaces abren la búsqueda de seriouseats.com.',
      },
      needs: '{ai} Puede que haya que activar la herramienta de búsqueda web de Claude en la Claude Console. Brave Search necesita BRAVE_SEARCH_API_KEY en el servidor.',
    },
    videos: {
      name: 'Videos de recetas (YouTube)',
      where: 'Esta noche → Videos de recetas (barra lateral: Videos de recetas)',
      how: {
        h1: 'Agrega a tus creadores favoritos (canales de YouTube por nombre, @usuario o enlace). Videos de recetas abre con lo último que subieron.',
        h2: 'Busca en todo YouTube o solo en tus creadores; tu comida por vencer se ofrece como palabras de búsqueda. Toca un alimento para agregarlo a la búsqueda y tócalo otra vez para quitarlo. "Los N alimentos…" abre Elige de tu cocina: toda la comida que tienes, por lugar, con un cuadro para filtrar, para agregar la que quieras.',
        h3: '"Obtener receta" busca la receta escrita: primero en la descripción, luego en una página de receta a la que enlaza el creador, y si no, la IA lee la descripción (marcada como "La IA copió esto"; nunca inventa cantidades). Los resultados dicen qué videos tienen receta escrita; si uno no la tiene, "Escribir una con IA" escribe una receta para el plato que indiques, marcada como escrita por la IA y no de quien hizo el video.',
      },
      check: {
        c1: 'Busca "muslos de pollo". Aparecen videos; "Obtener receta" en uno lo guarda con "▶ Ver en YouTube".',
      },
      needs: 'YOUTUBE_API_KEY en el servidor. Sin ella, el enlace "Buscar en YouTube ↗" sigue funcionando.',
    },
    instagram: {
      name: 'Recetas de Instagram',
      where: 'Videos de recetas → Instagram, o pega el enlace de una publicación en cualquier caja para importar',
      how: {
        h1: 'Instagram no tiene búsqueda pública, así que la app enlaza a tus creadores de Instagram y a algunas páginas de hashtags.',
        h2: 'Pega el enlace de una publicación (Compartir → Copiar enlace). El servidor intenta leer la vista previa pública; Instagram suele ocultarla, así que luego la app te pide pegar el texto de la publicación, lo que siempre funciona.',
      },
      check: {
        c1: 'Pega el enlace de una publicación de Instagram. O se importa la receta, o te pide el texto de la publicación.',
      },
    },
    limits: {
      name: 'Cupos y la caché compartida',
      where: 'Tras bambalinas; Videos de recetas muestra "Te quedan N de M búsquedas de YouTube hoy"',
      how: {
        h1: 'Cada persona con sesión iniciada tiene un cupo. Gratis: 3 solicitudes de IA al día, 2 búsquedas en sitios de recetas al mes y 5 búsquedas de YouTube al día. Individual: 15, 10 y 50. Familiar: 30, 15 y 100, compartidas por el hogar. Los diarios se reinician a la medianoche UTC; los mensuales, el día 1.',
        h2: 'Una solicitud de IA es cualquier llamada a Claude excepto buscar en tus sitios (ideas, tickets, fotos de comida, leer listas, leer recetas). Buscar en tus sitios tiene su propio cupo mensual porque hace búsquedas web. Si una llamada falla, se te devuelve.',
        h3: 'Las respuestas de YouTube se guardan en Supabase y se comparten, así que una búsqueda que alguien ya hizo hoy es gratis.',
        h4: 'Cambia los límites o haz que alguien sea de pago en el SQL Editor (README, "Allowances"). Si no se puede llegar a Supabase, las solicitudes se permiten.',
      },
      check: {
        c1: 'Busca en YouTube una vez: el número de búsquedas que te quedan baja en uno.',
      },
      needs: 'Las migraciones 0004_usage_limits.sql y 0014_family_plan.sql, y SUPABASE_SECRET_KEY en Netlify. Sin ellas no hay ningún límite.',
    },
    'taste-lists': {
      name: 'Lo que te gusta, lo que no, alergias y lo básico',
      where: 'Gustos y ajustes',
      how: {
        h1: 'Lo que te gusta sube las sugerencias y sirve para encontrar alimentos parecidos. "No sugerir" se evita con fuerza.',
        h2: 'Las alergias son una regla estricta: nunca se sugieren en ningún lado. Grupos como lácteos, gluten y nueces se amplían a los alimentos que incluyen.',
        h3: 'Lo que siempre tienes (sal, aceite) se da por hecho y no cuenta para las recetas de 2 o 3 ingredientes.',
      },
      check: {
        c1: 'Agrega lácteos ("dairy") a las alergias. Ninguna receta con leche, queso o mantequilla aparece en Esta noche.',
      },
    },
    favorites: {
      name: 'Tiendas, restaurantes, sitios y creadores',
      where: 'Gustos y ajustes',
      how: {
        h1: 'Las tiendas donde compras ponen sus comidas de la tienda en Esta noche. Los restaurantes favoritos suben sus imitaciones. Los sitios favoritos son donde busca Recetas de la web. Los creadores favoritos alimentan Videos de recetas.',
      },
      check: {
        c1: 'Marca Costco en Tiendas. Las comidas de la tienda de Costco muestran "✓".',
      },
    },
    goal: {
      name: 'Meta y objetivo de proteína',
      where: 'Gustos y ajustes → Tu meta',
      how: {
        h1: 'Bajar / Mantener / Subir elige la versión predeterminada de cada receta (Ligera, Clásica, Abundante).',
        h2: 'Un objetivo diario de proteína aparece en la línea de Hoy de Esta noche.',
      },
      check: {
        c1: 'Elige Bajar. Abre una receta: abre en Ligera.',
      },
    },
    reminders: {
      name: 'Aviso de por vencer',
      where: 'Gustos y ajustes → Aviso de por vencer',
      how: {
        h1: 'Cuántos días antes cuenta como "por vencer" (de 1 a 5); se usa en toda la app.',
        h2: 'Una notificación diaria entre las 3 y las 6 pm con la comida que entra en ese margen. Los próximos 7 días se programan por adelantado y se rehacen cuando cambia tu comida.',
        h3: 'Todavía no está en la web: la tarjeta "Úsalos pronto" de Esta noche muestra los mismos avisos.',
      },
      check: {
        c1: 'En un teléfono, toca "Activar recordatorios" y permite las notificaciones. Llega una a la hora elegida si algo está por vencer.',
      },
      needs: 'La app del teléfono (las notificaciones no están en la web).',
    },
    'plan-reminder': {
      name: 'Recordatorio semanal del plan',
      where: 'Gustos y ajustes → Recordatorio semanal del plan  ·  Esta noche (tarjeta en la web)',
      how: {
        h1: 'Viene apagado. Actívalo y elige un día y una hora (se sugiere el domingo a las 5 pm).',
        h2: 'Teléfonos: una notificación como "Planea la próxima semana: 5 cenas listas con lo que tienes; 4 cosas por comprar". Al tocarla se abre el plan de la semana.',
        h3: 'El siguiente recordatorio lleva los números de esta semana; los que siguen llevan un mensaje general. Todos se rehacen cuando abres la app o cambian tu comida, tu plan o tus ajustes.',
        h4: 'Web: desde esa hora del día elegido, Esta noche muestra una tarjeta "Planea la próxima semana" que puedes cerrar, con el mismo resumen y un botón al plan de la semana.',
        h5: 'Los números salen del planificador semanal (src/domain/planReminder.ts): cenas que puedes preparar sin comprar nada, cosas por comprar y la comida que se echará a perder primero. Respetan las alergias de quienes van a comer, y conservan las noches libres y las cenas fijadas de tu plan actual.',
        h6: 'Cada persona pone su propio recordatorio en su propio dispositivo. No se comparte con el hogar.',
      },
      check: {
        c1: 'Web: actívalo y elige hoy con una hora que ya pasó. Esta noche muestra la tarjeta "Planea la próxima semana"; ✕ la oculta hasta la próxima semana.',
        c2: 'Teléfono: actívalo, permite las notificaciones y elige una hora unos minutos adelante (o revisa la lista de programados en una development build).',
      },
    },
    'whos-cooking': {
      name: 'Quién cocina esta noche',
      where: 'Plan → opción Cocina en cada plato  ·  Esta noche  ·  Gustos y ajustes → Te toca cocinar',
      how: {
        h1: 'Cada plato planeado (la cena, y el desayuno y la comida cuando el plan los tiene) tiene una opción "Cocina: Cualquiera". Tócala para elegir Cualquiera (predeterminado), Yo, un miembro del hogar o una persona sin cuenta. Quien cocina aparece como una inicial pequeña. Las comidas de sobras no se cocinan, así que no la tienen.',
        h2: '"Turnar quién cocina esta semana" reparte los platos sin cocinero entre quienes se turnan: primero quien menos ha hecho ese plato del día, luego quien menos ha cocinado en total, sin tocar los ya asignados. Toca los nombres arriba del botón para elegir quién se turna (se guarda en el dispositivo); mientras no lo hagas, son todos menos los niños pequeños.',
        h3: 'Esta noche muestra "Esta noche cocina Sam …" o "Esta noche cocinas tú …" cuando la cena de hoy tiene quien la cocine, y líneas "Desayuno: …" / "Comida: …" para los platos que aún quedan hoy.',
        h4: 'Teléfonos: un recordatorio el día anterior, a las 6 pm por defecto ("Mañana cocinas tú … Faltan 2 ingredientes"), uno por día con todos los platos que te tocan, para los platos asignados a la persona con sesión en ese teléfono ("Yo" si no hay nadie). Las personas sin cuenta no tienen un teléfono que les avise, así que cada teléfono con "Avisarme también cuando cocina alguien sin cuenta" activado (lo predeterminado) también recibe "Mañana Mia cocina …", uno por día para cada una. Usa sus propios ids cook-reminder-; nunca toca otros recordatorios.',
        h5: 'Se guarda en el dispositivo, así que funciona sin Supabase. En un hogar, quién cocina la cena se sincroniza en vivo con meal_plan_cooks, y el desayuno y la comida con meal_plan_daytime_cooks. Si una tabla todavía no existe, su sincronización se apaga sola y sin avisar durante la sesión, y esos cocineros se quedan en el dispositivo.',
      },
      check: {
        c1: 'Planea una semana, toca "Cocina: Cualquiera" en la cena de hoy y elige Yo. Esta noche muestra "Esta noche cocinas tú …".',
        c2: 'Elige Cualquiera otra vez: la línea desaparece.',
        c3: 'Con un niño en Hogar → Personas sin cuenta, toca su nombre en Quién cocina y luego "Turnar quién cocina esta semana": también le tocan cenas.',
        c4: 'Teléfono: asígnate la cena de mañana (Yo), pon una hora unos minutos adelante y espera el recordatorio.',
      },
      needs: 'Para compartir quién cocina con el hogar: la migración 0011_meal_plan_cooks.sql (se corre después de la 0010), y la 0015_meal_plan_daytime_cooks.sql para el desayuno y la comida. Sin ellas, quién cocina se queda en cada dispositivo.',
    },
    'sign-in': {
      name: 'Iniciar sesión',
      where: 'Gustos y ajustes → Hogar (barra lateral: Hogar)',
      how: {
        h1: 'Correo: un enlace para iniciar sesión y un código de 6 dígitos, sin contraseña. En la web también está "Continuar con Google".',
        h2: 'Al iniciar sesión se activan la sincronización, compartir y la IA en la web.',
      },
      check: {
        c1: 'Escribe tu correo, toca "Envíame un código" e inicia sesión con el código.',
      },
      needs: '{signIn} Las plantillas de correo deben incluir {{ .Token }} para enviar un código.',
    },
    households: {
      name: 'Crear un hogar o unirse a uno',
      where: 'Hogar',
      how: {
        h1: 'Crea un hogar, o únete a uno con un código de invitación de 6 caracteres como K7Q-2MX. "Compartir invitación" envía el código.',
        h2: 'Los miembros aparecen con sus alergias (de su propia pestaña Gustos). Salir del hogar y Cerrar sesión están hasta abajo.',
        h3: 'Los datos de cada hogar son privados, gracias a la seguridad a nivel de fila (row-level security) de Supabase.',
      },
      check: {
        c1: 'Crea un hogar en un teléfono y únete con su código en otro. Los dos muestran 2 miembros.',
      },
      needs: 'La migración 0001_household.sql (y la 0002 y la 0003).',
    },
    sharing: {
      name: 'Compartir con tu hogar',
      where: 'Gustos y ajustes u Hogar → Compartir con tu hogar',
      how: {
        h1: 'Cada persona elige: Mi comida, Lista de compras, Recetas guardadas, Historial de comida, lista Quiero cocinarla. Todo menos Quiero cocinarla viene activado.',
        h2: 'Lo compartido va en los dos sentidos. Lo que no compartes se queda en este dispositivo y no recibes lo del hogar. Si activas algo después, se agrega lo que hay en tu dispositivo.',
        h3: 'Lo que te gusta, las calificaciones, la nutrición y el plan de la semana siempre son personales.',
      },
      check: {
        c1: 'Con compartir comida activado para las dos personas, agrega leche en un teléfono. Aparece en el otro en segundos.',
      },
      needs: 'Las migraciones hasta 0008_bookmarks.sql para todas las categorías (0006 para las tiendas de la lista).',
    },
    offline: {
      name: 'Sin conexión y sincronización',
      where: 'Hogar → Sincronizar ahora; el pie de la barra lateral muestra Sincronizado / Sincronizando / Sin conexión',
      how: {
        h1: 'Todo se guarda primero en el dispositivo, así que la app funciona sin conexión. Los cambios se sincronizan cuando vuelves a tener conexión.',
        h2: 'Si dos personas cambian el mismo artículo, gana el cambio que llega al servidor al último.',
      },
      check: {
        c1: 'Activa el modo avión, agrega un artículo y desactívalo. Llega al otro teléfono.',
      },
    },
    'paid-plan': {
      name: 'Tu plan: Individual y Familiar',
      where: 'Gustos y ajustes → Tu plan',
      how: {
        h1: 'Muestra tu plan (Gratis, Individual o Familiar), el uso de este periodo contra cada cupo, y lo que agregan Individual y Familiar. En Familiar dice quién paga y cuántos de los 6 lugares se usan; todo el hogar comparte un solo cupo.',
        h2: 'En la web, "Mejorar plan" abre Stripe Checkout para una suscripción mensual. Stripe cobra el precio de STRIPE_PRICE_ID; el precio que se muestra se lee de Stripe (EXPO_PUBLIC_PAID_PLAN_PRICE si no se puede). Con STRIPE_PRICE_ID_FAMILY configurada aparece la opción Individual / Familiar; quien ya está cubierto por el plan Familiar de su hogar no ve "Mejorar plan".',
        h3: 'Con STRIPE_PRICE_ID_YEARLY configurada, un selector Mensual / Anual muestra el ahorro ("2 meses gratis"). Con STRIPE_TRIAL_DAYS configurada, quienes nunca se suscribieron ven "Empieza tu prueba gratis de 7 días" (pide tarjeta); durante la prueba, Tu plan dice "La prueba termina el …".',
        h4: 'Stripe le avisa al servidor cuando pagas, cambias, cancelas o falla un pago (un webhook). El servidor pone tu plan en Supabase. Si falla un pago, el plan de pago se mantiene 3 días mientras Stripe reintenta.',
        h5: 'Quienes pagan tienen "Administrar suscripción", el Customer Portal de Stripe, para cambiar de plan, cancelar o actualizar su tarjeta. Al cancelar, el plan de pago sigue hasta el final del mes ya pagado.',
        h6: 'Los teléfonos solo muestran el plan y el uso: la App Store y Google Play no permiten vender una suscripción dentro de la app con Stripe.',
      },
      check: {
        c1: 'Con Stripe en modo de prueba, inicia sesión en la web, abre Tu plan, toca Mejorar plan y paga con la tarjeta 4242 4242 4242 4242. De vuelta en Tu plan, en menos de un minuto dice "Plan Individual" (o "Plan Familiar").',
        c2: 'Toca Administrar suscripción y cancela. Tu plan dice "Cancelada. Pagado hasta el …".',
      },
      needs: '{signIn} La migración 0009_billing.sql, y STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET y STRIPE_PRICE_ID en Netlify (ver el README, "Individual and Family plans with Stripe"). El sitio en vivo debe ser público: mientras Netlify Visitor access (team login) proteja producción, el webhook de Stripe recibe un 401, así que pagar nunca cambia a nadie al plan de pago, y solo tu equipo de Netlify puede llegar al pago.',
    },
    'invite-friend': {
      name: 'Invitar a un amigo',
      where: 'Gustos y ajustes → Tu plan → Invita a un amigo  ·  los enlaces de invitación abren /i/<code>',
      how: {
        h1: 'Todos los que tienen sesión iniciada reciben un enlace personal, <site>/i/<code> (un código aleatorio de 10 caracteres). Compartir y Copiar enlace están en la tarjeta Invita a un amigo, con "Se unieron 2 amigos · 2 semanas gratis ganadas".',
        h2: 'Al abrir el enlace, el código se guarda en ese dispositivo y se le pide al amigo que se registre. En la app, alreadydinner://i/<code> hace lo mismo. Cuando inicia sesión, la app envía el código al servidor.',
        h3: 'El servidor (POST /api/referral/redeem) sabe quién canjea por su sesión, y revisa: que el código exista y no sea tuyo, que la cuenta tenga menos de 7 días y nunca haya usado una invitación, y que el correo esté confirmado. Canjear dos veces no da nada extra.',
        h4: 'Las dos personas reciben 7 días del plan de pago, que se acumulan. Quien invita gana como máximo 10 semanas al año; después de eso, el amigo igual recibe las suyas. Las semanas gratis se guardan aparte de Stripe (referral_rewards), así que un cambio de suscripción nunca las borra. A quienes ya están suscritos se les registra la semana, pero sin crédito en Stripe.',
        h5: 'Tu plan muestra "Semana gratis por invitar a un amigo: hasta el …". Hasta que se corra la migración 0012, la tarjeta está oculta y nada cambia.',
      },
      check: {
        c1: 'Inicia sesión en la web y abre Tu plan: la tarjeta Invita a un amigo muestra tu enlace. Cópialo.',
        c2: 'En una ventana privada, abre el enlace, regístrate con un correo nuevo y abre Tu plan: "Plan de pago ✓ Semana gratis" y "Semana gratis por invitar a un amigo: hasta el …". De vuelta en la primera cuenta, la tarjeta dice "Se unió 1 amigo · 1 semana gratis ganada".',
        c3: 'Abre tu propio enlace con la sesión iniciada: dice que es tu propio enlace, y nada cambia.',
      },
      needs: '{signIn} La migración 0012_referrals.sql, y SUPABASE_SECRET_KEY en Netlify (ver el README, "Invite a friend"). El sitio en vivo debe ser público: mientras Netlify Visitor access (team login) proteja producción, un amigo que abra tu enlace ve una página de inicio de sesión.',
    },
    'food-report': {
      name: 'Reporte de comida',
      where: 'Mi comida → Reporte de comida (barra lateral: Reporte de comida)',
      how: {
        h1: 'Cuenta lo que marcaste como Lo usé vs. Lo tiré, y qué parte se comió en vez de desperdiciarse. Los números de este mes, y si el desperdicio subió o bajó desde el mes pasado.',
        h2: 'Úsalos pronto: la comida en su fecha o cerca, cuánto vale, y Buscar recetas que los usen.',
        h3: 'Dinero ahorrado: lo que ahorraste al cocinar este mes menos lo que costó la comida tirada, para ver si quedaste a favor. La comida tirada se calcula según cuánto quedaba, con lo que pagaste si venía de un ticket. Debajo, Gastos muestra los tickets de este mes y abre la página de Gastos.',
        h4: 'Por qué se tira la comida: se pasó de su fecha vs. se echó a perder antes, dónde estaba, abierta o cerrada, cuánto quedaba, y las razones que diste. La comida tirada antes de esta actualización no tiene detalles.',
        h5: 'Lo que tiras por tipo de comida, Lo que más tiras, Cocina (comidas este mes, el mes pasado, lo que más haces, calorías y proteína promedio), consejos con "Agregar a la lista de compras" o "Abrir receta", y el historial completo.',
      },
      check: {
        c1: 'Marca un artículo como Lo usé y otro como Lo tiré. El reporte muestra 1 usado, 1 tirado, 50%.',
        c2: 'Tira un artículo pasado de su fecha y responde "Se me olvidó". Por qué se tira la comida muestra 1 se pasó de su fecha y "Se me olvidó 1"; el Historial muestra la respuesta.',
        c3: 'Marca un artículo como Úsalo pronto en Mi comida: aparece en Úsalos pronto con su valor, y Buscar recetas que los usen abre Cocinar con estos.',
      },
      needs: 'Para compartir los detalles (dónde estaba, su fecha, cuánto quedaba, la razón) con el hogar: la migración 0022_food_report_details.sql. Hasta entonces el historial se comparte sin ellos.',
    },
    spending: {
      name: 'Gastos',
      where: 'Barra lateral → Gastos (pantallas anchas), Reporte de comida → Ver gastos, o Ver gastos después de escanear un ticket',
      how: {
        h1: 'Este mes: cuánto suman tus tickets (antes de impuestos), cuántas cosas y visitas al súper, cuánto costó la comida tirada y qué parte es de lo que gastaste, y el total del mes pasado.',
        h2: 'Mes a mes: una barra por cada uno de los últimos 12 meses con una línea punteada en tu mes típico (el promedio de los meses pasados con precios). Toca una barra para ver ese mes; Ver como tabla muestra las cifras.',
        h3: 'En qué se fue: gasto y porcentaje por tipo de comida (las secciones de Mi comida) en ese mes o en los últimos 3 / 12 meses, y en un mes, cómo se compara cada tipo con tu mes típico. Toca un tipo para ver sus grupos.',
        h4: 'En qué gastas más y Dónde compras: la tienda a la que va la mayor parte del dinero, y cada tienda con lo pedido a domicilio aparte de lo comprado en la tienda (un pedido en línea es su propia tienda), las visitas y cuánto sale cada una. Qué tienda sale más barata, en el periodo elegido: para el mismo alimento del mismo tamaño (o por libra), de cualquier marca, el precio del medio de cada tienda ("con 1 solo precio" cuando solo hay uno; los pedidos en línea marcados a domicilio), y qué tienda salió más barata en cuántos alimentos de cada tipo. Una tienda se nombra más barata solo cuando las dos más baratas tienen 2 o más precios. Hábitos que vale la pena ver: unas observaciones sencillas de tus propios precios y la comida tirada. Cuánto costó la comida tirada, por tipo, en los últimos 3 meses.',
        h5: 'Comidas que cocinaste este mes (con "Lo cociné"): el costo de cada una por porción y por la receta completa, con tus precios cuando los tienes.',
        h6: 'Tus precios: lo que pagaste, por alimento, lo más reciente primero, y cómo se compara tu precio con el típico. Toca un alimento para corregir un precio mal leído o quitarlo. Agregar un precio sirve para comida comprada sin ticket.',
        h7: 'Tu precio de un alimento es el del medio de tus últimas 3 compras de los últimos 6 meses: primero la misma marca y tamaño, luego la misma tienda, luego cualquiera. El costo de las recetas, la comida tirada y la barra de presupuesto lo usan; los alimentos sin precio usan la tabla de precios típicos. Los precios se emparejan de forma estricta, así que la pechuga de pollo nunca le pone precio al pollo rostizado.',
        h8: 'De pago por defecto (Admin → Features). En el plan gratis los precios de los tickets se guardan igual, y la barra de presupuesto los usa.',
      },
      check: {
        c1: 'Escanea un ticket y agrega la comida. Gastos muestra el total del ticket en Este mes y cada alimento en Tus precios.',
        c2: 'Toca un alimento, cambia su precio y guarda: el total de Este mes cambia. Quítalo: desaparece, y la comida sigue en Mi comida.',
        c3: 'Agrega un precio de "pechuga de pollo" al doble del precio típico. Una receta con pechuga de pollo cuesta más por porción que antes.',
        c4: 'Con tickets de unos meses, Mes a mes muestra una barra por cada uno y tu mes típico. Toca un mes anterior: En qué se fue muestra ese mes por tipo, y cómo se compara cada tipo con tu mes típico.',
        c5: 'Compra 1 gal de leche dos veces en dos tiendas, más barata en una. Qué tienda sale más barata nombra esa tienda para la leche · 1 gal, con los dos precios y cuánto menos cuesta. Elige Últimos 12 meses si los precios caen en meses distintos. Con un solo precio en una tienda dice Muy pocos precios para saber, y ese precio va marcado con 1 solo precio; otro tamaño no se compara.',
      },
      needs: 'Para compartir los precios con el hogar: la migración 0023_prices.sql. Hasta entonces los precios se quedan en el teléfono donde se agregaron.',
    },
    'first-run': {
      name: 'Configuración inicial',
      where: 'Se abre sola la primera vez; Gustos y ajustes → Volver a configurar',
      how: {
        h1: 'Cuatro pasos, como un minuto: lo básico que siempre tienes, alergias y lo que no te gusta (más las personas para quienes cocinas), agregar comida, y listo.',
        h2: 'Agregar comida usa agregar rápido, agregar por voz (🎤), Importar una lista y Foto de comida. Foto de comida es el único paso que usa IA (1 solicitud de IA), y solo si la eliges.',
        h3: 'Cualquier paso se puede saltar, y "Saltar configuración" sale en cualquier momento. Listo te lleva a Esta noche, con lo que puedes preparar.',
        h4: 'Lo que eliges se guarda en tu perfil de siempre y en Mi comida, igual que si lo pusieras en esas pantallas.',
        h5: 'Se abre sola solo una vez, y solo cuando no hay comida (nunca la hubo), ni perfil guardado, ni otro historial (calificaciones, comidas cocinadas, lista de compras, recetas, personas, sincronización), y no tienes sesión iniciada. Quienes ya usan la app nunca la ven sola.',
      },
      check: {
        c1: 'Abre el sitio en una ventana privada: la configuración se abre encima de Esta noche.',
        c2: 'Elige algunos básicos y una alergia, toca "+ huevos" y "+ pan", y luego "Muéstrame qué puedo preparar": Esta noche muestra "Puedes preparar".',
        c3: 'Recarga: la configuración no vuelve a salir. Gustos y ajustes → Volver a configurar la abre.',
      },
    },
    web: {
      name: 'App web y diseño para computadora',
      where: 'Cualquier navegador; el sitio alojado en Netlify',
      how: {
        h1: 'La misma app funciona como sitio web. Los datos viven en el navegador y, con sesión iniciada, en Supabase.',
        h2: 'En pantallas anchas (900 px o más), una barra lateral reemplaza las pestañas de abajo, con varias columnas. Los teléfonos conservan el diseño móvil.',
        h3: 'Funciona en varias pestañas a la vez: la primera pestaña tiene los datos y las demás los usan a través de ella. Un cambio en una pestaña se ve en las demás, y si la primera se cierra, otra toma su lugar. Después de una actualización, una pestaña con la versión vieja ofrece "Usar Already Dinner aquí" o "Recargar".',
      },
      check: {
        c1: 'Abre el sitio en una computadora: aparece la barra lateral. Haz la ventana angosta: vuelven las pestañas de abajo.',
        c2: 'Abre Mi comida en una pestaña y una receta en otra: las dos funcionan. Agrega un alimento en una: aparece en la otra. Cierra la primera pestaña: la segunda sigue funcionando.',
      },
    },
    spanish: {
      name: 'Español',
      where: 'Gustos y ajustes → Idioma',
      how: {
        h1: 'La app sigue el idioma del teléfono o del navegador: español si empieza con "es", inglés si no.',
        h2: 'Gustos y ajustes → Idioma te deja elegir Automático (el idioma del dispositivo), English o Español. La app cambia de inmediato.',
        h3: 'Las respuestas de la IA (ideas de recetas, cambios de ingredientes) llegan en español.',
        h4: 'Por ahora, las recetas del banco de recetas siguen en inglés.',
        h5: 'Puedes escribir tu comida en español ("2 cebollas, leche, pechuga de pollo") y aun así coincide con las recetas.',
        h6: 'Las páginas públicas de recetas (/r/<id>) muestran sus botones y textos en español cuando el navegador prefiere español; la receta sigue en inglés.',
      },
      check: {
        c1: 'Gustos y ajustes → Idioma → Español: las pestañas, los botones y esta guía cambian a español.',
        c2: 'Pide ideas a la IA en Esta noche: las ideas nuevas llegan en español.',
        c3: 'Agrega "cebolla" en Mi comida: en Esta noche aparecen recetas con cebolla.',
        c4: 'Elige Automático con el teléfono en español: la app sigue en español. Con el teléfono en inglés, cambia a inglés.',
      },
    },
  },
};
