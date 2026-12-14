import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, PanResponder, Pressable, StyleSheet, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { inr } from '../format';
import { C, Text } from '../theme';
import { motionReduced } from '../ui';
import { LogoMark } from './LogoMark';

// Drops in from the top when a background sync (app opened, back in the foreground, or the
// 30-second poll) brings in new transactions: the logo's bars grow in, then it says how many
// and what they add up to. Tap to open Transactions, swipe up to dismiss, or it leaves by
// itself after a few seconds. A second find while it is showing adds to the counts.

export interface NewTxns {
  added: number;
  debits: number;
  credits: number;
  debitTotal: number;
  creditTotal: number;
}

const SHOW_MS = 4500;
const LOGO = 36;
const HIDDEN_Y = -140;

export function NewTxnsBanner({ found, onHidden }: { found: NewTxns | null; onHidden: () => void }) {
  const insets = useSafeAreaInsets();
  const y = useRef(new Animated.Value(HIDDEN_Y)).current;
  const bars = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [shown, setShown] = useState<NewTxns | null>(null);

  const hide = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    Animated.timing(y, {
      toValue: HIDDEN_Y, duration: 220, easing: Easing.in(Easing.cubic), useNativeDriver: true,
    }).start(({ finished }) => {
      if (!finished) return;
      setShown(null);
      onHidden();
    });
  };

  useEffect(() => {
    if (!found) return;
    const first = shown === null;
    setShown(found);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(hide, SHOW_MS);
    if (!first) return; // already on screen: just update the text and restart the timer
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    if (motionReduced()) {
      y.setValue(0);
      bars.forEach((b) => b.setValue(1));
      return;
    }
    bars.forEach((b) => b.setValue(0));
    Animated.parallel([
      Animated.spring(y, { toValue: 0, speed: 14, bounciness: 8, useNativeDriver: true }),
      Animated.stagger(110, bars.map((b) => Animated.spring(b, {
        toValue: 1, speed: 18, bounciness: 14, useNativeDriver: true,
      }))),
    ]).start();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [found]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  // Swipe up to dismiss; a small drag springs back.
  const pan = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 6,
    onPanResponderMove: (_, g) => y.setValue(Math.min(0, g.dy)),
    onPanResponderRelease: (_, g) => {
      if (g.dy < -30 || g.vy < -0.5) hide();
      else Animated.spring(y, { toValue: 0, useNativeDriver: true }).start();
    },
  })).current;

  if (!shown) return null;

  const title = `${shown.added} new transaction${shown.added === 1 ? '' : 's'}`;
  const parts = [
    shown.debits > 0 ? `${inr(shown.debitTotal)} spent` : null,
    shown.credits > 0 ? `${inr(shown.creditTotal)} received` : null,
  ].filter(Boolean);

  return (
    <Animated.View
      {...pan.panHandlers}
      style={[styles.wrap, { top: insets.top + 6, transform: [{ translateY: y }] }]}
    >
      <Pressable
        onPress={() => {
          hide();
          router.navigate('/transactions');
        }}
        style={styles.card}
        accessibilityRole="button"
        accessibilityLiveRegion="polite"
        accessibilityLabel={`${title}. ${parts.join(', ')}. Opens Transactions.`}
      >
        <LogoMark size={LOGO} bars={bars} />
        <View style={styles.texts}>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          {parts.length > 0 ? <Text style={styles.sub} numberOfLines={1}>{parts.join(' · ')}</Text> : null}
        </View>
        <Text style={styles.view}>View</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 12, right: 12, zIndex: 50 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 20,
    backgroundColor: C.card,
    shadowColor: '#000', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 },
    elevation: 8,
  },
  texts: { flex: 1 },
  title: { fontSize: 15, fontWeight: '700' },
  sub: { fontSize: 13, color: C.muted, marginTop: 2 },
  view: { fontSize: 15, fontWeight: '600', color: C.link },
});
