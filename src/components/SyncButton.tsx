import { Pressable, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, Text } from '../theme';

// "Sync now" under the Home title. It runs the same check as pull-to-refresh, so the logo
// animation at the top of the screen shows it working and what it found.
export function SyncButton({ syncing, onPress }: { syncing: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress} disabled={syncing} hitSlop={6}
      style={({ pressed }) => [styles.button, (pressed || syncing) && { opacity: 0.6 }]}
      accessibilityRole="button" accessibilityLabel="Sync now"
      accessibilityState={{ disabled: syncing, busy: syncing }}
    >
      <Ionicons name="sync" size={15} color={C.link as string} />
      <Text style={styles.text}>{syncing ? 'Syncing…' : 'Sync now'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start',
    minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: C.accentBg, marginTop: 8,
  },
  text: { fontSize: 14, fontWeight: '600', color: C.link },
});
