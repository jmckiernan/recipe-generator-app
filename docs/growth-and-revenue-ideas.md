# Already Dinner: growth and revenue ideas

Brainstorm, December 14, 2026. Nothing here is built yet unless it says so. Each idea notes roughly how big it is and what the app already has to build on.

Already in the app:
- invite-a-friend (both people get a free week);
- household sharing, who's cooking, and the shared shopping list;
- recipe share pages with recipe markup;
- gear affiliate links (Amazon first, "or Walmart"), plus the new Kitchen gear wishlist;
- budget mode and seasonal picks;
- receipt prices, real spending in budget mode, and the Spending page (built December 16, 2026);
- online orders read from screenshots (built December 16, 2026);
- a free trial and a yearly plan;
- a 2,180-recipe bank with appliance, no-cook, no-bake and microwave collections;
- search with a "Made with" filter;
- Spanish and dark mode.

## Suggested order

| # | Idea | Why first | Size |
|---|------|-----------|------|
| 1 | Gift subscriptions + holiday gift guide | Time-sensitive (holidays); every gift is a new user; best gear-selling season | Small–medium |
| 2 | Household invite in onboarding + family plan | Strongest natural loop; turns payers into recruiters; higher price per account | Medium |
| 3 | Google-findable recipe and collection pages | Biggest long-term organic channel; gear pages also earn affiliate money | Medium–large |
| 4 | Send shopping list to Instacart / Walmart cart | Recurring weekly affiliate income; very useful to users | Medium |
| 5 | "Made from my fridge" share card + monthly savings stats | Turns the app's best moments into posts | Small–medium |

---

## Growth: getting people to bring friends

### 1. Google-findable recipes and collections (SEO)
- Today the web app is a single page, so search engines see almost nothing.
- Add a public, pre-rendered page per bank recipe with schema.org Recipe markup; share pages already build this markup.
- Add collection pages too: "Ninja Creami recipes", "No-cook dinners", "Air fryer chicken", "Vitamix soups", "$5 dinners".
- Every page gets a clear call to action: "What can I make with what's in my fridge? Try Already Dinner."
- Gear pages carry the affiliate links, so traffic and revenue grow together.
- Ingredient-combination pages could come later ("chicken, rice and broccoli recipes").

### 2. Household invite during onboarding
- Ask right after setup: "Who do you cook with?"
- A shared list and who's cooking only work if the other person joins, so this is the most natural invite.

### 3. Shareable links that work without installing
- "Here's our week": a meal plan link.
- "Can you grab these?": a shopping list link.
- "Let's both make this Sunday": a recipe invite.
- The friend sees it right away on the web, with "Make your own plan" at the bottom.

### 4. "Made from my fridge" share card
- After a fridge scan or after cooking, offer a branded image sized for Instagram or TikTok stories, e.g. "Turned 6 random fridge things into Thai basil chicken 🍳".
- The fridge scan is the most impressive moment in the app, so let people show it off.

### 5. Savings stats people want to share
- Monthly: "14 meals cooked, $62 saved, 3 lbs of food not wasted."
- Yearly: "Already Dinner Wrapped". Money saved and less waste are things people like to post.

### 6. Better referral timing and rewards
- Ask at good moments: after a 5-star cook, after budget mode saves money, or after the third cooked meal. Don't ask right after install.
- Add milestones to the existing free week, e.g. 3 friends earns a free month.

### 7. Challenges with shareable badges
- "Use-it-up week", "$50 week", "No-takeout January" (timely for New Year).
- Friends can join from the badge link.

### 8. Appliance communities
- Ninja Creami, air fryer, Instant Pot and meal-prep groups on Reddit and Facebook are huge and very active.
- The new gear collections make a natural shareable page, e.g. "Best 30 Creami recipes".

### 9. Food creator program
- Creators get a personal code that gives followers a free week and pays the creator a share of subscriptions.
- The app's favorite-creators feature is a starting point.

### 10. Share recipes into Already Dinner from other apps
- Saving TikTok or Instagram recipes into the app builds a daily habit, which feeds every other loop.

---

## Revenue: subscription

### 11. Family plan
- Done: $6.99/month (or $69.90/year) covers the payer and up to 5 others in their household,
  sharing one allowance: 30 AI requests a day and 15 recipe-site searches a month. Because the
  allowance is shared, a bigger family can't cost more (about $5.25 a month at most).
- Who's cooking and the shared list are the reason to pay.

### 12. Gift subscriptions
- 3 or 12 months, sent by link or email.
- Launch for the holidays.

### 13. Paywall timing and plans
- Show the upgrade at a moment of value, e.g. after a great fridge-scan result, not only when the free limit runs out.
- Tune the free limit with real usage data. (Now 3 AI requests a day and 2 site searches a
  month; Admin → Stats shows what people really use and cost.)
- Make yearly the default, framed as "2 months free".
- Test a 7-day versus 14-day trial.

### 14. Keep subscribers
- Cancel flow: offer "pause for a month" and a one-time discount, and ask one question ("why are you leaving?").
- Turn on Stripe's card updater and smart retries; failed renewals quietly lose a lot of subscribers.

### 15. Web checkout for mobile users
- When the app ships on iOS and Android, steer purchases to web checkout so Apple and Google don't take 15–30%.
- The rules for US apps loosened recently; check the current rules before building.

### 16. Founding-member lifetime deal
- Limited time. It brings cash now from the most enthusiastic users.

---

## Revenue: affiliate

### 17. Shopping list to Instacart / Walmart cart
- One tap sends the week's list to a grocery cart.
- Affiliate income every week, not just on rare gear purchases.
- Check each program's current terms and commission before building.

### 18. Hand-picked gear products
- Hand-picked products almost always convert better than search links.
- Needs product links from the owner: Lodge Dutch oven, Nordic Ware muffin tin, Ninja blender, Cuisinart Smart Stick, Lodge skillet, Pyrex dishes, Crock-Pot, Instant Pot Duo, Ninja/Cosori air fryer, KitchenAid Artisan, ThermoPro, OXO mandoline, Vitamix, Ninja Creami.

### 19. Holiday gift guide collection
- "Gifts for the home cook": hand-picked gear (Creami, Vitamix, Dutch oven, thermometer, stand mixer).
- This is the strongest season for gear sales.

### 20. Amazon cart effect
- You earn on anything the person buys in that visit, not just the item clicked, so more qualified clicks matter more than the exact product.

### 21. Specialty ingredients and consumables
- Extra Creami pints, sous vide bags, protein powder for the high-protein recipes, specialty spices.
- Cheap, bought again and again, and natural to link inside recipes.

### 22. Click tracking
- Count clicks (privacy-friendly, counts only) by gear item and placement, so changes are tuned with data, not guesses.
- Done: PostHog counts every store link click (`store_link_clicked`) by store, placement and gear item. See README → Analytics with PostHog.

### 23. Price-drop alerts on the Kitchen gear wishlist
- e.g. "The Vitamix you saved is 25% off."
- Needs a price source. Amazon's product data access has sales requirements, so this comes later.

---

## New revenue

### 24. One-time recipe packs
- "100 Ninja Creami recipes", "Holiday dinner menus", "Meal prep for one".
- Generation costs about 2¢ per dish, so the margin is very high.

### 25. Premium nutrition tier
- Macro targets, high-protein meal-prep plans and coaching-style weekly plans.
- People with nutrition goals pay more.

### 26. Later, at scale
- Clearly labeled brand-sponsored collections, e.g. a protein brand sponsoring "High-protein desserts".
- Licensing appliance recipe packs to brands.
- Grocery deal partnerships that tie into budget mode.

### Not recommended
- Display ads: little money, and they cheapen the app. This matches the "non-intrusive" principle used for the gear links.
- Selling user data.

---

## Worth paying for later, once revenue covers it

### 27. Read recipes from video captions
- The problem: many cooking videos say the recipe out loud but never write it in the description, so "Get recipe" finds nothing.
- Today (built December 15, 2026): video cards show whether a written recipe is likely, and "Write one with AI" covers videos without one.
- Captions would fix most of these. The spoken steps would go into the same AI read the app already does, at about $0.0005 per video on Haiku.
- The free route doesn't work. Tested December 16, 2026: YouTube refused caption requests from Netlify's servers ("Sign in to confirm you're not a bot") for every cooking video tried. The official YouTube API only gives captions to the video's owner.
- Paid routes (listed prices, December 2026; check before buying):
  - **Transcript API service** (preferred), e.g. Supadata or an Apify transcript scraper: roughly $1–10 per 1,000 transcripts. Many charge nothing when a video has no captions, and the vendor deals with YouTube's blocks.
  - **Residential proxy**, so the server's requests look like a home connection: roughly $1–15 per GB. This takes more setup, and some low-cost proxy networks ran into legal trouble in 2026, so use a reputable provider.
  - Both still use unofficial access to YouTube. They can break when YouTube changes something, and they carry some terms-of-service risk.
- Rough cost: 10,000 caption reads a month would be about $10–100 for transcripts plus about $5 of AI.
- Keep the cost down:
  - fetch captions only when the description has no recipe;
  - cache each video's transcript;
  - consider making it a paid-plan feature.
- When it makes sense: "no written recipe" is a common complaint, and subscription revenue comfortably covers the monthly bill.

### 28. Online orders: read an order screenshot or email
- Many people shop on Instacart, Walmart or Amazon Fresh and never get a paper receipt. Their order confirmation has the same lines and prices.
- Built on: the receipt reader already returns each line's price, weight, brand and size, and the prices table keeps them (December 16, 2026).
- Screenshots: built December 16, 2026. Scan → Online order takes up to 6 screenshots of one order in one AI request; the prompt counts what was delivered (replacements), skips refunded and out-of-stock lines, and leaves out fees, tips and taxes. The store is saved as "Safeway · Instacart".
- Email later: forward the order email to a per-account address. Needs an inbound email service (for example Postmark or SES inbound) and care with what's kept. Medium.
- Pairs with #17: a list sent to Instacart could come back as prices once the order arrives.

### 29. Price comparisons
- **Your own stores first:** with a household's receipts from more than one store, "Eggs: $2.99 at Aldi, $4.49 at Safeway last month" on the Spending page. Uses only your own receipts, no outside data. Small–medium.
- **Price-rise alerts:** "Milk is up 18% from what you usually pay", on the Spending page only (never on My food or recipes).
- **Later, across users:** pooled, anonymous store prices by area, or a grocery price partner. Needs consent, enough people per area to keep it anonymous, and a privacy review. Ties into #26 (grocery deal partnerships). Large.
- Compare like with like: the same pack size, or the price per pound or ounce (the app already reads pack sizes). Sales and coupons make single prices noisy, so use the middle of recent purchases, as "your price" already does.
- Could be part of the paid Spending page.

---

## Cost side (profit too)
- Serve from the recipe bank before calling the AI. Every bank hit is nearly free compared with a live generation.
- Done: every AI feature runs on Claude Haiku 5.5 by default, about a fortieth of the Opus price; Admin → Stats shows the measured cost per feature and per person.
- Group live-site publishes together; each publish costs 15 Netlify credits.
- Generate new bank recipes in batches on the cheaper model at medium effort (about 2¢ per dish).

## Open questions for the owner
- Gift subscription lengths and prices. (Family is $6.99 a month; Stripe prices still to be made.)
- Whether to share the Kitchen gear wishlist across the household (needs a small database migration).
- Which grocery partner to try first: Instacart, Walmart, or both.
- Hand-picked product links for the gear list.
