// A search field with a clear (✕) button. Used by the recipe search on Collections,
// Tonight and Week plan.

import { Pressable, Text, View } from 'react-native';
import { useT } from '../i18n/LanguageProvider';
import { Input, useColors } from './ui';

export function SearchBox({
  value,
  onChange,
  placeholder,
  onSubmit,
  testID,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder: string;
  onSubmit?: () => void;
  testID?: string;
}) {
  const { t } = useT();
  const C = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', minWidth: 0 }}>
      <Input
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
        autoCorrect={false}
        autoCapitalize="none"
        testID={testID}
        style={{ flex: 1, minWidth: 0, paddingLeft: 36, paddingRight: value ? 40 : 12 }}
      />
      <Text style={{ position: 'absolute', left: 12, fontSize: 15, color: C.muted }} pointerEvents="none">
        ⌕
      </Text>
      {!!value && (
        <Pressable
          onPress={() => onChange('')}
          accessibilityRole="button"
          accessibilityLabel={t('library.search.clear')}
          hitSlop={8}
          style={{ position: 'absolute', right: 8, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: C.border }}
        >
          <Text style={{ color: C.text, fontSize: 13, fontWeight: '700' }}>✕</Text>
        </Pressable>
      )}
    </View>
  );
}
