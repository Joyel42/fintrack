import { ReactElement, useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, NativeScrollEvent, NativeSyntheticEvent, Platform, RefreshControl, StyleSheet,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, Text, useChartColors } from '../theme';
import { motionReduced } from '../ui';
import { LogoMark } from './LogoMark';

const THRESHOLD = 70; // pull this far (pt) and let go to refresh
const BARS_DONE = THRESHOLD * 0.75; // the three bars fill over this much pull, then the arrow draws
const BAR_STEP = BARS_DONE / 3;

// Pull-to-refresh for the tab screens. Their scroll views draw their own header under the
// status bar, so the system spinner would sit hidden behind it. On iOS the app logo shows
// just below the status bar instead and builds itself under your finger: each bar grows in
// turn with a haptic tick, then the trend arrow draws in once letting go will refresh. While
// it works the bars bounce like an equalizer over a pulsing glow, then it either bursts
// into sparks with "+N" (the glow fading out) when new transactions came in, or pops into
// a "Nothing new" pill with no glow
// when there was nothing new. Android can't pull past the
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
  const barsRef = useRef(0); // bars filled so far in this pull, for the haptic ticks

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
    if (value) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
  };

  const tickBars = (distance: number) => {
    const filled = Math.min(3, Math.floor(distance / BAR_STEP));
    if (filled > barsRef.current && !refreshing) Haptics.selectionAsync().catch(() => {});
    barsRef.current = filled;
  };

  return {
    scrollProps: {
      scrollEventThrottle: 16,
      onScroll: (e) => {
        const distance = Math.max(0, -e.nativeEvent.contentOffset.y);
        pull.setValue(distance);
        tickBars(distance);
        setArmedOnce(distance >= THRESHOLD);
      },
      onScrollEndDrag: (e) => {
        // Go by what the user saw (the arrow fully drawn), not only the offset at release.
        const ready = armedRef.current || -e.nativeEvent.contentOffset.y >= THRESHOLD;
        if (ready && !refreshing) onRefresh();
        setArmedOnce(false);
        barsRef.current = 0;
        // Shrink the logo away ourselves: the scroll view doesn't always report every frame
        // of its bounce back, which used to leave the logo stuck half-drawn on screen.
        Animated.timing(pull, {
          toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: false,
        }).start();
      },
    },
    indicator: <PullIndicator pull={pull} armed={armed} refreshing={refreshing} added={added} />,
  };
}

type Phase = 'idle' | 'busy' | 'done';

// How long the finishing animation runs after a refresh ends, so a screen can show its own
// message (Home's toast) once the logo has finished instead of on top of it.
export function pullFinishMs(added: number): number {
  return added > 0 ? 1800 : 1100;
}

const LOGO = 38;
const AREA = 76; // height of the indicator strip (room for the sparks)
const GLOW = 76;
const SPARKS = 8;

function loop(value: Animated.Value, duration: number, easing = Easing.linear): Animated.CompositeAnimation {
  value.setValue(0);
  return Animated.loop(Animated.timing(value, { toValue: 1, duration, easing, useNativeDriver: true }));
}

function PullIndicator(
  { pull, armed, refreshing, added }: {
    pull: Animated.Value; armed: boolean; refreshing: boolean; added: number;
  },
) {
  const insets = useSafeAreaInsets();
  const chart = useChartColors();
  const [phase, setPhase] = useState<Phase>('idle');
  const show = useRef(new Animated.Value(0)).current; // whole indicator, while busy / done
  const wave = useRef(new Animated.Value(0)).current; // bars bouncing while busy
  const glow = useRef(new Animated.Value(0)).current; // glow pulse while busy
  const burst = useRef(new Animated.Value(0)).current; // sparks flying out
  const count = useRef(new Animated.Value(0)).current; // "+N" popping in
  const logoOut = useRef(new Animated.Value(1)).current; // logo scale when done
  const loops = useRef<Animated.CompositeAnimation[]>([]);

  useEffect(() => {
    if (refreshing) {
      setPhase('busy');
      show.setValue(1);
      logoOut.setValue(1);
      burst.setValue(0);
      count.setValue(0);
      if (!motionReduced()) {
        loops.current = [loop(wave, 900), loop(glow, 1200, Easing.inOut(Easing.sin))];
        loops.current.forEach((a) => a.start());
      }
      return undefined;
    }
    if (phase !== 'busy') return undefined;
    loops.current.forEach((a) => a.stop());
    wave.setValue(0);
    setPhase('done');
    const fade = Animated.timing(show, {
      toValue: 0, duration: 260, easing: Easing.in(Easing.cubic), useNativeDriver: true,
    });
    if (added > 0) {
      Animated.sequence([
        Animated.parallel([
          Animated.timing(logoOut, { toValue: 0, duration: 180, easing: Easing.in(Easing.back(2)), useNativeDriver: true }),
          Animated.timing(burst, { toValue: 1, duration: 650, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
          Animated.sequence([
            Animated.delay(120),
            Animated.spring(count, { toValue: 1, speed: 16, bounciness: 16, useNativeDriver: true }),
          ]),
        ]),
        Animated.delay(650),
        fade,
      ]).start(() => setPhase('idle'));
    } else {
      // Nothing new: the logo shrinks away and the same pill as "+N" pops in, saying so.
      Animated.sequence([
        Animated.parallel([
          Animated.timing(logoOut, { toValue: 0, duration: 160, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
          Animated.sequence([
            Animated.delay(100),
            Animated.spring(count, { toValue: 1, speed: 18, bounciness: 12, useNativeDriver: true }),
          ]),
        ]),
        Animated.delay(450),
        fade,
      ]).start(() => setPhase('idle'));
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshing]);

  const label = phase === 'busy' ? 'Checking for new transactions'
    : phase === 'done' ? (added > 0 ? `${added} new` : 'Nothing new')
      : armed ? 'Release to refresh' : 'Pull to refresh';
  const top = insets.top + 4;

  // Pulling: everything follows the finger (JS-driven), so it has its own views.
  if (phase === 'idle') {
    const opacity = pull.interpolate({ inputRange: [6, 34], outputRange: [0, 1], extrapolate: 'clamp' });
    const scale = pull.interpolate({
      inputRange: [0, THRESHOLD, THRESHOLD + 40], outputRange: [0.6, 1, 1.12], extrapolate: 'clamp',
    });
    // Pulling past the threshold tips the tile up a little, as if the arrow were pulling it.
    const tilt = pull.interpolate({
      inputRange: [THRESHOLD, THRESHOLD + 40], outputRange: ['0deg', '-8deg'], extrapolate: 'clamp',
    });
    const bars = [0, 1, 2].map((k) => pull.interpolate({
      inputRange: [k * BAR_STEP, (k + 1) * BAR_STEP - 4, (k + 1) * BAR_STEP],
      outputRange: [0.06, 1.12, 1],
      extrapolate: 'clamp',
    }));
    const arrowReveal = pull.interpolate({
      inputRange: [BARS_DONE, THRESHOLD], outputRange: [0, 1], extrapolate: 'clamp',
    });
    return (
      <Animated.View
        pointerEvents="none" accessible accessibilityLabel={label}
        style={[styles.wrap, { top, opacity }]}
      >
        <Animated.View style={[styles.logoShadow, armed && styles.logoArmed, { transform: [{ scale }, { rotate: tilt }] }]}>
          <LogoMark size={LOGO} bars={bars} arrowReveal={arrowReveal} />
        </Animated.View>
      </Animated.View>
    );
  }

  // Busy and done: driven on the native thread.
  // Each bar peaks a third of a beat after the one before it.
  const PEAKS = [[1, 0.45, 0.45, 1], [0.45, 1, 0.45, 0.45], [0.45, 0.45, 1, 0.45]];
  const waveBars = PEAKS.map((outputRange) => wave.interpolate({ inputRange: [0, 1 / 3, 2 / 3, 1], outputRange }));

  // The glow pulses while busy and fades out with the sparks; none for "Nothing new".
  const showGlow = phase === 'busy' || added > 0;
  const glowScale = glow.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.85, 1.25, 0.85] });
  const glowOpacity = phase === 'busy'
    ? glow.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.25, 0.5, 0.25] })
    : burst.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] });

  return (
    <Animated.View
      pointerEvents="none" accessible accessibilityLiveRegion="polite" accessibilityLabel={label}
      style={[styles.wrap, { top, opacity: show }]}
    >
      {showGlow ? (
        <Animated.View
          style={[styles.glow, { backgroundColor: chart.spend, opacity: glowOpacity, transform: [{ scale: glowScale }] }]}
        />
      ) : null}
      {phase === 'done' && added > 0
        ? Array.from({ length: SPARKS }, (_, k) => {
          const angle = (k / SPARKS) * 2 * Math.PI;
          const dist = burst.interpolate({ inputRange: [0, 1], outputRange: [0, 40] });
          return (
            <Animated.View
              key={k}
              style={[styles.spark, {
                backgroundColor: k % 2 ? chart.spend : chart.pos,
                opacity: burst.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }),
                transform: [
                  { translateX: Animated.multiply(dist, Math.cos(angle)) },
                  { translateY: Animated.multiply(dist, Math.sin(angle)) },
                  { scale: burst.interpolate({ inputRange: [0, 1], outputRange: [1.2, 0.4] }) },
                ],
              }]}
            />
          );
        })
        : null}
      <Animated.View
        style={[styles.logoShadow, styles.logoArmed, {
          transform: [{ scale: logoOut }],
        }]}
      >
        <LogoMark size={LOGO} bars={phase === 'busy' ? waveBars : undefined} />
      </Animated.View>
      {phase === 'done' && added > 0 ? (
        <Animated.View style={[styles.countWrap, { backgroundColor: chart.spend, transform: [{ scale: count }] }]}>
          <Text style={styles.countText} numberOfLines={1}>{`+${added > 99 ? '99' : added}`}</Text>
        </Animated.View>
      ) : null}
      {phase === 'done' && added === 0 ? (
        // Quiet on purpose: only new transactions get the bright pill.
        <Animated.View style={[styles.quietWrap, { transform: [{ scale: count }] }]}>
          <Text style={styles.quietText} numberOfLines={1}>Nothing new</Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute', left: 0, right: 0, height: AREA, alignItems: 'center', justifyContent: 'center',
    zIndex: 20,
  },
  glow: { position: 'absolute', width: GLOW, height: GLOW, borderRadius: GLOW / 2 },
  logoShadow: {
    width: LOGO, height: LOGO, borderRadius: LOGO * 0.26,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 },
  },
  logoArmed: { shadowColor: '#257de0', shadowOpacity: 0.6, shadowRadius: 10 },
  spark: { position: 'absolute', width: 7, height: 7, borderRadius: 3.5 },
  countWrap: {
    position: 'absolute', minWidth: LOGO, height: LOGO, borderRadius: LOGO / 2, paddingHorizontal: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  quietWrap: {
    position: 'absolute', height: 28, borderRadius: 14, paddingHorizontal: 12,
    alignItems: 'center', justifyContent: 'center', backgroundColor: C.fill,
  },
  quietText: { color: C.muted, fontSize: 13, fontWeight: '600' },
  countText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
});
