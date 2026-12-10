import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet } from 'react-native';
import { C, Text } from '../theme';

// Short "Fintrack" intro on launch: logo springs in, name fades up, then it
// fades out and onDone fires (the app lock / app opens after it). Tap to skip.
// Same layout as the lock screen so the hand-off doesn't jump.
export function Intro({ onDone }: { onDone: () => void }) {
  const logo = useRef(new Animated.Value(0)).current;
  const name = useRef(new Animated.Value(0)).current;
  const out = useRef(new Animated.Value(1)).current;
  const done = useRef(false);
  const finish = () => {
    if (done.current) return;
    done.current = true;
    onDone();
  };

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) {
        setTimeout(finish, 400);
        return;
      }
      Animated.sequence([
        Animated.spring(logo, { toValue: 1, friction: 7, tension: 90, useNativeDriver: true }),
        Animated.timing(name, {
          toValue: 1, duration: 250, easing: Easing.out(Easing.cubic), useNativeDriver: true,
        }),
        Animated.delay(250),
        Animated.timing(out, { toValue: 0, duration: 200, useNativeDriver: true }),
      ]).start(({ finished }) => {
        if (finished && !cancelled) finish();
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Pressable style={styles.fill} onPress={finish} accessibilityLabel="Skip intro">
    <Animated.View style={[styles.wrap, { opacity: out }]}>
      <Animated.View
        style={{
          opacity: logo,
          transform: [{ scale: logo.interpolate({ inputRange: [0, 1], outputRange: [0.6, 1] }) }],
        }}
      >
        <Image source={require('../../assets/icon.png')} style={styles.logo} />
      </Animated.View>
      <Animated.View
        style={{
          opacity: name,
          transform: [{ translateY: name.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
        }}
      >
        <Text style={styles.name}>Fintrack</Text>
      </Animated.View>
    </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: C.bg },
  wrap: {
    flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, backgroundColor: C.bg,
  },
  logo: { width: 96, height: 96, borderRadius: 24 },
  name: { fontSize: 30, fontWeight: '700' },
});
