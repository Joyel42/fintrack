import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { IconChoice, orderIconChoices } from '../categoryIcons';
import { C, Text } from '../theme';
import { animateLayout } from '../ui';

// How many free icons show before "Show all". Two rows on a phone-width sheet.
const FIRST = 11;

// Category icons: the current one first, then the free ones (a short list until you ask
// for all), and the icons other categories already use folded away in their own section.
// A used icon can't be picked, so every category keeps its own.
export function IconPicker(
  { value, pinned, takenBy, onChange }: {
    value: string | null;
    pinned: string | null; // the category's saved icon, shown first
    takenBy: ReadonlyMap<string, string>; // icon -> name of the category using it
    onChange: (icon: string) => void;
  },
) {
  const [allFree, setAllFree] = useState(false);
  const [showUsed, setShowUsed] = useState(false);
  // Ordered by the saved icon, not the one being tried, so tapping doesn't make the grid jump.
  const order = useMemo(() => orderIconChoices(pinned, takenBy), [pinned, takenBy]);
  const choices = [...(order.current ? [order.current] : []), ...order.free];
  const visible = allFree ? choices : choices.slice(0, FIRST + (order.current ? 1 : 0));
  const hidden = choices.length - visible.length;

  const cell = ({ icon, color }: IconChoice, owner?: string) => {
    const selected = value === icon;
    const taken = owner !== undefined;
    const name = icon.replace(/-/g, ' ');
    return (
      <Pressable
        key={icon} disabled={taken} onPress={() => onChange(icon)}
        accessibilityRole="button"
        accessibilityLabel={taken ? `${name}, used by ${owner}` : name}
        accessibilityState={{ selected, disabled: taken }}
        style={[
          styles.cell, selected && { borderColor: color, backgroundColor: `${color}22` },
          taken && styles.taken,
        ]}
      >
        <Ionicons name={icon} size={20} color={color} />
      </Pressable>
    );
  };

  const toggle = (set: (f: (v: boolean) => boolean) => void) => {
    animateLayout();
    set((v) => !v);
  };

  return (
    <View>
      <View style={styles.grid}>
        {visible.map((c) => cell(c))}
        {hidden > 0 ? (
          <Pressable
            onPress={() => toggle(setAllFree)} style={[styles.cell, styles.more]}
            accessibilityRole="button" accessibilityLabel={`Show ${hidden} more icons`}
          >
            <Text style={styles.moreText}>{`+${hidden}`}</Text>
          </Pressable>
        ) : null}
      </View>
      {allFree && choices.length > FIRST + 1 ? (
        <Pressable onPress={() => toggle(setAllFree)} accessibilityRole="button" style={styles.toggle}>
          <Text style={styles.toggleText}>Show fewer</Text>
          <Ionicons name="chevron-up" size={14} color={C.link as string} />
        </Pressable>
      ) : null}

      {order.used.length ? (
        <>
          <Pressable
            onPress={() => toggle(setShowUsed)} accessibilityRole="button" style={styles.toggle}
            accessibilityState={{ expanded: showUsed }}
          >
            <Text style={styles.toggleText}>
              {`${showUsed ? 'Hide' : 'Show'} ${order.used.length} used by other categories`}
            </Text>
            <Ionicons name={showUsed ? 'chevron-up' : 'chevron-down'} size={14} color={C.link as string} />
          </Pressable>
          {showUsed ? (
            <>
              <View style={styles.grid}>{order.used.map((c) => cell(c, takenBy.get(c.icon)))}</View>
              <Text style={styles.hint}>Each icon belongs to one category. Change the other category to free it.</Text>
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'transparent', backgroundColor: C.fill,
  },
  more: { backgroundColor: C.accentBg },
  moreText: { color: C.link, fontSize: 13, fontWeight: '700' },
  taken: { opacity: 0.3 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 10, alignSelf: 'flex-start' },
  toggleText: { fontSize: 14, color: C.link, fontWeight: '600' },
  hint: { fontSize: 12, color: C.muted, marginTop: 8 },
});
