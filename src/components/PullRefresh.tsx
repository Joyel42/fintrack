import { ReactElement, useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, NativeScrollEvent, NativeSyntheticEvent, Platform, RefreshControl, StyleSheet, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { C, Text, useChartColors } from '../theme';
import { motionReduced, useReduceTransparency } from '../ui';

const THRESHOLD = 70; // pull this far (pt) and let go to refresh

// Pull-to-refresh for the tab screens. Their scroll views draw their own header under the
// status bar, so the system spinner would sit hidden behind it. On iOS this shows a small
// round badge just below the status bar instead, icons only: a ring fills around a down
// arrow as you pull, turns blue with the arrow flipped up once letting go will refresh,
// spins while it works, then closes into a full ring: with "+N" inside when new transactions
// came in, or expanding away empty when there was nothing new. Android can't pull past the
// top, so it keeps the system spinner.
//
// Spread `scrollProps` on the ScrollView / FlatList, pass `refreshControl`, and render
// `indicator` next to the list (inside a View that fills the screen).
export function usePullToRefresh(refreshing: boolean, onRefresh: () => void, added = 0): {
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
    indicator: <PullIndicator pull={pull} armed={armed} refreshing={refreshing} added={added} />,
  };
}

type Phase = 'idle' | 'busy' | 'done';

const SIZE = 40;
const R = 15;
const STROKE = 3;
const CIRC = 2 * Math.PI * R;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);

function PullIndicator(
  { pull, armed, refreshing, added }: {
    pull: Animated.Value; armed: boolean; refreshing: boolean; added: number;
  },
) {
  const insets = useSafeAreaInsets();
  const solid = useReduceTransparency();
  const chart = useChartColors();
  const busy = useRef(new Animated.Value(0)).current;
  const spin = useRef(new Animated.Value(0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const [phase, setPhase] = useState<Phase>('idle');

  // Busy: hold the badge and spin the arc. Done: the ring closes; "+N" pops in and holds a
  // moment when something new arrived, otherwise the empty ring expands as it fades.
  useEffect(() => {
    if (refreshing) {
      setPhase('busy');
      busy.setValue(1);
      spin.setValue(0);
      if (!motionReduced()) {
        Animated.loop(Animated.timing(spin, {
          toValue: 1, duration: 800, easing: Easing.linear, useNativeDriver: true,
        })).start();
      }
      return undefined;
    }
    if (phase !== 'busy') return undefined;
    spin.stopAnimation();
    setPhase('done');
    const fade = Animated.timing(busy, {
      toValue: 0, duration: 240, easing: Easing.in(Easing.cubic), useNativeDriver: true,
    });
    if (added > 0) {
      pop.setValue(0.7);
      Animated.sequence([
        Animated.spring(pop, { toValue: 1, speed: 18, bounciness: 14, useNativeDriver: true }),
        Animated.delay(700),
        fade,
      ]).start(() => setPhase('idle'));
    } else {
      pop.setValue(1);
      Animated.sequence([
        Animated.delay(120),
        Animated.parallel([
          Animated.timing(pop, { toValue: 1.35, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          fade,
        ]),
      ]).start(() => setPhase('idle'));
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshing]);

  const pulling = phase === 'idle';
  const opacity = pulling
    ? pull.interpolate({ inputRange: [6, 30], outputRange: [0, 1], extrapolate: 'clamp' })
    : busy;
  const translateY = pulling
    ? pull.interpolate({ inputRange: [0, THRESHOLD], outputRange: [-14, 0], extrapolate: 'clamp' })
    : 0;
  const scale = pulling
    ? pull.interpolate({ inputRange: [0, THRESHOLD, THRESHOLD + 30], outputRange: [0.7, 1, 1.08], extrapolate: 'clamp' })
    : pop;
  // Ring fills with the pull; while busy it is a short arc that spins.
  const dashOffset = pulling
    ? pull.interpolate({ inputRange: [0, THRESHOLD], outputRange: [CIRC, 0], extrapolate: 'clamp' })
    : phase === 'busy' ? CIRC * 0.72 : 0;
  const arrowTurn = pull.interpolate({
    inputRange: [THRESHOLD * 0.7, THRESHOLD], outputRange: ['0deg', '180deg'], extrapolate: 'clamp',
  });
  const spinTurn = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });

  const ringColor = armed || phase !== 'idle' ? chart.spend : chart.label;
  const label = phase === 'busy' ? 'Checking for new transactions'
    : phase === 'done' ? (added > 0 ? `${added} new` : 'Nothing new')
      : armed ? 'Release to refresh' : 'Pull to refresh';

  const badge = (
    <View style={styles.badgeInner}>
      <Animated.View
          style={[StyleSheet.absoluteFill, phase === 'busy' && { transform: [{ rotate: spinTurn }] }]}
        >
          <Svg width={SIZE} height={SIZE} style={{ transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={chart.grid} strokeWidth={STROKE} fill="none" />
            <AnimatedCircle
              cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={ringColor} strokeWidth={STROKE} fill="none"
              strokeLinecap="round" strokeDasharray={`${CIRC} ${CIRC}`} strokeDashoffset={dashOffset}
            />
          </Svg>
        </Animated.View>
      {phase === 'idle' ? (
        <Animated.View style={{ transform: [{ rotate: arrowTurn }] }}>
          <Ionicons name="arrow-down" size={16} color={(armed ? chart.spend : chart.label)} />
        </Animated.View>
      ) : null}
      {phase === 'done' && added > 0 ? (
        <Text style={[styles.count, { color: chart.spend }]} numberOfLines={1} adjustsFontSizeToFit>
          {`+${added > 99 ? '99' : added}`}
        </Text>
      ) : null}
    </View>
  );

  return (
    <Animated.View
      pointerEvents="none" accessible accessibilityLiveRegion="polite" accessibilityLabel={label}
      style={[styles.wrap, { top: insets.top + 6, opacity, transform: [{ translateY }, { scale }] }]}
    >
      {solid ? (
        <View style={[styles.badge, { backgroundColor: C.card }]}>{badge}</View>
      ) : (
        <BlurView intensity={70} tint="systemChromeMaterial" style={styles.badge}>{badge}</BlurView>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, alignItems: 'center', zIndex: 20 },
  badge: {
    width: SIZE + 8, height: SIZE + 8, borderRadius: (SIZE + 8) / 2, overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  badgeInner: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  count: { fontSize: 13, fontWeight: '800', maxWidth: SIZE - 10, textAlign: 'center' },
});
