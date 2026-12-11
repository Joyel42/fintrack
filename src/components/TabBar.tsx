import { useEffect, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  Easing, SharedValue, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { C, Text } from '../theme';
import { motionReduced, useReduceTransparency } from '../ui';

type IconName = keyof typeof Ionicons.glyphMap;

const ITEMS: Record<string, { label: string; icon: IconName; iconOff: IconName }> = {
  index: { label: 'Home', icon: 'home', iconOff: 'home-outline' },
  transactions: { label: 'Transactions', icon: 'swap-horizontal', iconOff: 'swap-horizontal-outline' },
  insights: { label: 'Insights', icon: 'stats-chart', iconOff: 'stats-chart-outline' },
  plan: { label: 'Plan', icon: 'wallet', iconOff: 'wallet-outline' },
};

export const BAR_HEIGHT = 62;
// Content on the tab screens ends this far above the bottom, so the floating bar never covers it.
export const TAB_SPACE = BAR_HEIGHT + 56;

const PAD = 6; // inside the bar, around the tabs
const GAP = 2; // between tabs
const ADD_GAP = 10; // between the bar and the "+" button
const EXTRA = 0.4; // the selected tab is this much wider, so "Transactions" fits its pill
const TIMING = { duration: 280, easing: Easing.out(Easing.cubic) };

// Width of tab `i` while the selection is at `active` (fractional mid-switch). Each tab's
// weight is 1 plus its share of EXTRA, so the total stays the same and the tabs trade width
// smoothly. `inner` is the width left for the tabs once padding and gaps are taken out.
function tabWidth(i: number, active: number, inner: number, n: number): number {
  'worklet';
  const weight = 1 + EXTRA * Math.max(0, 1 - Math.abs(active - i));
  return (inner * weight) / (n + EXTRA);
}

function innerWidth(wrap: number, add: number, n: number): number {
  'worklet';
  const bar = wrap - add * (BAR_HEIGHT + ADD_GAP);
  return bar - 2 * PAD - GAP * (n - 1);
}

// A floating capsule: inset from the sides, above the home indicator, translucent. One pill
// slides to the selected tab, the tabs trade width as it moves, and icons and labels
// cross-fade. On Transactions a round "+" slides in to the right (add transaction).
// Built on Reanimated (runs on the UI thread); LayoutAnimation is avoided on purpose.
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const solid = useReduceTransparency();
  const router = useRouter();
  const routes = state.routes.filter((r) => ITEMS[r.name]);
  const n = routes.length;
  const current = routes.findIndex((r) => r.key === state.routes[state.index].key);
  const showAdd = state.routes[state.index].name === 'transactions';

  const [measured, setMeasured] = useState(false);
  const wrap = useSharedValue(0);
  const active = useSharedValue(current);
  const add = useSharedValue(showAdd ? 1 : 0);

  useEffect(() => {
    active.value = motionReduced() ? current : withTiming(current, TIMING);
  }, [current, active]);
  useEffect(() => {
    add.value = motionReduced() ? (showAdd ? 1 : 0) : withTiming(showAdd ? 1 : 0, TIMING);
  }, [showAdd, add]);

  const onLayout = (e: LayoutChangeEvent) => {
    wrap.value = e.nativeEvent.layout.width;
    setMeasured(true);
  };

  // The pill: left edge and width follow the selection, blending between neighbours mid-switch.
  const pillStyle = useAnimatedStyle(() => {
    const inner = innerWidth(wrap.value, add.value, n);
    const k = Math.min(Math.max(Math.floor(active.value), 0), n - 1);
    const frac = Math.min(Math.max(active.value - k, 0), 1);
    let left = PAD;
    for (let j = 0; j < k; j++) left += tabWidth(j, active.value, inner, n) + GAP;
    const wk = tabWidth(k, active.value, inner, n);
    const wNext = k + 1 < n ? tabWidth(k + 1, active.value, inner, n) : wk;
    return { left: left + frac * (wk + GAP), width: wk + frac * (wNext - wk) };
  });

  const addStyle = useAnimatedStyle(() => ({
    width: add.value * BAR_HEIGHT,
    marginLeft: add.value * ADD_GAP,
    opacity: add.value,
    transform: [{ scale: 0.6 + 0.4 * add.value }],
  }));

  return (
    <View
      pointerEvents="box-none" onLayout={onLayout}
      style={[styles.wrap, { bottom: Math.max(insets.bottom, 10) }]}
    >
      <View style={styles.bar}>
        {solid ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: C.card }]} />
        ) : (
          <BlurView intensity={70} tint="systemChromeMaterial" style={StyleSheet.absoluteFill} />
        )}
        {measured ? (
          <>
            <Animated.View style={[styles.pill, pillStyle]} pointerEvents="none" />
            <View style={styles.items}>
              {routes.map((route, i) => (
                <Tab
                  key={route.key} index={i} n={n} active={active} wrap={wrap} add={add}
                  item={ITEMS[route.name]} focused={i === current}
                  onPress={() => {
                    if (i !== current) navigateToTab(route.key);
                  }}
                />
              ))}
            </View>
          </>
        ) : null}
      </View>
      <Animated.View style={[styles.addSlot, addStyle]} pointerEvents={showAdd ? 'auto' : 'none'}>
        <Pressable
          onPress={() => router.push('/sms')} style={styles.add} disabled={!showAdd}
          accessibilityRole="button" accessibilityLabel="Add transaction"
          accessibilityElementsHidden={!showAdd} importantForAccessibility={showAdd ? 'auto' : 'no-hide-descendants'}
        >
          <Ionicons name="add" size={32} color={C.btnText as string} />
        </Pressable>
      </Animated.View>
    </View>
  );
}

// One tab. Its width follows the selection; the outline icon and muted label fade out as the
// filled icon and blue label fade in.
function Tab(
  { index, n, active, wrap, add, item, focused, onPress }: {
    index: number; n: number; active: SharedValue<number>; wrap: SharedValue<number>;
    add: SharedValue<number>; item: { label: string; icon: IconName; iconOff: IconName };
    focused: boolean; onPress: () => void;
  },
) {
  const widthStyle = useAnimatedStyle(() => ({
    width: tabWidth(index, active.value, innerWidth(wrap.value, add.value, n), n),
  }));
  const onStyle = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - Math.abs(active.value - index)),
  }));
  const offStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.abs(active.value - index)),
  }));
  const content = (icon: IconName, color: string) => (
    <>
      <Ionicons name={icon} size={22} color={color} />
      <Text
        style={[styles.label, { color }]} numberOfLines={1}
        adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}
      >
        {item.label}
      </Text>
    </>
  );
  return (
    <Animated.View style={widthStyle}>
      <Pressable
        onPress={onPress} style={styles.item}
        accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={item.label}
      >
        <Animated.View style={[styles.layer, offStyle]}>{content(item.iconOff, C.muted as string)}</Animated.View>
        <Animated.View style={[styles.layer, onStyle]}>{content(item.icon, C.link as string)}</Animated.View>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center',
  },
  bar: {
    flex: 1, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  pill: {
    position: 'absolute', top: PAD, bottom: PAD, borderRadius: (BAR_HEIGHT - 2 * PAD) / 2,
    backgroundColor: C.accentBg,
  },
  items: { flex: 1, flexDirection: 'row', alignItems: 'stretch', padding: PAD, gap: GAP },
  item: { flex: 1 },
  layer: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', gap: 2,
    paddingHorizontal: 8,
  },
  label: { fontSize: 10, fontWeight: '600' },
  addSlot: { height: BAR_HEIGHT, overflow: 'visible' },
  add: {
    width: BAR_HEIGHT, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: C.btn,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
  },
});
