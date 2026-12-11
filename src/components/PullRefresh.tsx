import { ReactElement, useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, NativeScrollEvent, NativeSyntheticEvent, Platform, RefreshControl, StyleSheet, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, Text } from '../theme';
import { motionReduced, useReduceTransparency } from '../ui';

const THRESHOLD = 70; // pull this far (pt) and let go to refresh

// Pull-to-refresh for the tab screens. Their scroll views draw their own header under the
// status bar, so the system spinner would sit hidden behind it. On iOS this shows a small
// pill just below the status bar instead: it fades in as you pull, its arrow turns when
// letting go will refresh, and it spins with "Checking for new transactions…" while it
// works. Android can't pull past the top, so it keeps the system spinner.
//
// Spread `scrollProps` on the ScrollView / FlatList, pass `refreshControl`, and render
// `indicator` next to the list (inside a View that fills the screen).
export function usePullToRefresh(refreshing: boolean, onRefresh: () => void): {
  scrollProps: {
    onScroll?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
    onScrollEndDrag?: (e: NativeSyntheticEvent<NativeScrollEvent>) => void;
    scrollEventThrottle?: number;
  };
  refreshControl?: ReactElement<typeof RefreshControl>;
  indicator: ReactElement | null;
} {
  const pull = useRef(new Animated.Value(0)).current;
  const [armed, setArmed] = useState(false);
  const armedRef = useRef(false);

  if (Platform.OS !== 'ios') {
    return {
      scrollProps: {},
      refreshControl: (
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[C.link as string]} />
      ),
      indicator: null,
    };
  }

  const setArmedOnce = (value: boolean) => {
    if (armedRef.current === value) return;
    armedRef.current = value;
    setArmed(value);
    if (value) Haptics.selectionAsync().catch(() => {});
  };

  return {
    scrollProps: {
      scrollEventThrottle: 16,
      onScroll: (e) => {
        const distance = Math.max(0, -e.nativeEvent.contentOffset.y);
        pull.setValue(distance);
        setArmedOnce(distance >= THRESHOLD);
      },
      onScrollEndDrag: (e) => {
        if (-e.nativeEvent.contentOffset.y >= THRESHOLD && !refreshing) onRefresh();
        setArmedOnce(false);
      },
    },
    indicator: <PullIndicator pull={pull} armed={armed} refreshing={refreshing} />,
  };
}

type Phase = 'idle' | 'busy' | 'leaving';

function PullIndicator(
  { pull, armed, refreshing }: { pull: Animated.Value; armed: boolean; refreshing: boolean },
) {
  const insets = useSafeAreaInsets();
  const solid = useReduceTransparency();
  const busy = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const [phase, setPhase] = useState<Phase>('idle');

  // Busy: hold the pill and spin. Done: fade it out, then hand back to the pull.
  useEffect(() => {
    if (refreshing) {
      setPhase('busy');
      busy.setValue(1);
      spin.setValue(0);
      if (!motionReduced()) {
        Animated.loop(Animated.timing(spin, {
          toValue: 1, duration: 900, easing: Easing.linear, useNativeDriver: true,
        })).start();
      }
      return undefined;
    }
    if (phase !== 'busy') return undefined;
    setPhase('leaving');
    Animated.timing(busy, {
      toValue: 0, duration: 250, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start(() => {
      spin.stopAnimation();
      setPhase('idle');
    });
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshing]);

  const pulling = phase === 'idle';
  const opacity = pulling
    ? pull.interpolate({ inputRange: [8, 40], outputRange: [0, 1], extrapolate: 'clamp' })
    : busy;
  const translateY = pulling
    ? pull.interpolate({ inputRange: [0, THRESHOLD], outputRange: [-16, 0], extrapolate: 'clamp' })
    : busy.interpolate({ inputRange: [0, 1], outputRange: [-16, 0] });
  const scale = pulling
    ? pull.interpolate({ inputRange: [0, THRESHOLD], outputRange: [0.85, 1], extrapolate: 'clamp' })
    : 1;
  // The arrow turns from down to up as the pull reaches the point where letting go refreshes.
  const arrowTurn = pull.interpolate({
    inputRange: [THRESHOLD * 0.6, THRESHOLD], outputRange: ['0deg', '180deg'], extrapolate: 'clamp',
  });
  const spinTurn = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  const working = phase !== 'idle';
  const text = working ? 'Checking for new transactions…' : armed ? 'Release to refresh' : 'Pull to refresh';
  const body = (
    <View style={styles.row}>
      <Animated.View style={{ transform: [{ rotate: working ? spinTurn : arrowTurn }] }}>
        <Ionicons
          name={working ? 'sync' : 'arrow-down'} size={16}
          color={(armed || working ? C.link : C.muted) as string}
        />
      </Animated.View>
      <Text style={[styles.text, (armed || working) && { color: C.link }]}>{text}</Text>
    </View>
  );

  return (
    <Animated.View
      pointerEvents="none" accessibilityLiveRegion="polite"
      accessibilityLabel={working ? 'Checking for new transactions' : undefined}
      style={[styles.wrap, { top: insets.top + 6, opacity, transform: [{ translateY }, { scale }] }]}
    >
      {solid ? (
        <View style={[styles.pill, { backgroundColor: C.card }]}>{body}</View>
      ) : (
        <BlurView intensity={70} tint="systemChromeMaterial" style={styles.pill}>{body}</BlurView>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 20 },
  pill: {
    borderRadius: 20, overflow: 'hidden', paddingHorizontal: 14, paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  text: { fontSize: 13, fontWeight: '600', color: C.muted },
});
