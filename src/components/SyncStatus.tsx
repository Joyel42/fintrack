import { useEffect, useRef, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, Easing, PanResponder, Pressable, StyleSheet, View,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { agoText, inr } from '../format';
import type { RefreshResult } from '../sync';
import { C, Text } from '../theme';
import { RADIUS, SPACE, useReduceTransparency } from '../ui';

export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduce).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

// "✓ Inbox synced 2 min ago · last new 3 min ago ↻". It updates on its own; tapping it checks
// the inbox again.
export function SyncLine(
  { lastSynced, lastNew, checking, onPress }: {
    lastSynced: number | null; lastNew: number | null; checking: boolean; onPress: () => void;
  },
) {
  const reduceMotion = useReduceMotion();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);
  const text = checking
    ? 'Checking inbox…'
    : lastSynced === null ? 'Not synced yet' : `Inbox synced ${agoText(lastSynced, Math.max(now, lastSynced))}${
      lastNew === null ? '' : ` · last new ${agoText(lastNew, Math.max(now, lastNew))}`}`;
  return (
    <Pressable
      onPress={onPress} disabled={checking} style={styles.line}
      accessibilityRole="button" accessibilityLabel={`${text}. Check inbox now`}
    >
      {checking ? (
        reduceMotion
          ? <Ionicons name="sync" size={16} color={C.muted as string} />
          : <ActivityIndicator size="small" color={C.muted as string} />
      ) : lastSynced !== null ? (
        <Ionicons name="checkmark" size={16} color={C.green as string} />
      ) : null}
      <Text style={styles.lineText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{text}</Text>
      {!checking ? <Ionicons name="refresh" size={16} color={C.link as string} /> : null}
    </Pressable>
  );
}

export interface ToastData {
  id: number;
  title: string;
  subtitle: string;
  canView: boolean;
  error?: boolean;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

export function toastFor(r: RefreshResult): ToastData {
  const id = Date.now();
  if (!r.ok) return { id, title: "Couldn't check the inbox", subtitle: r.message, canView: false, error: true };
  if (r.skipped === 'notConfigured') {
    return { id, title: 'Inbox not set up', subtitle: 'Set it up in Settings to sync bank messages', canView: false };
  }
  if (r.skipped === 'busy') {
    return { id, title: 'Already checking', subtitle: 'Hang on, the inbox is being checked', canView: false };
  }
  if (r.added === 0) {
    return { id, title: "You're up to date", subtitle: 'No new bank messages', canView: false };
  }
  const parts: string[] = [];
  if (r.debits > 0) parts.push(`${plural(r.debits, 'debit')} −${inr(r.debitTotal)}`);
  if (r.credits > 0) parts.push(`${plural(r.credits, 'credit')} +${inr(r.creditTotal)}`);
  return { id, title: `${plural(r.added, 'new transaction')}`, subtitle: parts.join(' · '), canView: true };
}

const SLIDE = 120;

// Slides down from the top (fades with Reduce Motion), blurred unless Reduce Transparency is on.
export function SyncToast(
  { toast, onView, onDismiss }: { toast: ToastData | null; onView: () => void; onDismiss: () => void },
) {
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const solid = useReduceTransparency();
  const v = useRef(new Animated.Value(0)).current;
  const [shown, setShown] = useState<ToastData | null>(null);
  // Swipe up to dismiss: the toast follows the finger upward (resists going down) and closes
  // past 24 pt or on a quick flick; otherwise it springs back. Taps still reach the Pressable.
  const drag = useRef(new Animated.Value(0)).current;
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
    onPanResponderMove: (_, g) => drag.setValue(g.dy < 0 ? g.dy : g.dy / 4),
    onPanResponderRelease: (_, g) => {
      if (g.dy < -24 || g.vy < -0.5) {
        Animated.timing(drag, {
          toValue: -SLIDE * 2, duration: 160, easing: Easing.in(Easing.cubic), useNativeDriver: true,
        }).start(() => dismissRef.current());
      } else {
        Animated.spring(drag, { toValue: 0, speed: 20, bounciness: 6, useNativeDriver: true }).start();
      }
    },
    onPanResponderTerminate: () => {
      Animated.spring(drag, { toValue: 0, useNativeDriver: true }).start();
    },
  })).current;

  useEffect(() => {
    if (toast) {
      setShown(toast);
      drag.setValue(0);
    }
    Animated.timing(v, {
      toValue: toast ? 1 : 0, duration: reduceMotion ? 150 : 280,
      easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished && !toast) setShown(null);
    });
  }, [toast, v, reduceMotion]);

  if (!shown) return null;
  const translateY = reduceMotion ? 0 : v.interpolate({ inputRange: [0, 1], outputRange: [-SLIDE, 0] });
  const body = (
    <View style={styles.toastRow}>
      <View style={[styles.badge, { backgroundColor: shown.error ? C.red : C.green }]}>
        <Ionicons name={shown.error ? 'alert' : 'checkmark'} size={20} color={C.onStatus as string} />
      </View>
      <View style={styles.toastText}>
        <Text style={styles.toastTitle} numberOfLines={1}>{shown.title}</Text>
        <Text style={styles.toastSub} numberOfLines={2}>{shown.subtitle}</Text>
      </View>
      {shown.canView ? (
        <Pressable onPress={onView} style={styles.view} accessibilityRole="button" accessibilityLabel="View transactions">
          <Text style={styles.viewText}>View</Text>
        </Pressable>
      ) : null}
    </View>
  );
  return (
    <Animated.View
      pointerEvents="box-none" accessibilityLiveRegion="polite"
      {...pan.panHandlers}
      style={[styles.toastWrap, { top: insets.top + 6, opacity: v, transform: [{ translateY }, { translateY: drag }] }]}
    >
      {/* Tap anywhere on the toast to close it; "View" still opens Transactions. */}
      <Pressable
        onPress={onDismiss} accessibilityRole="button"
        accessibilityLabel={`${shown.title}. ${shown.subtitle}`} accessibilityHint="Tap or swipe up to close"
      >
        {solid ? (
          <View style={[styles.toast, { backgroundColor: C.card, borderColor: C.border }]}>{body}</View>
        ) : (
          <BlurView intensity={70} tint="systemMaterial" style={[styles.toast, { borderColor: C.border }]}>
            {body}
          </BlurView>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, alignSelf: 'stretch' },
  lineText: { fontSize: 14, color: C.muted },
  toastWrap: { position: 'absolute', left: SPACE.lg, right: SPACE.lg, zIndex: 10 },
  toast: {
    borderRadius: RADIUS.lg + 8, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth,
    padding: SPACE.md,
  },
  toastRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  toastText: { flex: 1 },
  toastTitle: { fontSize: 16, fontWeight: '600', color: C.text },
  toastSub: { fontSize: 13, color: C.muted, marginTop: 1 },
  view: {
    minHeight: 44, minWidth: 64, borderRadius: 22, paddingHorizontal: SPACE.lg,
    backgroundColor: C.accentBg, alignItems: 'center', justifyContent: 'center',
  },
  viewText: { fontSize: 16, fontWeight: '600', color: C.link },
});
