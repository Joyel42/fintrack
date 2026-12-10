import { useCallback, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import Swipeable, { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { Category, createCategory, ignoreClosed, listCategories, renameCategory } from '../db/db';
import { CategoryEditSheet } from '../components/CategoryEditSheet';
import { confirmDeleteCategory } from '../components/confirmDeleteCategory';
import { categoryCounts, kindMatches, subCountLabel } from '../planStatus';
import { C, Text, TextInput } from '../theme';
import { TileSwitch } from '../components/TileSwitch';
import { animateLayout, Card, CategoryBubble, FadeIn, SPACE } from '../ui';

// 'both' lists only the categories that live on both sides.
type Side = 'expense' | 'income' | 'both';

// Plan -> Categories: the list of categories. Swipe a row to edit or delete; the Edit sheet
// holds everything else (icon, colour, type, sub-categories).
export default function Categories() {
  const db = useSQLiteContext();
  const [cats, setCats] = useState<Category[]>([]);
  const router = useRouter();
  const [side, setSide] = useState<Side>('expense');
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [subName, setSubName] = useState('');
  const [message, setMessage] = useState('');
  const [sheet, setSheet] = useState<{ category: Category | null } | null>(null);
  const rows = useRef(new Map<number, SwipeableMethods>());
  const closeRows = (except?: number) => rows.current.forEach((m, id) => id !== except && m.close());

  const load = useCallback(async () => {
    setCats(await listCategories(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load().catch(ignoreClosed);
    }, [load]),
  );

  const counts = categoryCounts(cats);
  const parents = cats.filter((c) => c.parent_id === null && (side === 'both' ? c.kind === 'both' : kindMatches(c.kind, side)));
  const subsOf = (id: number) => cats.filter((c) => c.parent_id === id);

  function toggle(id: number) {
    animateLayout();
    setOpen(open === id ? null : id);
    setAdding(null);
    setSubName('');
  }

  function openSheet(category: Category | null) {
    closeRows();
    setSheet({ category });
  }

  function remove(c: Category) {
    closeRows();
    confirmDeleteCategory(db, c.id, c.name, subsOf(c.id).length, () => {
      animateLayout();
      setMessage(`Deleted "${c.name}".`);
      load().catch(ignoreClosed);
    });
  }

  async function addSub(p: Category) {
    const r = await createCategory(db, subName, p.kind, p.id);
    if (r === 'empty') setMessage('Type a name first.');
    else if (r === 'exists') setMessage(`"${subName.trim()}" already exists. Category names must be unique.`);
    else {
      animateLayout();
      setMessage(`Added "${subName.trim()}" under ${p.name}.`);
      setSubName('');
      setAdding(null);
      await load();
    }
  }

  // Tap a sub-category: rename it or remove it (iOS prompt).
  function editSub(s: Category) {
    Alert.prompt(
      s.name, 'Rename this sub-category, or remove it.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove', style: 'destructive',
          onPress: () => confirmDeleteCategory(db, s.id, s.name, 0, () => {
            animateLayout();
            setMessage(`Removed "${s.name}".`);
            load().catch(ignoreClosed);
          }),
        },
        {
          text: 'Save',
          onPress: async (text?: string) => {
            const r = await renameCategory(db, s.id, text ?? '');
            if (r === 'empty') setMessage('Type a name first.');
            else if (r === 'exists') setMessage(`"${(text ?? '').trim()}" already exists. Category names must be unique.`);
            else setMessage(`Renamed to "${(text ?? '').trim()}".`);
            await load();
          },
        },
      ],
      'plain-text', s.name,
    );
  }

  function rightActions(c: Category, methods: SwipeableMethods) {
    return (
      <View style={styles.actions}>
        <Pressable
          style={[styles.action, { backgroundColor: C.actionEdit }]} accessibilityRole="button"
          accessibilityLabel={`Edit ${c.name}`}
          onPress={() => {
            methods.close();
            openSheet(c);
          }}
        >
          <Ionicons name="create-outline" size={20} color={C.onAccent} />
          <Text style={styles.actionText}>Edit</Text>
        </Pressable>
        <Pressable
          style={[styles.action, { backgroundColor: C.actionDelete }]} accessibilityRole="button"
          accessibilityLabel={`Delete ${c.name}`}
          onPress={() => {
            methods.close();
            remove(c);
          }}
        >
          <Ionicons name="trash-outline" size={20} color={C.onAccent} />
          <Text style={styles.actionText}>Delete</Text>
        </Pressable>
      </View>
    );
  }

  function row(p: Category, last: boolean) {
    const subs = subsOf(p.id);
    const isOpen = open === p.id;
    return (
      <View key={p.id} style={[styles.group, !last && styles.line]}>
        <Swipeable
          enabled={!isOpen} friction={2} rightThreshold={40} overshootRight={false}
          renderRightActions={(_p, _t, methods) => rightActions(p, methods)}
          onSwipeableWillOpen={() => closeRows(p.id)}
          ref={(r) => {
            if (r) rows.current.set(p.id, r);
            else rows.current.delete(p.id);
          }}
        >
          <View style={styles.parentRow}>
            <Pressable
              style={styles.rowMain} onPress={() => toggle(p.id)} accessibilityRole="button"
              accessibilityActions={[{ name: 'edit', label: 'Edit' }, { name: 'delete', label: 'Delete' }]}
              onAccessibilityAction={(e) => {
                if (e.nativeEvent.actionName === 'edit') openSheet(p);
                else if (e.nativeEvent.actionName === 'delete') remove(p);
              }}
              accessibilityState={{ expanded: isOpen }}
              accessibilityLabel={`${p.name}, ${subCountLabel(subs.length)}${p.kind === 'both' ? ', debit and credit' : ''}`}
            >
              <CategoryBubble name={p.name} size={36} />
              <View style={{ flex: 1 }}>
                <View style={styles.nameLine}>
                  <Text style={styles.name} numberOfLines={1}>{p.name}</Text>
                  {p.kind === 'both' ? (
                    <View style={styles.badge}><Text style={styles.badgeText}>BOTH</Text></View>
                  ) : null}
                </View>
                <Text style={styles.meta}>{subCountLabel(subs.length)}</Text>
              </View>
              {isOpen ? null : <Ionicons name="chevron-forward" size={18} color={C.faint as string} />}
            </Pressable>
            {isOpen ? (
              <Pressable
                style={styles.editLink} onPress={() => openSheet(p)} accessibilityRole="button"
                accessibilityLabel={`Edit ${p.name}`}
              >
                <Text style={styles.editText}>Edit</Text>
              </Pressable>
            ) : null}
          </View>
        </Swipeable>

        {isOpen ? (
          <View style={styles.panel}>
            <View style={styles.chips}>
              {subs.map((s) => (
                <Pressable
                  key={s.id} style={styles.chip} onPress={() => editSub(s)} accessibilityRole="button"
                  accessibilityLabel={`${s.name}, rename or remove`}
                >
                  <Text style={styles.chipText}>{s.name}</Text>
                </Pressable>
              ))}
              <Pressable
                style={[styles.chip, styles.chipAdd]} accessibilityRole="button"
                accessibilityLabel={`Add sub-category to ${p.name}`}
                onPress={() => {
                  animateLayout();
                  setAdding(adding === p.id ? null : p.id);
                }}
              >
                <Text style={[styles.chipText, { color: C.link }]}>+ Add</Text>
              </Pressable>
            </View>
            {adding === p.id ? (
              <View style={styles.addRow}>
                <TextInput
                  style={[styles.input, { flex: 1 }]} value={subName} onChangeText={setSubName}
                  placeholder="New sub-category" autoFocus returnKeyType="done"
                  accessibilityLabel="New sub-category name" onSubmitEditing={() => addSub(p)}
                />
                <Pressable
                  style={styles.addBtn} onPress={() => addSub(p)} accessibilityRole="button"
                  accessibilityLabel="Save sub-category"
                >
                  <Text style={styles.editText}>Add</Text>
                </Pressable>
              </View>
            ) : null}
            <Text style={styles.hint}>Tap a sub-category to rename or remove it.</Text>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={styles.headRight}>
              <Pressable
                onPress={() => router.push({ pathname: '/category-order', params: { side } })}
                style={styles.plus} accessibilityRole="button"
                accessibilityLabel="Reorder categories" hitSlop={4}
              >
                <Ionicons name="swap-vertical" size={24} color={C.link as string} />
              </Pressable>
              <Pressable
                onPress={() => openSheet(null)} style={styles.plus} accessibilityRole="button"
                accessibilityLabel="Add category" hitSlop={4}
              >
                <Ionicons name="add" size={28} color={C.link as string} />
              </Pressable>
            </View>
          ),
        }}
      />
      <ScrollView
        style={styles.container} contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
      >
        <TileSwitch
          options={[
            { key: 'expense', label: 'Debit', value: String(counts.debit), icon: 'arrow-up' },
            { key: 'income', label: 'Credit', value: String(counts.credit), icon: 'arrow-down' },
            { key: 'both', label: 'Both', value: String(counts.both), icon: 'swap-vertical' },
          ] as const}
          value={side}
          onChange={(v) => {
            // No layout animation here: it fades the rows in and shows the swipe buttons behind them.
            closeRows();
            setSide(v);
            setOpen(null);
          }}
        />
        {message ? (
          <Text style={[styles.meta, { marginTop: 10 }]} accessibilityRole="alert">{message}</Text>
        ) : null}

        <View style={{ height: SPACE.lg }} />
        <FadeIn key={side} quick>
          <Card>
            {parents.length === 0 ? (
              <Text style={styles.empty}>No categories here yet. Tap + to add one.</Text>
            ) : null}
            {parents.map((p, i) => row(p, i === parents.length - 1))}
          </Card>
        </FadeIn>
        {parents.length > 0 ? <Text style={styles.swipeHint}>‹ Swipe a category to edit or delete</Text> : null}
      </ScrollView>

      <CategoryEditSheet
        visible={sheet !== null} category={sheet?.category ?? null} cats={cats} defaultKind={side}
        onClose={() => setSheet(null)}
        onChanged={(m) => {
          setMessage(m);
          setOpen(null);
          load().catch(ignoreClosed);
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: SPACE.lg, paddingBottom: SPACE.xl },
  group: { backgroundColor: C.card },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  parentRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card },
  rowMain: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 60,
    paddingLeft: SPACE.lg, paddingRight: SPACE.lg,
  },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  name: { fontSize: 17, flexShrink: 1 },
  meta: { fontSize: 13, color: C.muted, marginTop: 2 },
  badge: {
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.muted, borderRadius: 6,
    paddingHorizontal: 6, paddingVertical: 1,
  },
  badgeText: { fontSize: 11, fontWeight: '700', color: C.muted, letterSpacing: 0.4 },
  editLink: { minHeight: 44, minWidth: 60, justifyContent: 'center', paddingRight: SPACE.lg },
  editText: { fontSize: 16, color: C.link, fontWeight: '500' },
  actions: { flexDirection: 'row' },
  action: { width: 80, alignItems: 'center', justifyContent: 'center', gap: 2 },
  actionText: { color: C.onAccent, fontSize: 14, fontWeight: '600' },
  panel: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.lg, gap: SPACE.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  chip: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 22,
    backgroundColor: C.fill,
  },
  chipAdd: { backgroundColor: 'transparent', borderWidth: 1, borderStyle: 'dashed', borderColor: C.link },
  chipText: { fontSize: 15 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  addBtn: { minHeight: 44, minWidth: 52, alignItems: 'center', justifyContent: 'center' },
  input: { backgroundColor: C.fill, borderRadius: 12, padding: 12, fontSize: 16, minHeight: 44 },
  hint: { fontSize: 13, color: C.muted },
  swipeHint: { fontSize: 13, color: C.muted, textAlign: 'center', marginTop: SPACE.md },
  empty: { padding: SPACE.lg, color: C.muted },
  headRight: { flexDirection: 'row', alignItems: 'center' },
  plus: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
});
