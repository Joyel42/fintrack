import { Animated, StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';

// The app logo (assets/icon.png) drawn from parts so each piece can animate on its own:
// a blue tile, three bars that can grow from their base, and a trend arrow that can wipe in
// from the left. Everything animates with view transforms only (no animated SVG props), so
// it works with both JS- and native-driven values.
// Geometry matches the icon generator, in a 100×100 box.

type Anim = Animated.Value | Animated.AnimatedInterpolation<number>;

const BARS = [
  { x: 26, h: 16 },
  { x: 44, h: 25 },
  { x: 62, h: 35 },
];
const BAR_W = 12;
const BASE = 78;
const ARROW = 'M24 47 L40 35 L52 41 L73 22 M61 22 L73 22 L73 34';

function Arrow({ size }: { size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
      <Path
        d={ARROW} fill="none" stroke="#ffffff" strokeWidth={6}
        strokeLinecap="round" strokeLinejoin="round"
      />
    </Svg>
  );
}

export function LogoMark({ size, bars, arrowReveal, radius = 0.26 }: {
  size: number;
  bars?: Anim[]; // scaleY per bar, 0..1, grows from the bottom
  arrowReveal?: Anim; // 0 hides the arrow, 1 shows it all; it wipes in left to right
  radius?: number;
}) {
  const s = size / 100;
  // The wipe: a clipping window slides in from the left while its content slides the other
  // way by the same amount, so the arrow itself stays put and is uncovered bit by bit.
  // (Cast: TS can't call interpolate on the Value | Interpolation union, though both have it.)
  const reveal = arrowReveal as Animated.Value | undefined;
  const arrow = reveal ? (
    <Animated.View
      style={[StyleSheet.absoluteFill, {
        overflow: 'hidden',
        transform: [{ translateX: reveal.interpolate({ inputRange: [0, 1], outputRange: [-size, 0] }) }],
      }]}
    >
      <Animated.View
        style={[StyleSheet.absoluteFill, {
          transform: [{ translateX: reveal.interpolate({ inputRange: [0, 1], outputRange: [size, 0] }) }],
        }]}
      >
        <Arrow size={size} />
      </Animated.View>
    </Animated.View>
  ) : <Arrow size={size} />;
  return (
    <View style={{ width: size, height: size, borderRadius: size * radius, overflow: 'hidden' }}>
      <Svg width={size} height={size} viewBox="0 0 100 100" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id="logoTile" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#3d8bff" />
            <Stop offset="1" stopColor="#0a4fb8" />
          </LinearGradient>
        </Defs>
        <Rect width="100" height="100" fill="url(#logoTile)" />
      </Svg>
      {arrow}
      {BARS.map((b, k) => (
        <Animated.View
          key={k}
          style={{
            position: 'absolute',
            left: b.x * s,
            top: (BASE - b.h) * s,
            width: BAR_W * s,
            height: b.h * s,
            borderRadius: 3 * s,
            backgroundColor: '#ffffff',
            transformOrigin: 'bottom',
            transform: [{ scaleY: bars?.[k] ?? 1 }],
          }}
        />
      ))}
    </View>
  );
}
