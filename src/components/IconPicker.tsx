import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ICON_CHOICES } from '../categoryIcons';
import { C, Text } from '../theme';

// A grid of category icons. An icon another category already uses is greyed out and can't
// be picked, so every category keeps its own.
export function IconPicker(
  { value, takenBy, onChange }: {
    value: string | null;
    takenBy: ReadonlyMap<string, string>; // icon -> name of the category using it
    onChange: (icon: string) => void;
  },
) {
  return (
    <View>
      <View style={styles.grid}>
        {ICON_CHOICES.map(({ icon, color }) => {
          const owner = takenBy.get(icon);
          const selected = value === icon;
          const taken = owner !== undefined && !selected;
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
        })}
      </View>
      <Text style={styles.hint}>Greyed-out icons are already used by another category.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    borderWidth: 2, borderColor: 'transparent', backgroundColor: C.fill,
  },
  taken: { opacity: 0.25 },
  hint: { fontSize: 12, color: C.muted, marginTop: 8 },
});
