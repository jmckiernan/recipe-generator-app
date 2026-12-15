// Admin → Recipe bank → one recipe: read it as phones get it, publish a draft,
// retire it or bring it back, delete a draft, and fix its details in a form or as
// JSON. Every change goes through an admin-only database function that checks the
// recipe again and writes the activity log (0017_admin_recipe_bank.sql). Before
// saving, the page also checks the recipe the way phones read it (bankRecipeProblem),
// since phones skip a recipe they can't read.

import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { bankRecipe, deleteBankDraft, setBankStatus, updateBankRecipe } from '../../../sync/adminBank';
import { bankRecipeProblem } from '../../../sync/bank';
import {
  type BankForm,
  bankMeta,
  type BankLink,
  type BankRow,
  type BankStatus,
  dropsBabyReview,
  editResultText,
  formFromRecipe,
  type IngredientForm,
  ORIGIN_LABEL,
  parseRecipeJson,
  recipeFromForm,
  sameRecipe,
  STATUS_LABEL,
  statusChangeText,
  type Use,
  VARIANT_LABEL,
} from '../../../domain/adminBank';
import { confirm } from '../../../components/confirm';
import { AdminPage, Field, Loading, type Note, NoteLine, useAction } from '../../../components/admin/AdminPage';
import { useLoad } from '../../../components/admin/hooks';
import { Button, Card, Chip, H2, Input, Muted, Row, useColors } from '../../../components/ui';

const when = (iso: string | null | undefined) => {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
};

const MONO = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

function statusColor(C: ReturnType<typeof useColors>, status: BankStatus): string {
  return status === 'published' ? C.primary : status === 'draft' ? C.warn : C.muted;
}

export default function AdminBankRecipe() {
  return (
    <AdminPage title="Recipe">
      <RecipePage />
    </AdminPage>
  );
}

/** Inside AdminPage, so nothing loads until you're known to be the admin. */
function RecipePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, error, reload } = useLoad(() => bankRecipe(String(id)), String(id));
  const [saved, setSaved] = useState<Note>();

  if (data === undefined || error) {
    return (
      <Card>
        <Loading error={error} />
      </Card>
    );
  }
  if (data === null) {
    return (
      <Card>
        <H2>No such recipe</H2>
        <Muted>It may have been deleted. If it&apos;s a draft, Admin needs 0017_admin_recipe_bank.sql run in the Supabase SQL Editor to see it.</Muted>
        <Button label="Back to the bank" kind="secondary" onPress={() => router.navigate('/admin/bank')} />
      </Card>
    );
  }
  const { row, versions, main } = data;
  return (
    <>
      <HeaderCard row={row} main={main} />
      <ActionsCard row={row} versions={versions} main={main} reload={reload} />
      {versions.length ? <VersionsCard versions={versions} /> : null}
      <NoteLine note={saved} />
      {/* A fresh editor after each save, filled from what the database kept. */}
      <EditCard
        key={row.updated_at}
        row={row}
        onSaved={(text) => {
          setSaved({ ok: true, text });
          reload();
        }}
      />
      <RecipeCard recipe={row.recipe} />
    </>
  );
}

function HeaderCard({ row, main }: { row: BankRow; main: BankLink | null }) {
  const C = useColors();
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text style={{ color: C.text, fontSize: 20, fontWeight: '700', flexShrink: 1 }}>{row.title}</Text>
        <Text style={{ color: statusColor(C, row.status), fontSize: 15, fontWeight: '700' }}>{STATUS_LABEL[row.status]}</Text>
      </Row>
      <Muted>{bankMeta(row)}</Muted>
      <Field label="Id">{row.id}</Field>
      <Field label="Where it came from">{ORIGIN_LABEL[row.origin]}</Field>
      {row.variant ? <Field label="Version">{VARIANT_LABEL[row.variant]}</Field> : null}
      {main ? (
        <Row>
          <Text style={{ color: C.muted, fontSize: 14 }}>
            Version of {main.title} ({STATUS_LABEL[main.status].toLowerCase()})
          </Text>
          <Button label="Open the main recipe" kind="secondary" onPress={() => router.navigate({ pathname: '/admin/bank/[id]', params: { id: main.id } })} />
        </Row>
      ) : null}
      {row.tags.length ? <Field label="Tags">{row.tags.join(', ')}</Field> : null}
      <Field label="Added">{when(row.created_at)}</Field>
      <Field label="Last changed">{when(row.updated_at)}</Field>
    </Card>
  );
}

function ActionsCard({ row, versions, main, reload }: { row: BankRow; versions: BankLink[]; main: BankLink | null; reload: () => void }) {
  const act = useAction();
  const blockedByMain = !!main && main.status !== 'published' && row.status !== 'published';

  async function change(to: 'published' | 'retired') {
    const verb = to === 'retired' ? 'Retire' : row.status === 'draft' ? 'Publish' : 'Bring back';
    if (!(await confirm(`${verb} “${row.title}”?`, statusChangeText(row, to, versions), verb, to === 'retired'))) return;
    const ok = await act.run(async () => {
      const r = await setBankStatus(row.id, to);
      const others = r.changed.filter((id) => id !== row.id);
      if (r.changed.length === 0) return 'It already was.';
      return `${to === 'retired' ? 'Retired' : 'Published'}${others.length ? `, with ${others.join(', ')}` : ''}.`;
    });
    if (ok) reload();
  }

  async function remove() {
    const drafts = versions.filter((v) => v.status === 'draft').map((v) => v.id);
    const also = drafts.length ? ` Its draft versions go too: ${drafts.join(', ')}.` : '';
    if (!(await confirm(`Delete the draft “${row.title}”?`, `It never reached phones, so nothing else changes. This can't be undone.${also}`, 'Delete'))) return;
    const ok = await act.run(async () => {
      await deleteBankDraft(row.id);
    });
    if (ok) router.navigate(main ? { pathname: '/admin/bank/[id]', params: { id: main.id } } : '/admin/bank');
  }

  return (
    <Card>
      <H2>{row.status === 'draft' ? 'Review' : row.status === 'published' ? 'On phones' : 'Retired'}</H2>
      {row.status === 'draft' ? (
        <>
          <Muted>A draft never reaches phones. Read it below, fix anything with Edit, then publish it, or delete it.</Muted>
          {row.origin === 'ai-request' ? (
            <Muted>
              This one came from someone&apos;s AI request: no versions, nutrition or baby-friendly review. Usually “npm run bank -- import-ai” has it written in
              full instead; publish it as it is only if it reads well.
            </Muted>
          ) : null}
          {blockedByMain ? <Muted>Publish its main recipe ({main?.title}) first: a version can&apos;t go out without it.</Muted> : null}
          <Row>
            <Button label="Publish" onPress={() => change('published')} disabled={act.busy || blockedByMain} />
            <Button label="Delete draft" kind="danger" onPress={remove} disabled={act.busy} />
          </Row>
        </>
      ) : row.status === 'published' ? (
        <>
          <Muted>Phones have this recipe. Retiring it takes it off phones at their next check{versions.length ? ', with its versions' : ''}.</Muted>
          <Button label="Retire" kind="danger" onPress={() => change('retired')} disabled={act.busy} />
        </>
      ) : (
        <>
          <Muted>Phones dropped this recipe. Bringing it back sends it to phones again{!main && versions.length ? '; its versions stay retired until you bring each back' : ''}.</Muted>
          {blockedByMain ? <Muted>Bring back its main recipe ({main?.title}) first.</Muted> : null}
          <Button label="Bring back" onPress={() => change('published')} disabled={act.busy || blockedByMain} />
        </>
      )}
      <NoteLine note={act.note} />
    </Card>
  );
}

function VersionsCard({ versions }: { versions: BankLink[] }) {
  const C = useColors();
  return (
    <Card>
      <H2>Versions</H2>
      {versions.map((v) => (
        <Pressable
          key={v.id}
          accessibilityRole="link"
          onPress={() => router.navigate({ pathname: '/admin/bank/[id]', params: { id: v.id } })}
          style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 4 }}
        >
          <Text style={{ color: C.primary, fontSize: 15, flexShrink: 1 }}>
            {v.variant ? VARIANT_LABEL[v.variant] : 'Version'}: {v.title}
          </Text>
          <Text style={{ color: statusColor(C, v.status), fontSize: 13, fontWeight: '600' }}>{STATUS_LABEL[v.status]}</Text>
        </Pressable>
      ))}
    </Card>
  );
}

// ---------- The recipe, as phones get it ----------

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown) => (typeof v === 'string' ? v : '');

function RecipeCard({ recipe }: { recipe: Record<string, unknown> }) {
  const C = useColors();
  const nutrition = recipe.nutrition as { kcal?: number; protein?: number; carbs?: number; fat?: number } | undefined;
  const baby = recipe.baby as { ok?: boolean; tips?: string[] } | undefined;
  return (
    <Card>
      <H2>The recipe</H2>
      {text(recipe.why) ? <Text style={{ color: C.text, fontSize: 14, fontStyle: 'italic' }}>{text(recipe.why)}</Text> : null}
      <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Ingredients</Text>
      {list(recipe.ingredients).map((raw, i) => {
        const ing = (raw ?? {}) as Record<string, unknown>;
        const use = text(ing.use);
        return (
          <Text key={i} style={{ color: C.text, fontSize: 14 }} selectable>
            • {text(ing.amount) ? `${text(ing.amount)} ` : ''}
            {text(ing.name)}
            {ing.optional === true ? ' (optional)' : ''}
            <Text style={{ color: C.muted }}>{use && use !== 'all' ? ` · uses ${use} of it` : ''}</Text>
          </Text>
        );
      })}
      <Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>Steps</Text>
      {list(recipe.steps).map((s, i) => (
        <Text key={i} style={{ color: C.text, fontSize: 14 }} selectable>
          {i + 1}. {text(s)}
        </Text>
      ))}
      {nutrition ? (
        <Field label="Nutrition a serving">
          {`${nutrition.kcal ?? '?'} kcal · ${nutrition.protein ?? '?'} g protein · ${nutrition.carbs ?? '?'} g carbs · ${nutrition.fat ?? '?'} g fat`}
        </Field>
      ) : (
        <Field label="Nutrition">Not worked out</Field>
      )}
      <Field label="Baby-friendly review">
        {!baby ? 'None (the app’s own rules decide)' : baby.ok ? `Suitable${baby.tips?.length ? ` · ${baby.tips.join(' ')}` : ''}` : 'Not suitable'}
      </Field>
      {text(recipe.sourceUrl) ? <Field label="Source">{text(recipe.sourceUrl)}</Field> : null}
    </Card>
  );
}

// ---------- Editing ----------

const USES: { value: Use; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'half', label: 'Half' },
  { value: 'some', label: 'Some' },
];

function EditCard({ row, onSaved }: { row: BankRow; onSaved: (text: string) => void }) {
  const C = useColors();
  const [mode, setMode] = useState<'closed' | 'form' | 'json'>('closed');
  const [form, setForm] = useState<BankForm>(() => formFromRecipe(row.recipe));
  const [json, setJson] = useState(() => JSON.stringify(row.recipe, null, 2));
  const act = useAction();

  if (mode === 'closed') {
    return (
      <Card>
        <H2>Edit</H2>
        <Muted>Fix the title, times, ingredients or steps. Changes to a published recipe reach phones at their next check.</Muted>
        <Row>
          <Button label="Edit" onPress={() => setMode('form')} />
          <Button label="Edit the JSON" kind="secondary" onPress={() => setMode('json')} />
        </Row>
      </Card>
    );
  }

  async function save() {
    const built = mode === 'form' ? recipeFromForm(row.recipe, form) : parseRecipeJson(json);
    if ('error' in built) {
      act.setNote({ ok: false, text: built.error });
      return;
    }
    const recipe = built.recipe;
    if (sameRecipe(recipe, row.recipe)) {
      act.setNote({ ok: true, text: 'Nothing changed.' });
      return;
    }
    // The database fills id and version from the row, so check what it will keep.
    const kept = { ...recipe, id: row.id, ...(row.variant_of ? { variantOf: row.variant_of, variant: row.variant } : {}) };
    const problem = bankRecipeProblem(row.id, kept);
    if (problem) {
      act.setNote({ ok: false, text: `Phones would skip this recipe (${problem}). Fix that first.` });
      return;
    }
    if (dropsBabyReview(row.recipe, recipe)) {
      const ok = await confirm(
        'Drop the baby-friendly review?',
        'The ingredients or steps changed, so the review no longer fits. The app’s own rules decide until the bank tool reviews it again (npm run bank -- baby).',
        'Save',
        false,
      );
      if (!ok) return;
    }
    await act.run(async () => {
      const r = await updateBankRecipe(row.id, recipe);
      onSaved(editResultText(r));
    });
  }

  function cancel() {
    setForm(formFromRecipe(row.recipe));
    setJson(JSON.stringify(row.recipe, null, 2));
    act.setNote(undefined);
    setMode('closed');
  }

  const set = (patch: Partial<BankForm>) => setForm({ ...form, ...patch });
  const setIngredient = (i: number, patch: Partial<IngredientForm>) =>
    set({ ingredients: form.ingredients.map((ing, j) => (j === i ? { ...ing, ...patch } : ing)) });

  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <H2>Edit</H2>
        <Row>
          <Chip label="Form" active={mode === 'form'} onPress={() => setMode('form')} />
          <Chip label="JSON" active={mode === 'json'} onPress={() => setMode('json')} />
        </Row>
      </Row>
      {mode === 'json' ? (
        <>
          <Muted>
            The whole recipe as stored. The row decides id, source and version, whatever this says. Changes in the form aren&apos;t in here: save one
            or the other.
          </Muted>
          <Input
            value={json}
            onChangeText={setJson}
            multiline
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            accessibilityLabel="Recipe JSON"
            style={{ minHeight: 360, fontFamily: MONO, fontSize: 13, textAlignVertical: 'top' }}
          />
        </>
      ) : (
        <>
          <Label text="Title" />
          <Input value={form.title} onChangeText={(v) => set({ title: v })} accessibilityLabel="Title" />
          <Row style={{ alignItems: 'flex-start' }}>
            <NumberBox label="Minutes in all" value={form.minutes} onChange={(v) => set({ minutes: v })} />
            <NumberBox label="Hands-on minutes" value={form.activeMinutes} onChange={(v) => set({ activeMinutes: v })} />
            <NumberBox label="Servings" value={form.servings} onChange={(v) => set({ servings: v })} />
          </Row>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
              <Label text="Cuisine" />
              <Input value={form.cuisine} onChangeText={(v) => set({ cuisine: v })} accessibilityLabel="Cuisine" autoCapitalize="none" />
            </View>
            <View style={{ flex: 1, minWidth: 180, gap: 4 }}>
              <Label text="Main protein" />
              <Input value={form.mainProtein} onChangeText={(v) => set({ mainProtein: v })} accessibilityLabel="Main protein" autoCapitalize="none" />
            </View>
          </Row>
          <Label text="Tags, separated by commas" />
          <Input value={form.tags} onChangeText={(v) => set({ tags: v })} accessibilityLabel="Tags" autoCapitalize="none" />
          <Label text="Why it's good (optional)" />
          <Input value={form.why} onChangeText={(v) => set({ why: v })} accessibilityLabel="Why it's good" multiline />

          <Label text="Ingredients: amount, name, how much of the package it uses, optional" />
          {form.ingredients.map((ing, i) => (
            <View key={i} style={{ gap: 6, paddingVertical: 6, borderTopWidth: i === 0 ? 0 : 1, borderColor: C.border }}>
              <Row>
                <Input
                  value={ing.amount}
                  onChangeText={(v) => setIngredient(i, { amount: v })}
                  placeholder="Amount"
                  accessibilityLabel={`Ingredient ${i + 1} amount`}
                  style={{ width: 120 }}
                />
                <Input
                  value={ing.name}
                  onChangeText={(v) => setIngredient(i, { name: v })}
                  placeholder="Name"
                  autoCapitalize="none"
                  accessibilityLabel={`Ingredient ${i + 1} name`}
                  style={{ flex: 1, minWidth: 160 }}
                />
              </Row>
              <Row>
                {USES.map((u) => (
                  <Chip key={u.value} label={u.label} active={ing.use === u.value} onPress={() => setIngredient(i, { use: u.value })} />
                ))}
                <Chip label="Optional" active={ing.optional} onPress={() => setIngredient(i, { optional: !ing.optional })} />
                <Chip label="Remove" onPress={() => set({ ingredients: form.ingredients.filter((_, j) => j !== i) })} />
              </Row>
            </View>
          ))}
          <Button
            label="Add an ingredient"
            kind="secondary"
            onPress={() => set({ ingredients: [...form.ingredients, { name: '', amount: '', use: 'all', optional: false, rest: {} }] })}
          />
          <Label text="Steps, one a line" />
          <Input
            value={form.steps}
            onChangeText={(v) => set({ steps: v })}
            multiline
            accessibilityLabel="Steps"
            style={{ minHeight: 200, textAlignVertical: 'top' }}
          />
          <Muted>Nutrition, store details and add-ons stay as they are; change them in the JSON if you need to.</Muted>
        </>
      )}
      <NoteLine note={act.note} />
      <Row>
        <Button label={act.busy ? 'Saving…' : 'Save'} onPress={save} disabled={act.busy} />
        <Button label="Cancel" kind="secondary" onPress={cancel} disabled={act.busy} />
      </Row>
    </Card>
  );
}

function Label({ text: t }: { text: string }) {
  const C = useColors();
  return <Text style={{ color: C.muted, fontSize: 13, fontWeight: '600' }}>{t}</Text>;
}

function NumberBox({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <View style={{ gap: 4, width: 150 }}>
      <Label text={label} />
      <Input value={value} onChangeText={onChange} keyboardType="number-pad" accessibilityLabel={label} />
    </View>
  );
}
