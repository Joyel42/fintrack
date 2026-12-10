import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Category } from '../db/db';
import { C, Text } from '../theme';
import { animateLayout, Chip, FadeIn } from '../ui';

interface Props {
  cats: Category[];
  kind: 'expense' | 'income'; // categories marked 'both' are always included
  selectedId?: number | null;
  onPick: (categoryId: number) => void;
}

// Two levels: tap a category. If it has sub-categories they expand below and one
// of them must be chosen (the parent alone can't be selected).
export function CategoryPicker({ cats, kind, selectedId, onPick }: Props) {
  const [openParent, setOpenParent] = useState<Category | null>(null);

  // Open the group that holds the current selection, so it is visible.
  useEffect(() => {
    const sel = cats.find((c) => c.id === selectedId);
    if (!sel) return;
    if (sel.parent_id !== null) {
      setOpenParent(cats.find((c) => c.id === sel.parent_id) ?? null);
    } else if (cats.some((c) => c.parent_id === sel.id)) {
      setOpenParent(sel);
    }
  }, [selectedId, cats]);

  const parents = cats.filter((c) => (c.kind === kind || c.kind === 'both') && c.parent_id === null);
  const subs = openParent ? cats.filter((c) => c.parent_id === openParent.id) : [];

  function tapParent(c: Category) {
    const hasSubs = cats.some((x) => x.parent_id === c.id);
    if (hasSubs) {
      animateLayout();
      setOpenParent(openParent?.id === c.id ? null : c);
    } else {
      onPick(c.id);
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <View style={styles.chips}>
        {parents.map((c) => (
          <View key={c.id} style={[styles.ring, openParent?.id === c.id && styles.open]}>
            <Chip label={c.name} selected={selectedId === c.id} onPress={() => tapParent(c)} />
          </View>
        ))}
      </View>

      {openParent ? (
        <FadeIn style={styles.sub}>
          <Text style={styles.subTitle}>{openParent.name}</Text>
          <View style={styles.chips}>
            {subs.map((s) => (
              <Chip
                key={s.id} label={s.name} selected={selectedId === s.id}
                onPress={() => onPick(s.id)}
              />
            ))}
          </View>
        </FadeIn>
      ) : null}

    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  // Wraps a chip so an opened group can be outlined (not filled) without moving the layout.
  ring: { borderWidth: 2, borderColor: 'transparent', borderRadius: 22 },
  open: { borderColor: C.text },
  sub: { backgroundColor: C.tint, borderRadius: 12, padding: 12, gap: 8 },
  subTitle: { fontSize: 13, fontWeight: '600', color: C.muted },
  link: { color: C.link, fontSize: 16 },
  newRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: { flex: 1, backgroundColor: C.fill, borderRadius: 12, padding: 12, fontSize: 16 },
});
