import { useEffect, useRef, useState } from 'react';
import { Animated, LayoutChangeEvent, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, Text } from '../theme';
import { motionReduced, PressableScale, RADIUS, SPACE } from '../ui';

type IconName = keyof typeof Ionicons.glyphMap;

export interface TileOption<T extends string> {
  key: T;
  label: string;
  value: string; // the big figure: a count or an amount
  icon: IconName;
  tint?: typeof C.text; // colour of the figure; defaults to the text colour
}

// The app's switch between views of the same list (All / Named / Unnamed, Debit / Credit,
// Spend / Income): equal tiles, each with a label and a figure for what it holds. Exactly
// one is selected. A blue outline slides to the chosen tile, so the switch is visible at once.
export function TileSwitch<T extends string>(
  { options, value, onChange }: {
    options: ReadonlyArray<TileOption<T>>; value: T; onChange: (v: T) => void;
  },
) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const x = useRef(new Animated.Value(0)).current;
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const tileWidth = size.width > 0 ? (size.width - SPACE.sm * (options.length - 1)) / options.length : 0;
  const first = useRef(true);

  useEffect(() => {
    const to = index * (tileWidth + SPACE.sm);
    if (first.current || motionReduced() || tileWidth === 0) {
      x.setValue(to);
      first.current = tileWidth === 0;
    } else {
      Animated.spring(x, { toValue: to, speed: 24, bounciness: 5, useNativeDriver: true }).start();
    }
  }, [index, tileWidth, x]);

  return (
    <View
      style={styles.row} accessibilityRole="tablist"
      onLayout={(e: LayoutChangeEvent) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}
    >
      {tileWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.outline, { width: tileWidth, height: size.height, transform: [{ translateX: x }] }]}
        />
      ) : null}
      {options.map((o) => {
        const on = o.key === value;
        return (
          <PressableScale
            key={o.key} onPress={() => onChange(o.key)} selected={on}
            style={styles.tile} label={`${o.label}, ${o.value}`}
          >
            <View style={styles.head}>
              <View style={[styles.icon, on && { backgroundColor: C.accentBg }]}>
                <Ionicons name={o.icon} size={14} color={(on ? C.link : C.muted) as string} />
              </View>
              <Text style={styles.label} numberOfLines={1}>{o.label}</Text>
              {on ? <Ionicons name="checkmark-circle" size={16} color={C.link as string} /> : null}
            </View>
            <Text style={[styles.value, { color: o.tint ?? C.text }]} numberOfLines={1} adjustsFontSizeToFit>
              {o.value}
            </Text>
          </PressableScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE.sm },
  tile: {
    flex: 1, backgroundColor: C.card, borderRadius: RADIUS.lg, padding: SPACE.md, gap: 6,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, minHeight: 64,
  },
  // Drawn over the tiles, so it needs no layout of its own.
  outline: {
    position: 'absolute', top: 0, left: 0, zIndex: 1,
    borderWidth: 2, borderColor: C.link, borderRadius: RADIUS.lg,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  icon: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, color: C.muted, flex: 1 },
  value: { fontSize: 20, fontWeight: '700' },
});
