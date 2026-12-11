import { ReactElement, useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, Image, NativeScrollEvent, NativeSyntheticEvent, Platform, RefreshControl, StyleSheet,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, Text, useChartColors } from '../theme';
import { motionReduced } from '../ui';

const THRESHOLD = 70; // pull this far (pt) and let go to refresh

// Pull-to-refresh for the tab screens. Their scroll views draw their own header under the
// status bar, so the system spinner would sit hidden behind it. On iOS the app logo shows
// just below the status bar instead: it spins into place as you pull and pops when letting
// go will refresh, flips like a coin over a pulsing glow while it works, then either bursts
// into sparks with "+N" when new transactions came in, or gives a little nod when there was
// nothing new. Android can't pull past the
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

// How long the finishing animation runs after a refresh ends, so a screen can show its own
// message (Home's toast) once the logo has finished instead of on top of it.
export function pullFinishMs(added: number): number {
  return added > 0 ? 1800 : 850;
}

const LOGO = 38;
const GLOW = 76;
const SPARKS = 8;
const LOGO_SRC = require('../../assets/icon.png');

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
  const flip = useRef(new Animated.Value(0)).current; // coin flip while busy
  const glow = useRef(new Animated.Value(0)).current; // glow pulse while busy
  const burst = useRef(new Animated.Value(0)).current; // sparks flying out
  const count = useRef(new Animated.Value(0)).current; // "+N" popping in
  const logoOut = useRef(new Animated.Value(1)).current; // logo scale when done
  const nod = useRef(new Animated.Value(0)).current; // -1..1 wiggle when nothing new
  const loops = useRef<Animated.CompositeAnimation[]>([]);

  useEffect(() => {
    if (refreshing) {
      setPhase('busy');
      show.setValue(1);
      logoOut.setValue(1);
      burst.setValue(0);
      count.setValue(0);
      nod.setValue(0);
      if (!motionReduced()) {
        loops.current = [loop(flip, 900, Easing.inOut(Easing.cubic)), loop(glow, 1200, Easing.inOut(Easing.sin))];
        loops.current.forEach((a) => a.start());
      }
      return undefined;
    }
    if (phase !== 'busy') return undefined;
    loops.current.forEach((a) => a.stop());
    flip.setValue(0);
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
      Animated.sequence([
        Animated.timing(nod, { toValue: -1, duration: 90, useNativeDriver: true }),
        Animated.timing(nod, { toValue: 1, duration: 140, useNativeDriver: true }),
        Animated.timing(nod, { toValue: 0, duration: 110, useNativeDriver: true }),
        Animated.delay(200),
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
      inputRange: [0, THRESHOLD, THRESHOLD + 40], outputRange: [0.35, 1, 1.12], extrapolate: 'clamp',
    });
    const rotate = pull.interpolate({ inputRange: [0, THRESHOLD], outputRange: ['-300deg', '0deg'], extrapolate: 'clamp' });
    const glowOpacity = pull.interpolate({ inputRange: [0, THRESHOLD], outputRange: [0, 0.35], extrapolate: 'clamp' });
    return (
      <Animated.View
        pointerEvents="none" accessible accessibilityLabel={label}
        style={[styles.wrap, { top, opacity }]}
      >
        <Animated.View style={[styles.glow, { backgroundColor: chart.spend, opacity: glowOpacity, transform: [{ scale }] }]} />
        <Animated.View style={[styles.logoShadow, armed && styles.logoArmed, { transform: [{ scale }, { rotate }] }]}>
          <Image source={LOGO_SRC} style={styles.logo} />
        </Animated.View>
      </Animated.View>
    );
  }

  // Busy and done: driven on the native thread.
  const flipY = flip.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const glowScale = glow.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.85, 1.25, 0.85] });
  const glowOpacity = phase === 'busy'
    ? glow.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.25, 0.5, 0.25] })
    : burst.interpolate({ inputRange: [0, 1], outputRange: [0.4, 0] });
  const nodTurn = nod.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] });

  return (
    <Animated.View
      pointerEvents="none" accessible accessibilityLiveRegion="polite" accessibilityLabel={label}
      style={[styles.wrap, { top, opacity: show }]}
    >
      <Animated.View
        style={[styles.glow, { backgroundColor: chart.spend, opacity: glowOpacity, transform: [{ scale: glowScale }] }]}
      />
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
          transform: [{ perspective: 400 }, { rotateY: flipY }, { rotate: nodTurn }, { scale: logoOut }],
        }]}
      >
        <Image source={LOGO_SRC} style={styles.logo} />
      </Animated.View>
      {phase === 'done' && added > 0 ? (
        <Animated.View style={[styles.countWrap, { backgroundColor: chart.spend, transform: [{ scale: count }] }]}>
          <Text style={styles.countText} numberOfLines={1}>{`+${added > 99 ? '99' : added}`}</Text>
        </Animated.View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute', left: 0, right: 0, height: GLOW, alignItems: 'center', justifyContent: 'center',
    zIndex: 20,
  },
  glow: { position: 'absolute', width: GLOW, height: GLOW, borderRadius: GLOW / 2 },
  logoShadow: {
    width: LOGO, height: LOGO, borderRadius: LOGO * 0.26,
    shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 6, shadowOffset: { width: 0, height: 3 },
  },
  logoArmed: { shadowColor: '#257de0', shadowOpacity: 0.6, shadowRadius: 10 },
  logo: { width: LOGO, height: LOGO, borderRadius: LOGO * 0.26 },
  spark: { position: 'absolute', width: 7, height: 7, borderRadius: 3.5 },
  countWrap: {
    position: 'absolute', minWidth: LOGO, height: LOGO, borderRadius: LOGO / 2, paddingHorizontal: 10,
    alignItems: 'center', justifyContent: 'center',
  },
  countText: { color: '#ffffff', fontSize: 16, fontWeight: '800' },
});
