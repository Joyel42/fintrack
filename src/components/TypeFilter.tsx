import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { inr } from '../format';
import { C, Text } from '../theme';
import { PressableScale, RADIUS, SPACE } from '../ui';

export type TypeFilterValue = 'all' | 'debit' | 'credit';

export function matchesType(type: 'debit' | 'credit', filter: TypeFilterValue): boolean {
  return filter === 'all' || type === filter;
}

// Two tiles that are also the filter: money out and money in, each with its total for what
// is listed. Tap one to see only those; tap it again to see everything. Neither selected = all.
export function TypeFilter(
  { value, onChange, spent, income }: {
    value: TypeFilterValue; onChange: (v: TypeFilterValue) => void; spent: number; income: number;
  },
) {
  return (
    <View style={styles.row}>
      <Tile
        label="Spent" amount={spent} icon="arrow-up" tint={C.text} selected={value === 'debit'}
        onPress={() => onChange(value === 'debit' ? 'all' : 'debit')}
      />
      <Tile
        label="Received" amount={income} icon="arrow-down" tint={C.green} selected={value === 'credit'}
        onPress={() => onChange(value === 'credit' ? 'all' : 'credit')}
      />
    </View>
  );
}

function Tile(
  { label, amount, icon, tint, selected, onPress }: {
    label: string; amount: number; icon: 'arrow-up' | 'arrow-down'; tint: typeof C.text;
    selected: boolean; onPress: () => void;
  },
) {
  return (
    <PressableScale
      onPress={onPress} selected={selected} style={[styles.tile, selected && styles.tileOn]}
      label={`${label} ${inr(amount)}. ${selected ? 'Showing only these. Tap to show all.' : 'Tap to show only these.'}`}
    >
      <View style={styles.head}>
        <View style={[styles.icon, selected && { backgroundColor: C.accentBg }]}>
          <Ionicons name={icon} size={14} color={(selected ? C.link : C.muted) as string} />
        </View>
        <Text style={styles.label}>{label}</Text>
        {selected ? <Ionicons name="checkmark-circle" size={16} color={C.link as string} /> : null}
      </View>
      <Text style={[styles.amount, { color: tint }]} numberOfLines={1} adjustsFontSizeToFit>
        {inr(amount)}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: SPACE.sm },
  tile: {
    flex: 1, backgroundColor: C.card, borderRadius: RADIUS.lg, padding: SPACE.md, gap: 6,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, minHeight: 64,
  },
  tileOn: { borderWidth: 2, borderColor: C.link },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  icon: { width: 22, height: 22, borderRadius: 11, backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' },
  label: { fontSize: 13, color: C.muted, flex: 1 },
  amount: { fontSize: 20, fontWeight: '700' },
});
