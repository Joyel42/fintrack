import { StyleSheet, View } from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { toDateStr } from '../analytics';
import { C, Text } from '../theme';
import { PressableScale } from '../ui';

// An optional date: "Add a date" until one is set, then a date picker with a Clear link.
export function DateField(
  { label, value, onChange }: {
    label: string; value: string | null; onChange: (date: string | null) => void;
  },
) {
  if (value === null) {
    const inAWeek = new Date();
    inAWeek.setDate(inAWeek.getDate() + 7);
    return (
      <PressableScale label={`Add ${label}`} onPress={() => onChange(toDateStr(inAWeek))}>
        <View style={styles.add}>
          <Text style={styles.addText}>+ {label} (optional)</Text>
        </View>
      </PressableScale>
    );
  }
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <DateTimePicker
        mode="date" display="compact" value={new Date(`${value}T12:00:00`)}
        onChange={(_, d) => {
          if (d) onChange(toDateStr(d));
        }}
      />
      <PressableScale label={`Clear ${label}`} onPress={() => onChange(null)}>
        <Text style={styles.clear}>Clear</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  add: { paddingVertical: 10 },
  addText: { color: C.link, fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { color: C.muted, fontSize: 15 },
  clear: { color: C.red, fontSize: 15, marginLeft: 4 },
});
