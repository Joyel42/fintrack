import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ignoreClosed, listCategories, setCategoryOrder } from '../db/db';
import { DragList } from '../components/DragList';
import type { ResolvedItem } from '../layout';
import { kindMatches } from '../planStatus';
import { C, Text } from '../theme';

// Categories > Reorder: drag the grip to set the order categories appear in everywhere
// (Review, pickers, filters). Saved straight away.
export default function CategoryOrder() {
  const db = useSQLiteContext();
  const { side: raw } = useLocalSearchParams<{ side?: string }>();
  const side = raw === 'income' ? 'income' : raw === 'both' ? 'both' : 'expense';
  const [items, setItems] = useState<ResolvedItem[]>([]);

  useEffect(() => {
    listCategories(db)
      .then((cats) => setItems(
        cats.filter((c) => c.parent_id === null && (side === 'both' ? c.kind === 'both' : kindMatches(c.kind, side)))
          .map((c) => ({ id: String(c.id), title: c.name, visible: true })),
      ))
      .catch(ignoreClosed);
  }, [db, side]);

  function change(next: ResolvedItem[]) {
    setItems(next);
    setCategoryOrder(db, next.map((i) => Number(i.id))).catch(ignoreClosed);
  }

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading} accessibilityRole="header">
        {side === 'income' ? 'Credit' : side === 'both' ? 'Both-way' : 'Debit'} categories
      </Text>
      <Text style={styles.hint}>Drag to reorder. Changes save instantly.</Text>
      <DragList items={items} onChange={change} showSwitch={false} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  heading: { fontSize: 28, fontWeight: '700', marginBottom: -4 },
  hint: { fontSize: 14, color: C.muted },
});
