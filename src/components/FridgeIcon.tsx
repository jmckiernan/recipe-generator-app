// A small refrigerator, drawn with plain views. There's no fridge emoji, and the
// ice cube we used before didn't read as "your food".
import { View } from 'react-native';
import { useColors } from './useTheme';

export function FridgeIcon({ size = 18, color, fill }: { size?: number; color?: string; fill?: string }) {
  const C = useColors();
  color ??= C.fridge;
  fill ??= C.fridgeFill;
  const w = Math.round(size * 0.68);
  const line = Math.max(1.5, size / 12);
  const handle = { position: 'absolute' as const, left: Math.round(w * 0.16), width: line, borderRadius: line, backgroundColor: color };
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no">
      <View style={{ width: w, height: size, borderWidth: line, borderColor: color, borderRadius: size * 0.14, backgroundColor: fill }}>
        {/* Freezer door on top, fridge door below. */}
        <View style={{ position: 'absolute', left: 0, right: 0, top: size * 0.36, height: line, backgroundColor: color }} />
        <View style={{ ...handle, top: size * 0.12, height: size * 0.14 }} />
        <View style={{ ...handle, top: size * 0.48, height: size * 0.22 }} />
      </View>
    </View>
  );
}
