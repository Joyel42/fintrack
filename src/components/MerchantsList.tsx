import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ignoreClosed, listMerchantSummaries, MerchantSummary } from '../db/db';
import { matchedId, personMatches } from '../peopleSearch';
import { C, Text, TextInput } from '../theme';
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
  const [query, setQuery] = useState('');

  useFocusEffect(
    useCallback(() => {
      listMerchantSummaries(db).then(setRows).catch(ignoreClosed);
    }, [db]),
  );

  const shown = rows.filter((r) =>
    (filter === 'all' ? true : filter === 'labelled' ? r.label !== null : r.label === null)
    && personMatches(r, query),
  );

  const named = rows.filter((r) => r.label !== null).length;

  return (
    <FlatList
      style={styles.container}
      contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      data={shown}
      keyExtractor={(r) => r.key}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListHeaderComponent={
        <View style={styles.filters}>
          <View style={styles.search}>
            <Ionicons name="search" size={18} color={C.muted as string} />
            <TextInput
              style={styles.searchInput} value={query} onChangeText={setQuery}
              placeholder="Search name or UPI ID" autoCapitalize="none" autoCorrect={false}
              returnKeyType="search" clearButtonMode="never"
              accessibilityLabel="Search people by name or UPI ID"
            />
            {query ? (
              <Pressable
                onPress={() => setQuery('')} hitSlop={10}
                accessibilityRole="button" accessibilityLabel="Clear search"
              >
                <Ionicons name="close-circle" size={18} color={C.muted as string} />
              </Pressable>
            ) : null}
          </View>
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
      ListEmptyComponent={
        <Text style={styles.empty}>{query.trim() ? `No one matches "${query.trim()}".` : 'No people here.'}</Text>
      }
      renderItem={({ item, index }) => {
        const showNames = item.label !== null || item.alias_count > 0;
        const hit = matchedId(item, query);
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
              subtitle={hit ? `Matches ${hit}` : showNames ? `UPI IDs & names: ${item.names}` : undefined}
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
  container: { flex: 1, paddingHorizontal: 16, backgroundColor: C.bg },
  content: { paddingBottom: 32 },
  filters: { marginBottom: 16, gap: 12 },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.fill,
    borderRadius: RADIUS.md, paddingHorizontal: 12,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 16 },
  slice: { backgroundColor: C.card, overflow: 'hidden' },
  empty: { textAlign: 'center', color: C.muted, marginTop: 40 },
});
