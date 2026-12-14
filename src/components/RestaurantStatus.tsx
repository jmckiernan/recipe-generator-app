// Under "Favorite restaurants": what FridgeChef does with each one, so you can
// tell it's being used. Built-in and saved copycat recipes count; for any
// restaurant, the AI can make home versions of its menu.
import { Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAppData } from '../state';
import { isFavoriteRestaurant } from '../domain/matcher';
import { BUILTIN_RECIPES } from '../data/recipes';
import { aiConfigured } from '../ai/client';
import { useT } from '../i18n/LanguageProvider';
import { useColors, Chip, Muted, Row } from './ui';

/** Restaurants we have built-in copycat recipes for. */
export const KNOWN_RESTAURANTS = Array.from(
  new Set(BUILTIN_RECIPES.map((r) => r.copycat?.restaurant).filter((x): x is string => !!x)),
).sort();

export function RestaurantStatus({ onAdd, onRemove }: { onAdd: (name: string) => void; onRemove: (name: string) => void }) {
  const { t } = useT();
  const C = useColors();
  const { profile, allRecipes } = useAppData();
  const favorites = profile.favoriteRestaurants;
  const ai = aiConfigured();
  const suggestions = KNOWN_RESTAURANTS.filter((k) => !isFavoriteRestaurant(k, favorites));

  return (
    <View style={{ gap: 8 }}>
      {favorites.map((name) => {
        const copies = allRecipes.filter((r) => r.copycat && isFavoriteRestaurant(r.copycat.restaurant, [name]));
        return (
          <View key={name} style={{ gap: 4, paddingTop: 6, borderTopWidth: 1, borderTopColor: C.border }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 15, fontWeight: '600', color: C.text, flexShrink: 1 }}>{name}</Text>
              <Chip label={t('common.remove')} onPress={() => onRemove(name)} />
            </Row>
            {copies.length > 0 ? (
              <Text style={{ fontSize: 14, color: C.primary }}>
                {t('tonight.restaurants.copycats', { count: copies.length, titles: copies.map((r) => r.title).join(', ') })}
              </Text>
            ) : (
              <Muted>
                {t('tonight.restaurants.noneYet')} {ai ? t('tonight.restaurants.aiNote') : ''}
              </Muted>
            )}
            {ai && (
              <Row>
                <Chip
                  label={t('tonight.restaurants.getIdeas')}
                  onPress={() =>
                    router.navigate({
                      pathname: '/',
                      params: { ask: `Cheaper home versions of popular dishes from ${name}`, buy: '3' },
                    })
                  }
                />
              </Row>
            )}
          </View>
        );
      })}
      {suggestions.length > 0 && (
        <>
          <Muted>{t('tonight.restaurants.builtIn')}</Muted>
          <Row>
            {suggestions.map((k) => (
              <Chip key={k} label={`+ ${k}`} onPress={() => onAdd(k)} />
            ))}
          </Row>
        </>
      )}
    </View>
  );
}
