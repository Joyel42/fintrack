import { ColorValue, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { C, Text } from '../theme';

// A progress ring with the percentage in the middle. `pct` is 0..1 (or more: a full ring).
export function Ring(
  { pct, color, size = 68, stroke = 7 }: { pct: number; color: ColorValue; size?: number; stroke?: number },
) {
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const filled = Math.max(0, Math.min(1, pct)) * circ;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} style={styles.svg}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={C.fill} strokeWidth={stroke} fill="none" />
        <Circle
          cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
          strokeLinecap="round" strokeDasharray={`${filled} ${circ}`}
          rotation={-90} origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      <View style={styles.center}>
        <Text style={styles.pct} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {Math.round(pct * 100)}%
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  svg: { position: 'absolute' },
  center: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center',
    paddingHorizontal: 10,
  },
  pct: { fontSize: 15, fontWeight: '700', color: C.text },
});
