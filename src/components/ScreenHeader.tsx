import { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, Text } from '../theme';
import { SPACE } from '../ui';
import { Brand } from './Brand';

// The top of every tab, on one line: the logo (back to Home), the title beside it, and
// optional buttons on the right. `band` (Home) adds the soft tinted background and keeps the
// larger stacked layout instead: logo row on top, then the small line and a large title. It is full width, so put it first inside a scroll view whose content has
// SPACE.lg side padding (it cancels that padding itself).
export function ScreenHeader(
  { title, eyebrow, right, band, children }: {
    title: string; eyebrow?: string; right?: ReactNode; band?: boolean; children?: ReactNode;
  },
) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 8 }]}>
      {band ? (
        <View style={styles.band} pointerEvents="none">
          <View style={[styles.circle, { width: 220, height: 220, right: -60, top: -40 }]} />
          <View style={[styles.circle, { width: 120, height: 120, left: -30, bottom: -50 }]} />
        </View>
      ) : null}
      <View style={styles.row}>
        <Pressable
          onPress={() => router.navigate('/')} hitSlop={8}
          accessibilityRole="button" accessibilityLabel="Go to Home" style={styles.logo}
        >
          <Brand size={30} compact />
        </Pressable>
        {band ? (
          <View style={{ flex: 1 }} />
        ) : (
          <View style={styles.titleCol}>
            {eyebrow ? <Text style={styles.eyebrow} numberOfLines={1}>{eyebrow}</Text> : null}
            <Text
              style={styles.title} accessibilityRole="header" numberOfLines={1}
              adjustsFontSizeToFit minimumFontScale={0.75}
            >
              {title}
            </Text>
          </View>
        )}
        {right}
      </View>
      {band ? (
        <>
          {eyebrow ? <Text style={[styles.eyebrow, styles.eyebrowStacked]}>{eyebrow}</Text> : null}
          <Text style={styles.titleLarge} accessibilityRole="header">{title}</Text>
        </>
      ) : null}
      {children}
    </View>
  );
}

// A round 44 pt button for the header's right side.
export function HeaderButton(
  { icon, label, onPress, children }: {
    icon?: ReactNode; label: string; onPress: () => void; children?: ReactNode;
  },
) {
  return (
    <Pressable
      onPress={onPress} style={styles.button} hitSlop={4}
      accessibilityRole="button" accessibilityLabel={label}
    >
      {icon}
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { marginHorizontal: -SPACE.lg, paddingHorizontal: SPACE.lg, paddingBottom: SPACE.md },
  band: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.band, overflow: 'hidden',
  },
  circle: { position: 'absolute', borderRadius: 999, backgroundColor: C.bandCircle },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  logo: { minHeight: 44, justifyContent: 'center' },
  titleCol: { flex: 1, marginLeft: SPACE.md, marginRight: SPACE.sm, justifyContent: 'center' },
  eyebrow: { fontSize: 12, color: C.muted },
  title: { fontSize: 28, fontWeight: '700', color: C.text },
  eyebrowStacked: { fontSize: 13, marginTop: SPACE.sm },
  titleLarge: { fontSize: 34, fontWeight: '700', color: C.text, marginTop: 2 },
  button: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.fill,
  },
});
