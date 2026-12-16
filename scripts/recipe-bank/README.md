# Recipe bank generator

Fills the Supabase `recipe_bank` table (`supabase/migrations/0007_recipe_bank.sql`) with
ready-made recipes. For each dish, Claude writes the recipe plus a **20-minute version**
and a **high-protein version**. The app downloads them and serves them without an AI call.

Work happens in `recipe-bank/`. Supabase holds the real bank. The raw results there are
git-ignored, but commit `plan.json` and `batches.json` after `plan` and `submit`, and
`edits.json` when you correct a recipe by hand: with them,
a fresh machine can pick up where you left off (see [If the machine is wiped](#if-the-machine-is-wiped)).

Reviewing, publishing, retiring and small fixes to single recipes can also be done in the
app: Admin → Recipe bank (`0017_admin_recipe_bank.sql`). A fix made there lives only in
Supabase, so `load --update-published` would undo it: leave that dish out, or make the same
fix in `edits.json`.

## Before you start

- Claude: `ant auth login`, or set `ANTHROPIC_API_KEY`.
- Supabase (only for `import-ai`, `load`, `publish`, `retag` and `baby`): set `SUPABASE_URL` and
  `SUPABASE_SECRET_KEY` (`SUPABASE_SERVICE_ROLE_KEY` works too). For the key, use either a secret key (`sb_secret_…`, under
  Project Settings → API Keys) or the legacy `service_role` key (same page, legacy tab).
  It can write anything in the database: keep it on your machine or server, never in the app.
  In a cloud session where the key is saved as a network secret for your Supabase host,
  set `SUPABASE_SECRET_KEY` to any placeholder: the key is added on the way out.
- Run `0007_recipe_bank.sql` in the Supabase SQL Editor if you haven't yet.
- In a Claude Code cloud session:
  - Put `NODE_USE_ENV_PROXY=1` in front of every command. Node's built-in `fetch` ignores
    the session's proxy otherwise, and every call fails with "fetch failed".
  - Claude API keys can't be saved as network secrets. Save yours as an environment
    variable in the environment's settings, under a name of your own (a variable named
    `ANTHROPIC_API_KEY` didn't reach the shell), and pass it on per command:

    ```bash
    ANTHROPIC_API_KEY="$RECIPE_BANK_ANTHROPIC_KEY" NODE_USE_ENV_PROXY=1 npm run bank -- sample --yes
    ```

  - Load as soon as results are in: a restarted session starts with an empty disk.

Commands that cost money only print what they would do until you add `--yes`.

## Steps

```bash
npm run bank -- plan --yes            # plan 300 dishes (about $1); re-run to continue
npm run bank -- coverage              # check the balance of meals, proteins and times
```

Open `recipe-bank/plan.json` and edit it if you like: remove dishes, change titles or
ideas. Then try a few before paying for the rest:

```bash
npm run bank -- sample --count 5 --yes
npm run bank -- cost                  # what that really cost, and the estimate for the rest
```

Read `recipe-bank/review.md` (the recipes, written out) and `recipe-bank/report.md`
(anything rejected and why). When they look right:

```bash
npm run bank -- submit --yes          # the rest, as one batch at half price
npm run bank -- collect --wait        # usually done within an hour
npm run bank -- submit --retry --yes  # optional: retry rejected or failed dishes
npm run bank -- collect --wait
npm run bank -- load                  # into Supabase as drafts (phones can't see them)
npm run bank -- publish               # phones download them on their next check
```

`load` is safe to run again: new rows are added, drafts are updated, published rows are
left alone (add `--update-published` to send edits to phones).

`retag --dry-run` reads every published row and lists the ones still tagged `quick`
though a step needs a long wait the minutes leave out ("freeze 24 hours", "refrigerate
overnight"), plus any `quick` version that should be unpublished. It changes nothing.
The rule lives in `src/domain/waitTime.ts`, shared with the app.

`retag --desserts` gives published sweets the tags the build now gives them
(`sweetTags` in `validate.ts`): anything the app counts as a dessert is tagged `dessert`,
and `baking` when it's a bake by its title that goes in the oven, but never `side`, since
"Light & healthy" picks up `side`. Add `--dry-run` to list the changes first. Without
it, the rows are updated in place and stay published, so only run it with the owner's
go-ahead. It was run once (December 2026): 136 older rows gained `dessert`, 106 lost
`side` and 32 baked ones gained `baking`.

## Baby-friendly review (one time)

The app decides what's baby-friendly with its own rules (`src/domain/baby.ts`). This adds a
one-time review by Claude of every published recipe the rules pass (about 1,150 of 3,200),
read the way a pediatric dietitian would (`baby.ts`). In the app, a "no" takes the
Baby-friendly label off that recipe, and a "yes" still has to pass the rules. Up to three
tips for the baby's portion, in English and Spanish, show in the recipe's note. The reason
for each answer stays here, in `baby-review.md`.

```bash
npm run bank -- baby                               # what it would review and cost (reads only)
npm run bank -- baby --sample 10 --yes             # review 10 now, spread through the bank
npm run bank -- baby --submit --budget 15 --yes    # the rest as one batch, at half price
npm run bank -- baby --collect --wait
npm run bank -- baby --load                        # what it would write (reads only)
npm run bank -- baby --load --yes                  # write the reviews into the published recipes
```

Read `recipe-bank/baby-review.md` before loading: every "no" with its reason, then every
tip. Commit `recipe-bank/baby-batches.json` after `--submit`, as with `batches.json`.

- It uses the default model (`DEFAULT_MODEL` in `claude.ts`) at medium effort (change with
  `--model` and `--effort`).
- Only recipes the rules pass are sent: a review can't add the label, so reviewing the rest
  would cost money for nothing.
- `--load` writes `baby: { ok, tips, tipsEs }` into the recipe of each published row it
  reviewed. It skips a recipe whose ingredients, amounts or steps changed after its review,
  and a row edited after `--load` read it. Phones get the reviews on their next check.
  The next `--submit` reviews the changed recipes again.
- Run it again after publishing new recipes: it only sends recipes without a review.
  `load --update-published` replaces a whole recipe, review included, so an edited recipe
  gets reviewed again.
- `--retry` resends recipes whose last review failed; `--ids a,b` picks recipes.

Cost: before a sample, the estimate assumes 2,000 input and 1,500 output tokens a review,
about $22 for all 1,150 as a batch. After a sample, every estimate uses the tokens the
sample really used, and `--budget` refuses a batch that could go over (with 20% extra).

## Choosing a model (compare before the full run)

Plan once, then write the same few dishes with each model into separate folders and
compare `review.md`, `report.md` and `cost` side by side:

```bash
npm run bank -- plan --total 600 --yes                       # Claude Opus 5.5 plans (about $5)
mkdir -p recipe-bank-opus && cp recipe-bank/plan.json recipe-bank-opus/
npm run bank -- sample --slugs a,b,c,d,e,f --model claude-sonnet-5-5 --effort medium --yes
npm run bank -- sample --slugs a,b,c,d,e,f --dir recipe-bank-opus --yes
npm run bank -- cost --model claude-sonnet-5-5
npm run bank -- cost --dir recipe-bank-opus
```

Then send the full run with the model you picked and a spending cap. `--budget` refuses
to send a batch that could go over (spent so far, plus the estimate from your samples
with 20% extra), and says how many dishes would fit:

```bash
npm run bank -- submit --model claude-sonnet-5-5 --effort medium --budget 25 --yes
```

## Dishes people asked the AI for

When the AI server has `SUPABASE_SECRET_KEY` set, every recipe it writes for
someone is saved to the bank as a draft with origin `ai-request` (`server/bank.ts`). Only
the recipe is kept: never the person's request, their food, or the "why this fits you"
line. One draft per dish title; repeats are ignored. Drafts never reach phones.

Every so often, turn them into proper bank recipes:

```bash
npm run bank -- import-ai             # free: adds them to plan.json, skipping repeats
npm run bank -- submit --yes          # written in full, with versions and nutrition
npm run bank -- collect --wait
npm run bank -- load                  # also deletes the rough drafts they replace
npm run bank -- publish
```

`import-ai` adds on top of the plan and doesn't follow the coverage targets: these are
dishes people actually wanted. It skips a dish the bank already has (published, retired or
a draft of ours), built in or already planned, and never reuses a bank id. Add `--limit N`
to take only the oldest N.

### The weekly run

`weekly` does all of the above in one go, with no one reading the recipes first:

```bash
npm run bank -- weekly                # free: what a run would do now and about what it costs
npm run bank -- weekly --yes          # write, check and publish
```

1. Takes every AI-request draft. A draft for a dish the bank or the app already has is
   deleted.
2. Sends the rest as one batch, written in full like any bank dish: checked nutrition, a
   20-minute version and a high-protein version. A version is only kept when it makes
   sense and passes its checks: none for a dish that takes 20 minutes already, or for one
   with no real shortcut, and none for a dish that's already high in protein.
3. A dish that fails the checks (or gets no usable reply) is sent once more. Failing again,
   it's dropped and its draft deleted; the summary says why.
4. Loads what passed, publishes it (phones get it within 6 hours), and deletes the rough
   drafts it replaces.

It works in its own folder, `recipe-bank-weekly/` (git-ignored), and starts each run there
from a clean slate. If it stops before the end (the wait ran out, or the session ended),
run the same command again on the same machine: it carries on where it stopped. A run left
unfinished on a lost machine costs that batch; its drafts are still there, so the next run
writes them again.

- `--budget 10` (default $10): the most a run spends. Dishes that don't fit wait for next
  week, drafts kept. Before results are in, the estimate is the generous planning guess
  (about 8 cents a dish), so the real cost is usually lower.
- `--limit N`: take only the oldest N drafts.
- `--wait-minutes 100` (default): how long to wait for the batch before stopping.
- The dishes it writes aren't added to `recipe-bank/plan.json`. That's fine: `import-ai`
  and `weekly` check the live bank, not the plan.

A Claude Code scheduled task runs it every Monday in a fresh cloud session (in the
"recipe generator app" environment, which has the keys) and sends the summary as a
notification. Then it runs the Baby-friendly review for just the recipes it published,
whose ids `weekly` writes to `recipe-bank-weekly/published.txt` (skip this when the file is
empty or missing; an empty `--ids` reviews nothing):

```bash
npm run bank -- baby --dir recipe-bank-weekly --submit --ids "$(cat recipe-bank-weekly/published.txt)" --yes
npm run bank -- baby --dir recipe-bank-weekly --collect --wait
npm run bank -- baby --dir recipe-bank-weekly --load --yes
```

Recipes published before the weekly run without a review (726 in December 2026, mostly
the 870 dishes added that month) aren't part of it: review them once with the steps in
[Baby-friendly review](#baby-friendly-review-one-time).

## Simple meals

The dishes for the app's Simple meals screen (2, 3 or 4 ingredients) have their own
folder, `recipe-bank-simple/`, so give every command `--dir recipe-bank-simple`. Their plan
is written by hand, not with `plan`. Each dish in `recipe-bank-simple/plan.json` has a
`simple` part next to the usual fields:

```json
"simple": {
  "ingredients": ["egg", "garlic and herb cheese spread"],
  "brands": { "garlic and herb cheese spread": "Boursin" },
  "optional": "chive"
}
```

- `ingredients`: exactly the ones that count, named as on a shopping list. Salt, black
  pepper, plain cooking oil and water are free and never listed. The app counts the same
  way (`src/domain/simpleMeals.ts`).
- `brands` (optional): a brand to suggest. The recipe names the kind of product and keeps
  the brand as a tip on that ingredient.
- `optional` (optional): the one garnish the recipe may add.

Simple dishes have their own writing rules (`SIMPLE_RECIPE_SYSTEM` in `prompts.ts`). There's
no 20-minute version, since they're quick already. A high-protein version must keep the
count: more of something, or one ingredient swapped. Waits of an hour or more ("chill
overnight", "freeze 4 hours") stay out of `minutes`, and the app shows them as "10 min +
chill overnight". `validate.ts` rejects a dish that adds, drops or miscounts an ingredient,
or adds an optional one the plan didn't offer. The planned title is kept.

```bash
npm run bank -- coverage --dir recipe-bank-simple     # ingredient counts, meals, brand tips
npm run bank -- sample --dir recipe-bank-simple --slugs palmiers,boursin-soft-scrambled-eggs --yes
npm run bank -- submit --dir recipe-bank-simple --yes
npm run bank -- collect --dir recipe-bank-simple --wait
npm run bank -- load --dir recipe-bank-simple         # as drafts
npm run bank -- publish --dir recipe-bank-simple
```

`publish` without `--ids` publishes every generated draft in the table, whichever folder it
came from (never `ai-request` drafts). Publish one folder's drafts at a time, or pass
`--ids`. The first 350 dishes and 56 high-protein versions cost about $11 as batches with
Claude Opus 5.5.

## Cost

Each dish is three full recipes (main, 20-minute, high-protein) with nutrition, so 300
dishes is 900 recipes. Before any sample has run, the estimate assumes a generous 1,500
input and 8,000 output tokens per dish (the output includes the model's thinking): **about
$25 for 300 dishes** as a batch at Claude Opus 5.5 prices ($4 / $20 per million tokens,
halved for batches), so under 3 cents a recipe. Planning is about $1 and a 5-dish sample
under $1.

After a sample, every estimate uses the tokens your samples really used, and
`npm run bank -- cost` shows what's been spent and what the rest should cost. Ways to
spend less: `--effort medium` (less thinking), or `--model claude-sonnet-5-5` (half the
price per token). Try either on a sample and compare `review.md` before the full run.
Options: `--model <id>`, `--effort low|medium|high` (default `high`), `--dir <folder>`.

## If the machine is wiped

`plan.json` and `batches.json` are enough to carry on. Check them out on the new machine
and run `npm run bank -- collect`: a batch whose results aren't on this machine is
downloaded again (Anthropic keeps batch results for 29 days), then `build` and `load` work
as usual. Recipes written with `sample` aren't in a batch: if they weren't loaded yet,
write them again with `sample --slugs …`.

Planning asks for 20 dishes at a time (`--round`). If a reply comes back cut off, the
next round asks for half as many; what's planned so far is saved after every round.

## What gets checked

Every recipe is checked before it can reach the bank (`validate.ts`):

- times are realistic, and hands-on time is no more than total time
- calories match the protein, carbs and fat (within 20%)
- every non-optional, non-staple ingredient is used in the steps
- no duplicate ingredients, and no amounts inside ingredient names
- the main protein is one of the ingredients (a close name counts: "chicken thigh" for
  "boneless skinless chicken thigh"; the ingredient's own name is stored)
- the quick version takes 20 minutes or less, and less time than the recipe
- the high-protein version has at least 25% (and 8 g) more protein per serving, with
  the same servings
- tags like vegetarian, vegan, seafood, high-protein (30 g+) and quick are worked out
  from the recipe itself, not trusted from the model

A failing main recipe is rejected; a failing version is dropped and the recipe kept.
The database checks the shape again when rows are loaded.

## Correcting a recipe by hand

The checks catch what can be counted; reading `review.md` catches the rest: four steaks
in one skillet, oil heating through ten minutes of prep, a "20-minute" version that takes
25, ¼ cup of batter per muffin when the batter makes ⅓. Rather than pay to write a dish
again, write the fix in `recipe-bank/edits.json` (committed). Each entry names the dish,
the `at` of the result it corrects (from `generated.jsonl`), why, and the changes: replace
a step, replace text that appears exactly once in the steps, change an ingredient's
amount, name or package use, add or remove an ingredient or step, set the title, times
or nutrition, or drop a quick or high-protein version. `edits.ts` has the format.

`build` applies them, then runs every check above on the result, so a fix can't break a
rule unnoticed. A fix that doesn't apply rejects the dish rather than publish the version
it was meant to fix, and fixes for an older result are left out (the report says so) when
a dish is written again. To send fixes to recipes that are already published, run `load
--update-published --slugs …` for those dishes.

## Coverage

`coverage.ts` sets the balance as shares of the total, so the same plan shape works for
300 or 3,000 dishes. Dinners 50%, lunches 22%, breakfasts 14%, desserts 10%, sides 4%;
chicken 18%, seafood 12%, legumes 11%, sweet 10%, beef 9%, vegetable dishes 8%, and so on;
20% take 15 minutes or less and half take 16 to 30. Change `SHARES` to rebalance; keep
`sweet` equal to `dessert`, since every dessert is `sweet`.

### Desserts and baking

Desserts are a meal of their own (`dessert`) with their own protein family (`sweet`), so
they don't crowd out egg, dairy or vegetable dishes. They're left out of the time balance:
a pie takes as long as it takes, and counting it would push the planner toward no-bake
treats to keep weeknight dinners quick. The plan prompt spreads them across
cookies and bars, cakes, pies and crisps, quick breads and muffins, yeast breads,
puddings, frozen treats and no-bake treats, and favors what goes soft in the fridge
(bananas, berries, apples, milk, cream, yogurt). The recipe prompt asks for exact baking
amounts, the oven temperature, pan size, a bake-time range with a doneness cue, and
cooling or rising as steps of their own. Batches serve what they make (24 cookies = 24
servings, up to 48). `validate.ts` drops a `baking` tag when nothing goes in the oven.

The bank planned before desserts existed had none. They were added by growing the plan
from 562 dishes to 670: 65 desserts (cookies and bars, cakes, pies, cobblers and crisps,
quick and yeast breads, puddings, frozen and no-bake treats) plus 43 dishes that topped up
meals that were a little short. Planning cost a few dollars; each round now prints its
tokens and cost. Growing it again works the same way: raise `--total`, check `coverage`,
then `sample` and `cost` as above before `submit`:

```bash
npm run bank -- plan --total 700 --yes
npm run bank -- coverage
```

On a machine that didn't write the earlier dishes (a fresh cloud session, say), `cost`
and `submit` think the whole plan is still unwritten, since `generated.jsonl` isn't
committed. Name the new dishes with `--slugs` so only those are written (the new slugs
are the ones not in the plan's previous commit). Dishes already written on this machine
are still skipped:

```bash
npm run bank -- submit --slugs new-dish-a,new-dish-b --budget 9 --yes
```

The 108 dishes added for desserts went this way: a 5-dish sample ($0.49), then the other
103 as one batch ($4.34). All 108 passed the checks.

The next 200 grew the plan from 670 to 870. Planning cost about $7 this time: every round
checks new ideas against the whole list of titles, so rounds cost more as the bank grows,
and a round that runs out of room is retried at half the size. Then a 6-dish sample
($0.56) and the other 194 as one batch ($10.55, about 5½¢ a dish, as these recipes ran
longer than the estimate). All 200 passed the checks. Before loading, every recipe and
version was read through for amounts, missing ingredients, timing and technique. That
found 9 serious problems: a key lime pie that overflows a standard plate, oil left heating
through ten minutes of prep, and seven "20-minute" versions that take 23-28. It also found
about 55 smaller ones, such as understated times, crowded pans and a bagel weight that
didn't match the dough. 53 dishes were corrected in `edits.json` (124 changes). Two quick
versions that can't be done in 20 minutes with an oven preheat were dropped. The 200 were
then loaded and published by name (434 rows), and `load --update-published` sent the
fixed ingredient names to the 7 dishes already live with broken ones.

To load and publish only new dishes, name them; `publish --ids` takes row ids, which are
the dish slugs plus their versions (`<slug>-quick`, `<slug>-high-protein`):

```bash
npm run bank -- load --slugs new-dish-a,new-dish-b
npm run bank -- publish --ids new-dish-a,new-dish-a-quick,new-dish-b
```

Desserts and baking share the `dessert` meal in the plan, but only sweets get the
`dessert` tag: a focaccia or dinner rolls planned there come out as `baking` and `side`,
so the app doesn't offer them as dessert.

## World cuisines

`recipe-bank-cuisines/` holds 900 dishes that bring 87 cuisines to 12 dishes each, enough
for each to get its own Collections row (`MIN_CUISINE` in `src/domain/collections.ts`).
Cuisines include Peruvian, Ecuadorian, Guatemalan, Haitian, Persian, Georgian, Somali,
Burmese and Nepali. Give every command `--dir recipe-bank-cuisines`.

The plan wasn't written with `plan`. Each dish was chosen by web research, region by region:
the cuisine's best-loved everyday dishes, checked against cooks from that culture, tourism
and cultural sites, and food media. The research also confirmed each dish's defining
ingredients and a realistic time, and named a stand-in for anything specialty. The brief's
`idea` carries that, since it's all the writer sees. `research.md` lists the sources behind
every dish. Nothing is copied from them: the recipes are written from the briefs.

Rules the research followed, so that the recipes work in a US kitchen:
- no deep fryer, pit, spit, tandoor or outdoor-only grill; at most one shallow- or
  pot-fried dish per cuisine
- no whole animals, offal-centered dishes or hard-to-get meats
- goat and mutton written as lamb ("traditionally goat"); salt cod and oxtail named plainly

A cuisine's 12 counts what was already in the bank. Dishes shared across borders went to one
cuisine only.

Before the batch, the same 8 dishes were written at high and at medium effort. Both passed
every check and read equally well; medium cost about a quarter less. The other 892 went as
one batch at medium effort (`--effort medium`). Writing all 900 cost $50.67, including
writing again the 3 the checks rejected.

Every dish was then read, with its quick and high-protein versions, before publishing
(December 2026). 206 dishes have fixes in `edits.json`, each with its reason:
- **Safety.** Cured raw pork cooked through, pasteurized eggs where they aren't
  cooked, yuca peeled and cooked tender, frying pots sized and never more than half
  full, and a longer boil for cassava leaves.
- **Times.** Honest times where the steps took longer.
- **Kitchen fit.** Pans that fit, with batches and bigger pots.
- **Amounts.** Amounts that match the steps.
- **Quick versions.** 40 that couldn't be done in 20 minutes were dropped.

Quick versions that run a few minutes over 20 once chopping is counted were left as they are.

One dish is loaded but not published: sopa de caracol (Honduran conch soup). App versions
from before these meat and fish lists would call it vegetarian, since conch is its only
seafood. Publish it once phones have the app update. That also gives Honduran its 12th
dish and its own row:

```bash
npm run bank -- publish --dir recipe-bank-cuisines --ids sopa-de-caracol-honduran-conch-and-coconut-soup,sopa-de-caracol-honduran-conch-and-coconut-soup-quick,sopa-de-caracol-honduran-conch-and-coconut-soup-high-protein
```

Meat and fish names from these cuisines are in the app's lists (`MEAT` and `FISH` in
`src/domain/recipeTypes.ts`): goat, mutton, oxtail, saltfish, bacalao, belacan, prahok and
so on. The vegetarian tag and the app's own vegetarian test read those lists, so a curry goat
is never vegetarian. Basturma, barramundi and Swedish ansjovis are named in those recipes
("beef basturma", "barramundi fish fillet", "swedish anchovy fillet") so that the app on
phones before this update reads them as meat and fish too.
