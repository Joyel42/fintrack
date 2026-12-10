import { useCallback, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ignoreClosed, listMerchantSummaries, MerchantSummary } from '../db/db';
import { C, Text } from '../theme';
import { animateLayout, FadeIn, ListRow, RADIUS } from '../ui';
import { TileSwitch } from './TileSwitch';

type Filter = 'all' | 'labelled' | 'unlabelled';

// Every person (or shop) with the name you gave them and the UPI IDs merged into them.
// Tap to set a name, set defaults, or add another UPI ID.
export function MerchantsList() {
  const db = useSQLiteContext();
  const router = useRouter();
  const [rows, setRows] = useState<MerchantSummary[]>([]);
  const [filter, setFilter] = useState<Filter>('all');

  useFocusEffect(
    useCallback(() => {
      listMerchantSummaries(db).then(setRows).catch(ignoreClosed);
    }, [db]),
  );

  const shown = rows.filter((r) =>
    filter === 'all' ? true : filter === 'labelled' ? r.label !== null : r.label === null,
  );

  const named = rows.filter((r) => r.label !== null).length;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      data={shown}
      keyExtractor={(r) => r.key}
      ListHeaderComponent={
        <View style={styles.filters}>
          <TileSwitch
            options={[
              { key: 'all', label: 'All', value: String(rows.length), icon: 'people' },
              { key: 'labelled', label: 'Named', value: String(named), icon: 'pricetag' },
              { key: 'unlabelled', label: 'Unnamed', value: String(rows.length - named), icon: 'help-circle-outline' },
            ] as const}
            value={filter}
            onChange={(f) => {
              animateLayout();
              setFilter(f);
            }}
          />
        </View>
      }
      ListEmptyComponent={<Text style={styles.empty}>No people here.</Text>}
      renderItem={({ item, index }) => {
        const showNames = item.label !== null || item.alias_count > 0;
        const first = index === 0;
        const last = index === shown.length - 1;
        // Each row is a slice of one rounded card: only the ends have rounded corners.
        const edges = {
          borderTopLeftRadius: first ? RADIUS.lg : 0, borderTopRightRadius: first ? RADIUS.lg : 0,
          borderBottomLeftRadius: last ? RADIUS.lg : 0, borderBottomRightRadius: last ? RADIUS.lg : 0,
        };
        return (
          <FadeIn index={index} style={[styles.slice, edges]}>
            <ListRow
              title={item.name} last={last}
              subtitle={showNames ? `UPI IDs & names: ${item.names}` : undefined}
              onPress={() =>
                router.push({
                  pathname: '/categorize',
                  params: { key: item.key },
                })
              }
            />
          </FadeIn>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16 },
  content: { paddingBottom: 32 },
  filters: { marginBottom: 16 },
  slice: { backgroundColor: C.card, overflow: 'hidden' },
  empty: { textAlign: 'center', color: C.muted, marginTop: 40 },
});
