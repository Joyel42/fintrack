import { Pressable, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { C, Text } from '../theme';
import { useReduceTransparency } from '../ui';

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

// A floating capsule: inset from the sides, above the home indicator, translucent, with the
// active tab on a tinted pill. On Transactions a round "+" sits to its right (add transaction).
export function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const solid = useReduceTransparency();
  const router = useRouter();
  const showAdd = state.routes[state.index].name === 'transactions';

  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom: Math.max(insets.bottom, 10) }]}>
      <View style={styles.bar}>
        {solid ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: C.card }]} />
        ) : (
          <BlurView intensity={70} tint="systemChromeMaterial" style={StyleSheet.absoluteFill} />
        )}
        <View style={styles.items}>
          {state.routes.map((route, index) => {
            const item = ITEMS[route.name];
            if (!item) return null;
            const focused = state.index === index;
            const press = () => {
              if (!focused) navigateToTab(route.key);
            };
            return (
              <Pressable
                key={route.key} onPress={press}
                // The selected tab gets a little more room so a long label ("Transactions")
                // stays inside its pill, even when the "+" button narrows the bar.
                style={[styles.item, focused && styles.itemFocused]}
                accessibilityRole="tab" accessibilityState={{ selected: focused }}
                accessibilityLabel={item.label}
              >
                <View style={[styles.pill, focused && { backgroundColor: C.accentBg }]}>
                  <Ionicons
                    name={focused ? item.icon : item.iconOff} size={22}
                    color={(focused ? C.link : C.muted) as string}
                  />
                  <Text style={[styles.label, { color: focused ? C.link : C.muted }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2}>
                    {item.label}
                  </Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      </View>
      {showAdd ? (
        <Pressable
          onPress={() => router.push('/sms')} style={styles.add}
          accessibilityRole="button" accessibilityLabel="Add transaction"
        >
          <Ionicons name="add" size={32} color={C.btnText as string} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  bar: {
    flex: 1, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  items: { flex: 1, flexDirection: 'row', alignItems: 'stretch', padding: 6, gap: 2 },
  item: { flex: 1 },
  itemFocused: { flex: 1.4 },
  pill: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: (BAR_HEIGHT - 12) / 2, gap: 2, paddingHorizontal: 8 },
  label: { fontSize: 10, fontWeight: '600' },
  add: {
    width: BAR_HEIGHT, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: C.btn,
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 },
  },
});
