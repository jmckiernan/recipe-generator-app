// Admin → Recipe bank: the search pattern, the editor's form (fields it doesn't show
// survive a save), the check phones run on a recipe, the confirm wording for status
// changes, and the activity log lines. The database side is
// supabase/tests/admin_recipe_bank_test.sql.

import {
  bankMeta,
  dropsBabyReview,
  editResultText,
  formFromRecipe,
  looksLikeId,
  parseRecipeJson,
  recipeFromForm,
  sameRecipe,
  statusChangeText,
  titlePattern,
} from '../src/domain/adminBank';
import { describeActivity } from '../src/domain/adminUsers';
import { bankRecipeProblem, parseBankRecipe } from '../src/sync/bank';

const CHILI = {
  id: 'chili',
  source: 'bank',
  title: 'Chili',
  kind: 'recipe',
  minutes: 40,
  activeMinutes: 15,
  servings: 4,
  cuisine: 'mexican',
  tags: ['dinner', 'make-ahead'],
  ingredients: [
    { name: 'black beans', use: 'all', amount: '2 cans', aisle: 'canned' },
    { name: 'onion', use: 'half', optional: true, contains: [] },
  ],
  steps: ['Chop the onion.', 'Simmer it all.'],
  nutrition: { kcal: 420, protein: 22, carbs: 50, fat: 9 },
  baby: { ok: true, tips: ['Mash the beans.'] },
};

describe('search', () => {
  it('matches the words in order, with anything between', () => {
    expect(titlePattern('  chicken   tacos ')).toBe('%chicken%tacos%');
    expect(titlePattern('')).toBe('%');
  });
  it('escapes LIKE wildcards so they match themselves', () => {
    expect(titlePattern('100% beef_burger')).toBe('%100\\%%beef\\_burger%');
    expect(titlePattern('a\\b')).toBe('%a\\\\b%');
  });
  it('tries ids only for id-shaped text', () => {
    expect(looksLikeId('chili-quick')).toBe(true);
    expect(looksLikeId('Chili')).toBe(true);
    expect(looksLikeId('chili con carne')).toBe(false);
    expect(looksLikeId('x')).toBe(false);
    expect(looksLikeId('beans,rice')).toBe(false);
  });
  it('describes a row in one line', () => {
    expect(bankMeta({ minutes: 25, servings: 1, cuisine: 'thai', kcal: 510, protein_g: 31, kind: 'recipe' })).toBe(
      '25 min · 1 serving · Thai · 510 kcal · 31 g protein',
    );
    expect(bankMeta({ minutes: 5, servings: 2, cuisine: null, kcal: null, protein_g: null, kind: 'assembly' })).toBe('5 min · 2 servings · no-cook');
  });
});

describe('the editor', () => {
  it('round-trips a recipe unchanged', () => {
    const out = recipeFromForm(CHILI, formFromRecipe(CHILI));
    expect('recipe' in out && sameRecipe(out.recipe, CHILI)).toBe(true);
  });

  it('keeps what the form does not show, and ingredient fields it hides', () => {
    const f = formFromRecipe(CHILI);
    f.title = '  Three-bean chili ';
    f.ingredients[0].amount = '3 cans';
    f.ingredients[1].optional = false;
    const out = recipeFromForm(CHILI, f);
    if (!('recipe' in out)) throw new Error(out.error);
    expect(out.recipe.title).toBe('Three-bean chili');
    expect(out.recipe.nutrition).toEqual(CHILI.nutrition);
    expect(out.recipe.baby).toEqual(CHILI.baby);
    expect(out.recipe.ingredients).toEqual([
      { name: 'black beans', use: 'all', amount: '3 cans', aisle: 'canned' },
      { name: 'onion', use: 'half', contains: [] },
    ]);
  });

  it('drops blank optional fields and tidies tags and steps', () => {
    const f = formFromRecipe(CHILI);
    f.activeMinutes = '';
    f.cuisine = ' ';
    f.tags = 'Dinner, , dinner , Spicy';
    f.steps = '  Chop.\n\n Simmer. \n';
    f.ingredients.push({ name: '', amount: '', use: 'all', optional: false, rest: {} });
    const out = recipeFromForm(CHILI, f);
    if (!('recipe' in out)) throw new Error(out.error);
    expect(out.recipe).not.toHaveProperty('activeMinutes');
    expect(out.recipe).not.toHaveProperty('cuisine');
    expect(out.recipe.tags).toEqual(['dinner', 'spicy']);
    expect(out.recipe.steps).toEqual(['Chop.', 'Simmer.']);
    expect(out.recipe.ingredients).toHaveLength(2);
  });

  it.each([
    [{ title: ' ' }, 'title'],
    [{ minutes: '0' }, 'Minutes'],
    [{ minutes: '12.5' }, 'Minutes'],
    [{ activeMinutes: '50' }, 'Hands-on'],
    [{ servings: '0' }, 'Servings'],
    [{ steps: ' \n ' }, 'step'],
  ])('refuses %p', (patch, word) => {
    const out = recipeFromForm(CHILI, { ...formFromRecipe(CHILI), ...patch });
    expect('error' in out && out.error).toContain(word);
  });

  it('refuses an ingredient with an amount but no name, and a recipe with none', () => {
    const f = formFromRecipe(CHILI);
    f.ingredients[0].name = ' '; // "2 cans" of nothing
    expect('error' in recipeFromForm(CHILI, f)).toBe(true);
    expect('error' in recipeFromForm(CHILI, { ...f, ingredients: [] })).toBe(true);
  });

  it('puts a step with a line break on one line', () => {
    expect(formFromRecipe({ ...CHILI, steps: ['Chop\n the onion.', 'Simmer.'] }).steps).toBe('Chop the onion.\nSimmer.');
  });

  it('reads JSON objects only', () => {
    expect(parseRecipeJson('{"title": "x"}')).toEqual({ recipe: { title: 'x' } });
    expect('error' in parseRecipeJson('[1]')).toBe(true);
    expect('error' in parseRecipeJson('{oops')).toBe(true);
  });

  it('knows when the baby review goes', () => {
    expect(dropsBabyReview(CHILI, { ...CHILI, title: 'New' })).toBe(false);
    expect(dropsBabyReview(CHILI, { ...CHILI, steps: ['Just simmer.'] })).toBe(true);
    const { baby: _baby, ...noReview } = CHILI;
    expect(dropsBabyReview(CHILI, { ...noReview, steps: ['Just simmer.'] })).toBe(false);
  });

  it('says what a save did', () => {
    expect(editResultText({ changed: [], baby_review_dropped: false })).toBe('Nothing changed.');
    expect(editResultText({ changed: ['steps', 'title'], baby_review_dropped: true })).toMatch(/^Saved \(steps, title\)\. The baby-friendly review was dropped/);
  });
});

describe('phones read the recipe before Admin saves it', () => {
  it('takes a good recipe, as the download does', () => {
    expect(bankRecipeProblem('chili', CHILI)).toBeUndefined();
    expect(parseBankRecipe({ id: 'chili', recipe: CHILI, status: 'published', variant_of: null, variant: null, updated_at: '' })).toBeDefined();
  });
  it('names what phones would skip it for', () => {
    expect(bankRecipeProblem('chili', { ...CHILI, nutrition: { kcal: 400 } })).toMatch(/^nutrition\.protein/);
    expect(bankRecipeProblem('chili', { ...CHILI, kind: 'stew' })).toMatch(/^kind/);
    expect(bankRecipeProblem('chili', { ...CHILI, ingredients: [{ name: 'beans', use: 'lots' }] })).toMatch(/^ingredients\.0\.use/);
    expect(bankRecipeProblem('beans', CHILI)).toContain('"chili"');
  });
});

describe('status changes', () => {
  const versions = [
    { id: 'chili-quick', title: 'Quick chili', status: 'published' as const, variant: 'quick' as const },
    { id: 'chili-high-protein', title: 'High-protein chili', status: 'retired' as const, variant: 'high-protein' as const },
  ];
  it('retiring takes live versions with it', () => {
    expect(statusChangeText({ status: 'published', variant_of: null }, 'retired', versions)).toContain('Its version is retired with it.');
  });
  it('publishing a draft takes its draft versions', () => {
    const drafts = versions.map((v) => ({ ...v, status: 'draft' as const }));
    expect(statusChangeText({ status: 'draft', variant_of: null }, 'published', drafts)).toContain('Its 2 draft versions are published with it.');
  });
  it('bringing a recipe back leaves its versions retired', () => {
    expect(statusChangeText({ status: 'retired', variant_of: null }, 'published', versions)).toContain('Its versions stay retired');
    expect(statusChangeText({ status: 'retired', variant_of: 'chili' }, 'published', [])).not.toContain('versions');
  });
});

describe('the activity log', () => {
  const line = (action: string, detail: Record<string, unknown>) => describeActivity({ action, detail });
  it('describes bank changes', () => {
    expect(line('bank_status', { id: 'tacos', title: 'Tacos', old: 'draft', new: 'published', versions: ['tacos-quick'] })).toBe(
      'Published the bank recipe “Tacos”, with tacos-quick',
    );
    expect(line('bank_status', { id: 'chili', title: 'Chili', old: 'published', new: 'retired', versions: [] })).toBe('Retired the bank recipe “Chili”');
    expect(line('bank_status', { id: 'chili', title: 'Chili', old: 'retired', new: 'published', versions: [] })).toBe('Brought back the bank recipe “Chili”');
    expect(line('bank_edit', { id: 'chili', title: 'Chili', changed: ['steps'], baby_review_dropped: true })).toBe(
      'Edited the bank recipe “Chili” (steps); the baby-friendly review was dropped',
    );
    expect(line('bank_delete', { id: 'wraps', title: 'Wraps', deleted: ['wraps', 'wraps-quick'] })).toBe('Deleted the draft “Wraps” and 1 draft version');
  });
});
