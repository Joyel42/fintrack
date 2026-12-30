import { ReactNode, useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, Animated, ColorValue, Easing, LayoutAnimation, LayoutChangeEvent, Pressable,
  StyleProp, StyleSheet, View, ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colorForIcon, DEFAULT_ICON_BY_NAME, PALETTE, storedColorFor, storedIconFor } from './categoryIcons';
import { C, Text } from './theme';

// Shared building blocks for the iOS-style look: grouped cards, list rows, a sliding
// segmented control, buttons, category icons, and small animations (all built on
// React Native's own Animated, no extra libraries). Animations are skipped when
// "Reduce Motion" is on.

export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24 } as const;
export const RADIUS = { sm: 8, md: 12, lg: 16 } as const;

// ───────── motion ─────────

let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => { reduceMotion = v; }).catch(() => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => { reduceMotion = v; });

// Animate the next layout change (list items appearing, a card expanding...).
export const motionReduced = (): boolean => reduceMotion;

export function animateLayout(): void {
  if (!reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
}

// Fades and slides its content up on first show. `index` staggers a list.
export function FadeIn(
  { children, index = 0, style, quick = false }: {
    children: ReactNode; index?: number; style?: StyleProp<ViewStyle>;
    // For content swapped by a switch: a short fade from half opacity, so it never goes blank.
    quick?: boolean;
  },
) {
  const v = useRef(new Animated.Value(reduceMotion ? 1 : quick ? 0.4 : 0)).current;
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(v, {
      toValue: 1, duration: quick ? 170 : 320, delay: quick ? 0 : Math.min(index, 8) * 45,
      easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  }, [v, index, quick]);
  return (
    <Animated.View
      style={[style, {
        opacity: v,
        transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [quick ? 6 : 14, 0] }) }],
      }]}
    >
      {children}
    </Animated.View>
  );
}

// A pressable that shrinks slightly while pressed.
const LAYOUT_KEYS = new Set([
  'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'alignSelf', 'width', 'height', 'minWidth',
  'maxWidth', 'minHeight', 'maxHeight', 'margin', 'marginTop', 'marginBottom', 'marginLeft',
  'marginRight', 'marginHorizontal', 'marginVertical', 'marginStart', 'marginEnd', 'position',
  'top', 'bottom', 'left', 'right', 'zIndex',
]);

function splitLayoutStyle(style: StyleProp<ViewStyle>): [ViewStyle, ViewStyle] {
  const flat = (StyleSheet.flatten(style) ?? {}) as Record<string, unknown>;
  const outer: Record<string, unknown> = {};
  const inner: Record<string, unknown> = {};
  for (const key of Object.keys(flat)) (LAYOUT_KEYS.has(key) ? outer : inner)[key] = flat[key];
  return [outer as ViewStyle, inner as ViewStyle];
}

export function PressableScale(
  { children, style, onPress, disabled, onLongPress, label, selected }: {
    children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void;
    onLongPress?: () => void; disabled?: boolean; label?: string; selected?: boolean;
  },
) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (value: number) => {
    if (reduceMotion) return;
    Animated.spring(scale, { toValue: value, speed: 40, bounciness: 0, useNativeDriver: true }).start();
  };
  // Layout (flex, size, margin, position) belongs to the outer Pressable, which is the thing
  // the parent lays out; look (padding, colour, radius) stays on the inner animated view.
  // Putting flex on the inner view inside an auto-sized Pressable made buttons collapse.
  const [outer, inner] = splitLayoutStyle(style);
  return (
    <Pressable
      style={outer}
      disabled={disabled} onPress={onPress} onLongPress={onLongPress}
      accessibilityRole="button" accessibilityLabel={label}
      accessibilityState={selected === undefined ? undefined : { selected }}
      onPressIn={() => to(0.97)} onPressOut={() => to(1)}
    >
      <Animated.View
        style={[inner, { flexGrow: 1, transform: [{ scale }], opacity: disabled ? 0.5 : 1 }]}
      >
        {children}
      </Animated.View>
    </Pressable>
  );
}

// Counts up to `value` (and between values when it changes).
export function AnimatedNumber(
  { value, format, style }: { value: number; format: (n: number) => string; style?: StyleProp<object> },
) {
  const anim = useRef(new Animated.Value(reduceMotion ? value : 0)).current;
  const [shown, setShown] = useState(reduceMotion ? value : 0);
  useEffect(() => {
    const id = anim.addListener(({ value: v }) => setShown(v));
    if (reduceMotion) anim.setValue(value);
    else {
      Animated.timing(anim, {
        toValue: value, duration: 700, easing: Easing.out(Easing.cubic), useNativeDriver: false,
      }).start();
    }
    return () => anim.removeListener(id);
  }, [value, anim]);
  return <Text style={style}>{format(shown)}</Text>;
}

// A horizontal bar whose fill animates to `pct` (0..1).
export function ProgressBar({ pct, color, height = 8 }: { pct: number; color: ColorValue; height?: number }) {
  const w = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const target = Math.max(0, Math.min(1, pct));
    if (reduceMotion) w.setValue(target);
    else {
      Animated.timing(w, {
        toValue: target, duration: 600, easing: Easing.out(Easing.cubic), useNativeDriver: false,
      }).start();
    }
  }, [pct, w]);
  return (
    <View style={{ height, borderRadius: height / 2, backgroundColor: C.fill, overflow: 'hidden' }}>
      <Animated.View
        style={{
          height, borderRadius: height / 2, backgroundColor: color,
          width: w.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
        }}
      />
    </View>
  );
}

// ───────── layout ─────────

// A rounded white (dark grey in dark mode) block that groups related content.
// iOS "Reduce Transparency" turns the frosted look into a plain solid card.
export function useReduceTransparency() {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceTransparencyEnabled?.().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceTransparencyChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

// A solid card with a hairline edge. Blur is kept for the tab bar, sheets and the sync toast.
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

// Small uppercase heading above a card, like iOS Settings.
export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

// One row inside a Card: optional icon, title, subtitle, right-hand content and a
// chevron when it is tappable. `children` go under the subtitle, in line with it.
// The chevron points down while `expanded` (rows that open in place). Rows are separated by a hairline unless `last`.
export function ListRow(
  { title, subtitle, right, icon, iconColor, onPress, last, danger, expanded, children }: {
    title: string; subtitle?: string; right?: ReactNode; icon?: keyof typeof Ionicons.glyphMap;
    iconColor?: string; onPress?: () => void; last?: boolean; danger?: boolean;
    expanded?: boolean; children?: ReactNode;
  },
) {
  const body = (
    <View style={[styles.row, !last && styles.rowLine]}>
      {icon ? <IconBubble name={icon} color={iconColor ?? PALETTE.blue} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, danger && { color: C.red }]}>{title}</Text>
        {subtitle ? <Text style={styles.rowSub}>{subtitle}</Text> : null}
        {children}
      </View>
      {right}
      {onPress ? (
        <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={18} color={C.faint as string} />
      ) : null}
    </View>
  );
  return onPress ? <PressableScale onPress={onPress}>{body}</PressableScale> : body;
}

// ───────── controls ─────────

// iOS-style segmented control with a sliding highlight.
export function Segmented<T extends string>(
  { options, value, onChange }: {
    options: ReadonlyArray<readonly [T, string]>; value: T; onChange: (v: T) => void;
  },
) {
  const [width, setWidth] = useState(0);
  const x = useRef(new Animated.Value(0)).current;
  const index = Math.max(0, options.findIndex(([k]) => k === value));
  const seg = width > 0 ? (width - 4) / options.length : 0;
  useEffect(() => {
    if (reduceMotion) x.setValue(index * seg);
    else Animated.spring(x, { toValue: index * seg, speed: 22, bounciness: 4, useNativeDriver: true }).start();
  }, [index, seg, x]);
  return (
    <View style={styles.segments} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
      {seg > 0 ? (
        <Animated.View style={[styles.thumb, { width: seg, transform: [{ translateX: x }] }]} />
      ) : null}
      {options.map(([k, label]) => (
        <Pressable
          key={k}
          style={styles.seg}
          onPress={() => onChange(k)}
          accessibilityRole="tab"
          accessibilityLabel={label}
          accessibilityState={{ selected: value === k }}
        >
          <Text
            style={[styles.segText, value === k && { color: C.text }]}
            numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}
          >
            {label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export function Button(
  { title, onPress, variant = 'primary', disabled, style }: {
    title: string; onPress: () => void; variant?: 'primary' | 'secondary' | 'danger';
    disabled?: boolean; style?: StyleProp<ViewStyle>;
  },
) {
  // Secondary is the tinted pill (light-blue fill, blue text); primary is solid blue.
  const bg = variant === 'primary' ? C.btn : variant === 'danger' ? C.red : C.accentBg;
  const fg = variant === 'primary' ? C.btnText : variant === 'danger' ? C.onStatus : C.link;
  return (
    <PressableScale onPress={onPress} disabled={disabled} style={[styles.button, { backgroundColor: bg }, style]}>
      <Text style={[styles.buttonText, { color: fg }]}>{title}</Text>
    </PressableScale>
  );
}

export function Chip(
  { label, selected, onPress }: { label: string; selected?: boolean; onPress?: () => void },
) {
  return (
    <PressableScale
      onPress={onPress}
      selected={!!selected}
      style={[styles.chip, selected && { backgroundColor: C.accentBg, borderColor: C.link }]}
    >
      <Text style={[styles.chipText, selected && { color: C.link, fontWeight: '600' }]}>{label}</Text>
    </PressableScale>
  );
}

// ───────── category icons ─────────

type IconName = keyof typeof Ionicons.glyphMap;

// Icon and colour for a category name ("Parent › Sub" uses the parent). The icon is the one
// stored on the category (every top-level category has its own, see categoryIcons.ts); a
// name that is not stored yet falls back to the built-in default, then to a tag. With no
// category at all it is an arrow for money in / out.
export function categoryIcon(name: string | null | undefined, type?: 'debit' | 'credit'): [IconName, string] {
  const top = (name ?? '').split('›')[0].trim().toLowerCase();
  const icon = storedIconFor(top) ?? DEFAULT_ICON_BY_NAME[top];
  if (icon) return [icon as IconName, storedColorFor(top) ?? colorForIcon(icon)];
  if (name) return ['pricetag', PALETTE.grey];
  return type === 'credit' ? ['arrow-down', PALETTE.green] : ['arrow-up', PALETTE.grey];
}

export function IconBubble({ name, color, size = 36 }: { name: IconName; color: string; size?: number }) {
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2, alignItems: 'center',
      justifyContent: 'center', backgroundColor: `${color}22`, marginRight: SPACE.md,
    }}
    >
      <Ionicons name={name} size={size * 0.52} color={color} />
    </View>
  );
}

export function CategoryBubble(
  { name, type, size }: { name: string | null | undefined; type?: 'debit' | 'credit'; size?: number },
) {
  const [icon, color] = categoryIcon(name, type);
  return <IconBubble name={icon} color={color} size={size} />;
}

const styles = StyleSheet.create({
  card: {
    borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: C.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  sectionTitle: {
    fontSize: 13, fontWeight: '600', color: C.muted, textTransform: 'uppercase',
    letterSpacing: 0.4, marginTop: SPACE.xl, marginBottom: SPACE.sm, marginLeft: SPACE.lg,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: SPACE.lg,
    backgroundColor: C.card,
  },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  rowTitle: { fontSize: 17, color: C.text },
  rowSub: { fontSize: 13, color: C.muted, marginTop: 2 },
  segments: { flexDirection: 'row', backgroundColor: C.fill, borderRadius: 10, padding: 2 },
  thumb: {
    position: 'absolute', top: 2, bottom: 2, left: 2, borderRadius: 8, backgroundColor: C.segActive,
    shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 3, shadowOffset: { width: 0, height: 1 },
  },
  seg: { flex: 1, minHeight: 44, paddingVertical: 7, alignItems: 'center', justifyContent: 'center' },
  segText: { fontSize: 14, fontWeight: '600', color: C.muted },
  button: { borderRadius: RADIUS.md, paddingVertical: 14, paddingHorizontal: SPACE.lg, alignItems: 'center' },
  buttonText: { fontSize: 16, fontWeight: '600' },
  chip: {
    borderWidth: 1, borderColor: C.border, borderRadius: 18, paddingHorizontal: 14,
    paddingVertical: 7, backgroundColor: C.card,
  },
  chipText: { fontSize: 15, color: C.text },
});
