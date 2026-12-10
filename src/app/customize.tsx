import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { getLayout, setLayout } from '../db/db';
import { DragList } from '../components/DragList';
import {
  LayoutPage, PAGE_ITEMS, PAGE_NAMES, resolveLayout, ResolvedItem, toSaved,
} from '../layout';
import { C, Text } from '../theme';
import { Button } from '../ui';

// Settings > Customize layout > a page: drag the grip to reorder cards, use the switch to
// hide one. Every change is saved straight away; Reset puts the page back to the default.
export default function Customize() {
  const db = useSQLiteContext();
  const { page: raw } = useLocalSearchParams<{ page?: string }>();
  const page: LayoutPage = raw === 'insights' ? 'insights' : 'home';
  const [items, setItems] = useState<ResolvedItem[]>(() => resolveLayout(PAGE_ITEMS[page], null));
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    getLayout(db, page).then((s) => setItems(resolveLayout(PAGE_ITEMS[page], s))).catch(() => {});
  }, [db, page]);

  function change(next: ResolvedItem[]) {
    setItems(next);
    setLayout(db, page, toSaved(next)).catch(() => {});
  }

  function reset() {
    setItems(resolveLayout(PAGE_ITEMS[page], null));
    setLayout(db, page, null).catch(() => {});
  }

  const hiddenCount = items.filter((i) => !i.visible).length;

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content} scrollEnabled={!dragging}
      contentInsetAdjustmentBehavior="automatic"
    >
      <Text style={styles.heading} accessibilityRole="header">{PAGE_NAMES[page]} cards</Text>
      <Text style={styles.hint}>Drag to reorder. Changes save instantly.</Text>
      <DragList items={items} onChange={change} onDragState={setDragging} />
      <Text style={styles.count}>
        {hiddenCount === 0 ? 'All cards shown' : `${hiddenCount} hidden`}
      </Text>
      <View style={styles.reset}>
        <Button title="Reset to default" variant="secondary" onPress={reset} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  heading: { fontSize: 28, fontWeight: '700', marginBottom: -4 },
  hint: { fontSize: 14, color: C.muted },
  count: { fontSize: 13, color: C.muted, marginLeft: 4 },
  reset: { marginTop: 4 },
});
