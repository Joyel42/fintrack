import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import {
  Category, CategoryKind, categoryUseCount, createCategory, listCategories, removeCategory,
  renameCategory, setCategoryColor, setCategoryIcon, setCategoryKind,
} from '../db/db';
import { CATEGORY_COLORS, colorForIcon, IconName, pickUnusedIcon } from '../categoryIcons';
import { nameTaken, usageNote } from '../planStatus';
import { C, Text, TextInput } from '../theme';
import { Button, IconBubble, SPACE, Segmented } from '../ui';
import { confirmDeleteCategory } from './confirmDeleteCategory';
import { IconPicker } from './IconPicker';

const FOR_OPTIONS = [['expense', 'Debit'], ['income', 'Credit'], ['both', 'Both']] as const;

interface DraftSub {
  key: string;
  id: number | null; // null = not saved yet
  name: string;
}

// The Edit category sheet (or Add category when `category` is null): name, icon, colour,
// what it is for, sub-categories and delete. Nothing is stored until Save.
export function CategoryEditSheet(
  { visible, category, cats, defaultKind, onClose, onChanged }: {
    visible: boolean;
    category: Category | null;
    cats: Category[];
    defaultKind: CategoryKind;
    onClose: () => void;
    onChanged: (message: string) => void;
  },
) {
  const db = useSQLiteContext();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [subs, setSubs] = useState<DraftSub[]>([]);
  const [newSub, setNewSub] = useState('');
  const [error, setError] = useState('');
  const [used, setUsed] = useState(0);
  const [saving, setSaving] = useState(false);
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
  }, []);

  // Fill the form each time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setError('');
    setNewSub('');
    setSaving(false);
    if (category) {
      setName(category.name);
      setIcon(category.icon);
      setColor(category.color ?? null);
      setKind(category.kind);
      setSubs(cats.filter((c) => c.parent_id === category.id).map((c) => (
        { key: `s${c.id}`, id: c.id, name: c.name }
      )));
      categoryUseCount(db, category.id).then(setUsed).catch(() => setUsed(0));
    } else {
      setName('');
      setColor(null);
      setKind(defaultKind);
      setSubs([]);
      setUsed(0);
      const taken = new Set(cats.filter((c) => c.icon).map((c) => c.icon as string));
      setIcon(pickUnusedIcon(taken));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, category]);

  // icon -> the other top-level category using it (this one may pick its own icon back)
  const takenBy = useMemo(
    () => new Map(
      cats.filter((c) => c.parent_id === null && c.icon && c.id !== category?.id)
        .map((c) => [c.icon as string, c.name]),
    ),
    [cats, category],
  );

  const shownColor = color ?? colorForIcon(icon ?? '');

  function addSub() {
    const n = newSub.trim();
    if (!n) return;
    // names in use: every category except sub-categories dropped from this draft, plus new ones
    const others = [
      ...cats.filter((c) => !(c.parent_id === category?.id && !subs.some((s) => s.id === c.id))),
      ...subs.filter((s) => s.id === null).map((s, i) => ({ id: -1 - i, name: s.name })),
    ];
    if (nameTaken(others, n) || n.toLowerCase() === name.trim().toLowerCase()) {
      setError(`"${n}" already exists. Category names must be unique.`);
      return;
    }
    setError('');
    setSubs([...subs, { key: `n${Date.now()}`, id: null, name: n }]);
    setNewSub('');
  }

  function removeSub(key: string) {
    setSubs(subs.filter((s) => s.key !== key));
  }

  function save() {
    if (!name.trim()) {
      setError('Type a name first.');
      return;
    }
    if (nameTaken(cats, name, category?.id)) {
      setError(`"${name.trim()}" already exists. Category names must be unique.`);
      return;
    }
    if (subs.some((s) => s.id === null && nameTaken([{ id: -1, name: s.name }], name))) {
      setError(`"${name.trim()}" is also a new sub-category. Category names must be unique.`);
      return;
    }
    const removed = category
      ? cats.filter((c) => c.parent_id === category.id && !subs.some((s) => s.id === c.id))
      : [];
    if (removed.length === 0) {
      doSave(removed);
      return;
    }
    Alert.alert(
      `Remove ${removed.length} sub-categor${removed.length === 1 ? 'y' : 'ies'}?`,
      'Their transactions will become Uncategorized.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove and save', style: 'destructive', onPress: () => doSave(removed) },
      ],
    );
  }

  async function doSave(removed: Category[]) {
    setSaving(true);
    try {
      const n = name.trim();
      let id = category?.id ?? null;
      if (category) {
        if ((await renameCategory(db, category.id, n)) !== 'ok') throw new Error('That name is taken.');
        if (kind !== category.kind) await setCategoryKind(db, category.id, kind);
        if (icon && icon !== category.icon && (await setCategoryIcon(db, category.id, icon)) !== 'ok') {
          throw new Error('That icon is already used by another category.');
        }
        if (color !== (category.color ?? null)) await setCategoryColor(db, category.id, color);
        for (const r of removed) await removeCategory(db, r.id);
      } else {
        const r = await createCategory(db, n, kind, null, icon, color);
        if (r !== 'ok') {
          throw new Error(r === 'taken' ? 'That icon is already used by another category.' : 'That name is taken.');
        }
        id = (await listCategories(db)).find((c) => c.name === n)?.id ?? null;
      }
      const failed: string[] = [];
      if (id !== null) {
        for (const s of subs.filter((x) => x.id === null)) {
          if ((await createCategory(db, s.name, kind, id)) !== 'ok') failed.push(s.name);
        }
      }
      onChanged(
        failed.length === 0
          ? `Saved "${n}".`
          : `Saved "${n}", but could not add: ${failed.join(', ')} (name already exists).`,
      );
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  return (
    <Modal
      visible={visible} animationType={reduceMotion ? 'none' : 'slide'}
      presentationStyle="pageSheet" onRequestClose={onClose}
    >
      <View style={styles.sheet}>
        <View style={styles.header}>
          <Pressable
            style={styles.headerBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel"
          >
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <Text style={styles.title} accessibilityRole="header">
            {category ? 'Edit category' : 'Add category'}
          </Text>
          <Pressable
            style={[styles.headerBtn, { alignItems: 'flex-end' }]} onPress={save} disabled={saving}
            accessibilityRole="button" accessibilityLabel="Save"
          >
            <Text style={[styles.link, { fontWeight: '700' }]}>Save</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets
        >
          <View style={styles.nameRow}>
            <IconBubble name={(icon ?? 'pricetag') as IconName} color={shownColor} size={64} />
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>NAME</Text>
              <TextInput
                style={styles.input} value={name} onChangeText={setName} placeholder="Category name"
                accessibilityLabel="Category name" returnKeyType="done"
              />
            </View>
          </View>
          {error ? (
            <Text style={styles.error} accessibilityRole="alert">{error}</Text>
          ) : null}

          <Text style={styles.label}>ICON</Text>
          <IconPicker
            key={visible ? `open-${category?.id ?? 'new'}` : 'closed'}
            value={icon} pinned={category?.icon ?? null} takenBy={takenBy} onChange={setIcon}
          />

          <Text style={styles.label}>COLOUR</Text>
          <View style={styles.swatches}>
            {CATEGORY_COLORS.map(({ color: c, label }) => {
              const selected = color === c;
              return (
                <Pressable
                  key={c} onPress={() => setColor(selected ? null : c)}
                  accessibilityRole="button" accessibilityLabel={`${label} colour`}
                  accessibilityState={{ selected }}
                  style={styles.swatchHit}
                >
                  <View style={[styles.swatch, { backgroundColor: c }, selected && styles.swatchOn]}>
                    {selected ? <Ionicons name="checkmark" size={20} color={C.onAccent} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>

          <Text style={styles.label}>USE IT FOR</Text>
          <Segmented options={FOR_OPTIONS} value={kind} onChange={setKind} />

          <Text style={styles.label}>SUB-CATEGORIES</Text>
          <View style={styles.card}>
            {subs.map((s) => (
              <View key={s.key} style={styles.subRow}>
                <Text style={styles.subName}>{s.name}</Text>
                <Pressable
                  onPress={() => removeSub(s.key)} style={styles.removeBtn}
                  accessibilityRole="button" accessibilityLabel={`Remove ${s.name}`}
                >
                  <Ionicons name="close-circle" size={24} color={C.red as string} />
                </Pressable>
              </View>
            ))}
            <View style={styles.subRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]} value={newSub} onChangeText={setNewSub}
                placeholder="Add sub-category" accessibilityLabel="New sub-category name"
                returnKeyType="done" onSubmitEditing={addSub}
              />
              <Pressable
                onPress={addSub} style={styles.addBtn} accessibilityRole="button"
                accessibilityLabel="Add sub-category"
              >
                <Text style={styles.link}>+ Add</Text>
              </Pressable>
            </View>
          </View>

          {category ? (
            <View style={styles.danger}>
              <Button
                title="Delete category" variant="danger"
                onPress={() => confirmDeleteCategory(
                  db, category.id, category.name, subs.filter((s) => s.id !== null).length,
                  () => {
                    onChanged(`Deleted "${category.name}".`);
                    onClose();
                  },
                )}
              />
              <Text style={styles.note}>{usageNote(used)}</Text>
            </View>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACE.lg, paddingTop: SPACE.sm,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border,
  },
  headerBtn: { minWidth: 72, minHeight: 48, justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600' },
  link: { fontSize: 17, color: C.link },
  content: { padding: SPACE.lg, paddingBottom: 60, gap: 10 },
  nameRow: { flexDirection: 'row', alignItems: 'center' },
  label: { fontSize: 13, fontWeight: '600', color: C.muted, marginTop: SPACE.md, letterSpacing: 0.4 },
  input: {
    backgroundColor: C.card, borderRadius: 12, padding: 12, fontSize: 17, minHeight: 44,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  error: { color: C.red, fontSize: 14 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap' },
  swatchHit: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  swatch: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  swatchOn: { borderWidth: 3, borderColor: C.card, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 3 },
  card: {
    backgroundColor: C.card, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border, paddingHorizontal: SPACE.md,
  },
  subRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border, paddingVertical: 4,
  },
  subName: { flex: 1, fontSize: 17 },
  removeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  addBtn: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  danger: {
    marginTop: SPACE.xl, paddingTop: SPACE.lg, gap: SPACE.sm,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border,
  },
  note: { fontSize: 13, color: C.muted, textAlign: 'center' },
});
