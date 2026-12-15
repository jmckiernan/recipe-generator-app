# Recipe bank generator

Fills the Supabase `recipe_bank` table (`supabase/migrations/0007_recipe_bank.sql`) with
ready-made recipes. For each dish, Claude writes the recipe plus a **20-minute version**
and a **high-protein version**. The app downloads them and serves them without an AI call.

Work happens in `recipe-bank/`. Supabase holds the real bank. The raw results there are
git-ignored, but commit `plan.json` and `batches.json` after `plan` and `submit`: with them,
a fresh machine can pick up where you left off (see [If the machine is wiped](#if-the-machine-is-wiped)).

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

- It uses Claude Opus 5.5 at medium effort (change with `--model` and `--effort`).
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
dishes people actually wanted. Add `--limit N` to take only the oldest N.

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

## Coverage

`coverage.ts` sets the balance as shares of the total, so the same plan shape works for
300 or 3,000 dishes. Dinners 55%, lunches 25%, breakfasts 15%, sides 5%; chicken 20%,
seafood 13%, legumes 12%, vegetable dishes 12%, beef 10%, and so on; 20% take 15 minutes
or less and half take 16 to 30. Change `SHARES` to rebalance.
