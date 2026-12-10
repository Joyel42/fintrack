import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import { useDataVersion } from '../dataVersion';
import { formatBytes } from '../format';
import { StorageInfo, storageInfo } from '../storage';
import { C, Text } from '../theme';
import { animateLayout, Card, PressableScale, SPACE } from '../ui';

// How much room the app's data takes on this phone. Closed it is one line with the total;
// tap it to open the breakdown of what the space is used for.
export function StorageCard() {
  const db = useSQLiteContext();
  const version = useDataVersion();
  const [info, setInfo] = useState<StorageInfo | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let live = true;
    storageInfo(db).then((i) => { if (live) setInfo(i); }).catch(() => {});
    return () => { live = false; };
  }, [db, version]);

  if (!info) return null;
  const sized = info.rows.some((r) => r.bytes !== null);
  const biggest = Math.max(1, ...info.rows.map((r) => r.bytes ?? 0));

  return (
    <Card style={styles.card}>
      <PressableScale
        onPress={() => { animateLayout(); setOpen(!open); }}
        label={`Storage, ${formatBytes(info.totalBytes)} used. ${open ? 'Hide' : 'Show'} details`}
      >
        <View style={styles.header}>
          <View style={styles.icon}>
            <Ionicons name="server-outline" size={18} color={C.link as string} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>Storage</Text>
            <Text style={styles.muted}>{formatBytes(info.totalBytes)} on this phone</Text>
          </View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.muted as string} />
        </View>
      </PressableScale>

      {open ? (
        <View style={styles.detail}>
      {info.rows.map((r) => (
        <View key={r.key} style={styles.row} accessible accessibilityLabel={
          `${r.label}, ${r.rows} items${r.bytes === null ? '' : `, ${formatBytes(r.bytes)}`}`
        }>
          <View style={styles.line}>
            <Text style={styles.label}>{r.label}</Text>
            <Text style={styles.muted}>
              {r.rows.toLocaleString('en-IN')} {r.rows === 1 ? 'item' : 'items'}
              {r.bytes === null ? '' : ` · ${formatBytes(r.bytes)}`}
            </Text>
          </View>
          {sized ? (
            <View style={styles.track}>
              <View style={[styles.fill, { width: `${Math.max(2, ((r.bytes ?? 0) / biggest) * 100)}%` }]} />
            </View>
          ) : null}
        </View>
      ))}

      <Text style={styles.note}>
        {`Original SMS text is ${formatBytes(info.smsBytes)} of the transactions. `}
        {info.freeBytes > 0 ? `${formatBytes(info.freeBytes)} is reserved but empty. ` : ''}
        Everything stays on this phone, and a backup is about this size.
      </Text>
        </View>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 0, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.lg },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: C.accentBg, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, fontWeight: '600' },
  detail: { gap: SPACE.md, paddingHorizontal: SPACE.lg, paddingBottom: SPACE.lg },
  muted: { color: C.muted, fontSize: 14 },
  row: { gap: 6 },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  label: { fontSize: 16 },
  track: { height: 6, borderRadius: 3, backgroundColor: C.fill, overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: C.link },
  note: { color: C.muted, fontSize: 13 },
});
