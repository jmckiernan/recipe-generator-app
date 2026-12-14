// Shopping list (feature #7): add manually or from recipes and suggestions,
// check items off at the store, then move them into My Food in one tap.
// Items from store meals are grouped under their store. "Send to…" hands the list
// to Instacart or Walmart, copies it, or shares it (feature 12).

import { useMemo, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { useAppData } from '../../state';
import { listSuggestions } from '../../domain/shopping';
import { groupByStore } from '../../domain/storeMeals';
import { storeName } from '../../data/storeMeals';
import type { StoreId } from '../../domain/types';
import { parseQuickAdd } from '../../domain/quickAdd';
import * as repo from '../../db/repo';
import { Button, useColors, Card, Chip, H2, Input, Muted, Row } from '../../components/ui';
import { Columns, Page } from '../../components/layout';
import { RunningLow } from '../../components/RunningLow';
import { withoutRestock } from '../../domain/restock';
import { SendToDelivery } from '../../components/SendToDelivery';
import { BudgetBar } from '../../components/BudgetBar';
import { deliveryItems } from '../../domain/delivery';

export default function ShoppingList() {
  const C = useColors();
  const db = useSQLiteContext();
  const { shopping, items, allRecipes, planningProfile: profile, tasteRatings: ratings, usedCounts, refresh } = useAppData();
  const [text, setText] = useState('');
  const [toast, setToast] = useState<string>();
  // Foods shown under "Running low soon" aren't repeated under Suggestions.
  const [restockNames, setRestockNames] = useState<string[]>([]);

  const suggestions = useMemo(
    () =>
      listSuggestions({
        inventory: items,
        recipes: allRecipes,
        profile,
        ratings,
        list: shopping,
        usedCounts,
      })
        .filter(withoutRestock(restockNames))
        .slice(0, 6),
    [items, allRecipes, profile, ratings, shopping, usedCounts, restockNames],
  );
  const unchecked = shopping.filter((s) => !s.checked);
  const checked = shopping.filter((s) => s.checked);
  // Store meals put their items under a store ("Trader Joe's"); everything else is "Anywhere".
  const byStore = groupByStore(unchecked);
  const storeSections = byStore.some((g) => g.store);
  const sectionTitle = (store?: StoreId) => (store ? storeName(store) : 'Anywhere');
  // Send to… (Instacart, Walmart, copy, share): unchecked items, minus staples you have.
  const toSend = useMemo(() => deliveryItems(shopping, profile.staples), [shopping, profile.staples]);
  const skippedStaples = deliveryItems(shopping).length - toSend.length;
  const shareText =
    'Shopping list:\n' +
    byStore
      .map((grp) => (storeSections ? `${sectionTitle(grp.store)}:\n` : '') + grp.items.map((i) => `☐ ${i.name}`).join('\n'))
      .join('\n\n');

  async function addTyped() {
    const names = parseQuickAdd(text).map((e) => ({ name: e.name }));
    if (!names.length) return;
    await repo.addToShopping(db, names);
    setText('');
    await refresh();
  }

  async function moveToFood() {
    const n = await repo.moveCheckedToInventory(db);
    setToast(`Added ${n} item${n === 1 ? '' : 's'} to My Food`);
    await refresh();
  }

  return (
    <Page
      title="Shopping list"
      subtitle={unchecked.length ? `${unchecked.length} to buy${checked.length ? ` · ${checked.length} in the cart` : ''}` : undefined}
    >
      <Columns
        sideWidth={340}
        main={
          <>
            <Card>
              <Row>
                <Input
                  value={text}
                  onChangeText={setText}
                  placeholder="Add items: eggs, tortillas, limes"
                  onSubmitEditing={addTyped}
                  returnKeyType="done"
                  style={{ flex: 1 }}
                />
                <Chip label="Add" onPress={addTyped} />
              </Row>
            </Card>

            {unchecked.length === 0 && checked.length === 0 && (
              <Muted>Your list is empty. Add items above, or from a recipe&apos;s missing ingredients.</Muted>
            )}

            {unchecked.length > 0 && (
              <Card>
                <H2>To buy ({unchecked.length})</H2>
                <BudgetBar names={shopping.map((i) => i.name)} note={checked.length ? 'includes what’s in the cart' : undefined} />
                {byStore.map((grp) => (
                  <View key={grp.store ?? 'anywhere'} style={{ gap: 4 }}>
                    {storeSections && (
                      <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: 6 }}>
                        {sectionTitle(grp.store)} ({grp.items.length})
                      </Text>
                    )}
                    {grp.items.map((i) => (
                      <ListRow key={i.id} id={i.id} name={i.name} reason={i.reason} checked={false} />
                    ))}
                  </View>
                ))}
                <SendToDelivery items={toSend} skipped={skippedStaples} shareText={shareText} />
              </Card>
            )}

            {checked.length > 0 && (
              <Card>
                <H2>In the cart ({checked.length})</H2>
                {checked.map((i) => (
                  <ListRow key={i.id} id={i.id} name={i.name} reason={i.reason} checked />
                ))}
                <Button label="Home from the store: add to My Food" onPress={moveToFood} />
              </Card>
            )}
            {toast && <Text style={{ color: C.primary, fontWeight: '600' }}>{toast}</Text>}
          </>
        }
        side={
          <>
            <RunningLow onShown={setRestockNames} />
            {suggestions.length > 0 && (
              <Card>
                <H2>Suggestions</H2>
                {suggestions.map((sg) => (
                  <Row
                    key={sg.name}
                    style={{
                      justifyContent: 'space-between',
                      flexWrap: 'nowrap',
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text
                        style={{
                          fontSize: 15,
                          fontWeight: '600',
                          color: C.text,
                        }}
                      >
                        {sg.name}
                      </Text>
                      <Text style={{ fontSize: 13, color: C.muted }}>{sg.reason}</Text>
                    </View>
                    <Chip
                      label="+ Add"
                      onPress={async () => {
                        await repo.addToShopping(db, [{ name: sg.name, reason: sg.reason }]);
                        await refresh();
                      }}
                    />
                  </Row>
                ))}
              </Card>
            )}
          </>
        }
      />
    </Page>
  );
}

function ListRow({ id, name, reason, checked }: { id: number; name: string; reason: string; checked: boolean }) {
  const C = useColors();
  const db = useSQLiteContext();
  const { refresh } = useAppData();
  return (
    <Row
      style={{
        justifyContent: 'space-between',
        flexWrap: 'nowrap',
        paddingVertical: 4,
      }}
    >
      <Pressable
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={name}
        onPress={async () => {
          await repo.setShoppingChecked(db, id, !checked);
          await refresh();
        }}
      >
        <Text style={{ fontSize: 20, color: checked ? C.primary : C.border }}>{checked ? '☑' : '☐'}</Text>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: 16,
              color: checked ? C.muted : C.text,
              textDecorationLine: checked ? 'line-through' : 'none',
            }}
          >
            {name}
          </Text>
          {!!reason && <Text style={{ fontSize: 12, color: C.muted }}>{reason}</Text>}
        </View>
      </Pressable>
      <Pressable
        accessibilityLabel={`Remove ${name}`}
        hitSlop={8}
        onPress={async () => {
          await repo.removeShopping(db, id);
          await refresh();
        }}
      >
        <Text style={{ color: C.muted, fontSize: 16 }}>✕</Text>
      </Pressable>
    </Row>
  );
}
