import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { toDateStr } from '../analytics';
import { daysAway, dueChoices, shortDate } from '../loanStats';
import { C, Text } from '../theme';
import { animateLayout, Chip, PressableScale, RADIUS, SPACE } from '../ui';

// An optional due date. Without one: quick choices and "Pick date". With one: a single row
// showing it; tap the row for the calendar, or the cross to remove the date.
export function DateField(
  { label, value, onChange }: {
    label: string; value: string | null; onChange: (date: string | null) => void;
  },
) {
  const [picking, setPicking] = useState(false);
  const today = toDateStr(new Date());
  const choices = dueChoices(today);

  function set(date: string | null, openCalendar: boolean) {
    animateLayout();
    setPicking(openCalendar);
    onChange(date);
  }

  if (value === null) {
    return (
      <View style={styles.box}>
        <Text style={styles.label}>{label} (optional)</Text>
        <View style={styles.chips}>
          {choices.map((c) => <Chip key={c.label} label={c.label} onPress={() => set(c.date, false)} />)}
          <Chip label="Pick date" onPress={() => set(choices[0].date, true)} />
        </View>
      </View>
    );
  }

  return (
    <View style={styles.panel}>
      <View style={styles.row}>
        <PressableScale
          style={styles.main} label={`${label} ${shortDate(value)}, ${daysAway(value, today)}. Change date`}
          onPress={() => { animateLayout(); setPicking(!picking); }}
        >
          <Ionicons name="calendar" size={20} color={C.link as string} />
          <View style={styles.texts}>
            <Text style={styles.label}>{label}</Text>
            <Text style={styles.date}>
              {shortDate(value)}<Text style={styles.away}>{`  ${daysAway(value, today)}`}</Text>
            </Text>
          </View>
          <Ionicons name={picking ? 'chevron-up' : 'chevron-down'} size={18} color={C.muted as string} />
        </PressableScale>
        <PressableScale style={styles.clear} label={`Remove ${label} date`} onPress={() => set(null, false)}>
          <Ionicons name="close-circle" size={22} color={C.muted as string} />
        </PressableScale>
      </View>
      {picking ? (
        <DateTimePicker
          mode="date" display={Platform.OS === 'ios' ? 'inline' : 'default'}
          value={new Date(`${value}T12:00:00`)}
          onValueChange={(_, d) => {
            // Android shows a dialog that closes itself; the iOS calendar stays open.
            if (Platform.OS !== 'ios') setPicking(false);
            onChange(toDateStr(d));
          }}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: SPACE.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  label: { fontSize: 13, color: C.muted },
  panel: { backgroundColor: C.tint, borderRadius: RADIUS.md, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center' },
  main: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md,
    paddingVertical: 10, paddingLeft: SPACE.md,
  },
  texts: { flex: 1, gap: 2 },
  date: { fontSize: 16, fontWeight: '600', color: C.text },
  away: { fontSize: 13, fontWeight: '400', color: C.muted },
  clear: { padding: SPACE.md },
});
