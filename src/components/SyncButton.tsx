import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { timeAgo } from '../format';
import { useLastSynced } from '../sync';
import { C, Text } from '../theme';

// "Sync now" under the Home title. It runs the same check as pull-to-refresh, so the logo
// animation at the top of the screen shows it working and what it found. With
// `showLastSynced` (auto sync off) it also says when the inbox was last checked.
export function SyncButton({ syncing, onPress, showLastSynced = false }: {
  syncing: boolean; onPress: () => void; showLastSynced?: boolean;
}) {
  return (
    <View style={styles.row}>
      <SyncPill syncing={syncing} onPress={onPress} />
      {showLastSynced ? <LastSynced /> : null}
    </View>
  );
}

// Re-renders itself each minute so "x min ago" stays current without touching Home.
function LastSynced() {
  const last = useLastSynced();
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  return (
    <Text style={styles.last} numberOfLines={1}>
      {last ? `Last synced ${timeAgo(last)}` : 'Not synced yet'}
    </Text>
  );
}

function SyncPill({ syncing, onPress }: { syncing: boolean; onPress: () => void }) {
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
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  button: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    minHeight: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: C.accentBg,
  },
  last: { flexShrink: 1, fontSize: 13, color: C.muted },
  text: { fontSize: 14, fontWeight: '600', color: C.link },
});
