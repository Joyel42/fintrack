import { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, Text } from '../theme';
import { SPACE } from '../ui';
import { Brand } from './Brand';

// The top of every tab: the logo (back to Home), optional buttons on the right, an optional
// small line above the title, and the large title. `band` adds the soft tinted background
// used on Home. It is full width, so put it first inside a scroll view whose content has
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
        <View style={{ flex: 1 }} />
        {right}
      </View>
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      <Text style={styles.title} accessibilityRole="header">{title}</Text>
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
  eyebrow: { fontSize: 13, color: C.muted, marginTop: SPACE.sm },
  title: { fontSize: 34, fontWeight: '700', color: C.text, marginTop: 2 },
  button: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.fill,
  },
});
