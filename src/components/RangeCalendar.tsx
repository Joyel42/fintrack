import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { monthGrid, shiftMonth, tapRange } from '../calendar';
import { C, Text } from '../theme';
import { SPACE } from '../ui';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

interface Props {
  from: string; // YYYY-MM-DD
  to: string;
  today: string;
  onChange: (from: string, to: string) => void;
  onComplete?: () => void; // the second day was tapped, so the range is final
}

// A month grid where you tap a start day and then an end day. The days between are shaded.
export function RangeCalendar({ from, to, today, onChange, onComplete }: Props) {
  const [view, setView] = useState({ year: Number(from.slice(0, 4)), month: Number(from.slice(5, 7)) - 1 });
  const [picking, setPicking] = useState(false);
  // Tapping the month name swaps the days for a grid of months, with the year's own arrows.
  const [jump, setJump] = useState<number | null>(null);
  const weeks = monthGrid(view.year, view.month);
  // Nothing has happened after today, so later days and months can't be picked.
  const nowYear = Number(today.slice(0, 4));
  const nowMonth = Number(today.slice(5, 7)) - 1;
  const monthIsLatest = view.year > nowYear || (view.year === nowYear && view.month >= nowMonth);

  // Follow the range when it changes from outside, for example when a preset chip is tapped.
  useEffect(() => {
    if (!picking) setView({ year: Number(from.slice(0, 4)), month: Number(from.slice(5, 7)) - 1 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from]);

  function tap(day: string) {
    const next = tapRange(from, to, picking, day);
    setPicking(next.picking);
    onChange(next.from, next.to);
    if (!next.picking) onComplete?.();
  }

  const step = (by: number) => (jump === null
    ? setView(shiftMonth(view.year, view.month, by))
    : setJump(jump + by));

  const nextBlocked = jump === null ? monthIsLatest : jump >= nowYear;

  return (
    <View>
      <View style={styles.head}>
        <Pressable
          hitSlop={10} accessibilityRole="button" accessibilityLabel={jump === null ? 'Previous month' : 'Previous year'}
          onPress={() => step(-1)}
        >
          <Ionicons name="chevron-back" size={22} color={C.link as string} />
        </Pressable>
        <Pressable
          onPress={() => setJump(jump === null ? view.year : null)} hitSlop={8} accessibilityRole="button"
          accessibilityLabel={`${MONTHS[view.month]} ${view.year}, choose month and year`}
          style={styles.titleBtn}
        >
          <Text style={styles.month}>{jump === null ? `${MONTHS[view.month]} ${view.year}` : jump}</Text>
          <Ionicons name={jump === null ? 'chevron-down' : 'chevron-up'} size={14} color={C.link as string} />
        </Pressable>
        <Pressable
          hitSlop={10} accessibilityRole="button" accessibilityLabel={jump === null ? 'Next month' : 'Next year'}
          onPress={() => step(1)} disabled={nextBlocked}
        >
          <Ionicons name="chevron-forward" size={22} color={(nextBlocked ? C.faint : C.link) as string} />
        </Pressable>
      </View>

      {jump !== null ? (
        <View style={styles.months}>
          {SHORT.map((m, i) => {
            const on = jump === view.year && i === view.month;
            const future = jump > nowYear || (jump === nowYear && i > nowMonth);
            return (
              <Pressable
                key={m} style={styles.monthCell} accessibilityRole="button" disabled={future}
                accessibilityLabel={`${MONTHS[i]} ${jump}`}
                onPress={() => { setView({ year: jump, month: i }); setJump(null); }}
              >
                <View style={[styles.monthPill, on && styles.end, future && styles.future]}>
                  <Text style={[styles.dayText, on && styles.endText]}>{m}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ) : (
      <View>

      <View style={styles.week}>
        {WEEKDAYS.map((w, i) => <Text key={i} style={styles.weekday}>{w}</Text>)}
      </View>

      {weeks.map((week, wi) => (
        <View key={wi} style={styles.week}>
          {week.map((day, di) => {
            if (!day) return <View key={di} style={styles.cell} />;
            const future = day > today;
            const end = day === from || day === to;
            const inside = day > from && day < to;
            return (
              <Pressable
                key={day} style={styles.cell} onPress={() => tap(day)} accessibilityRole="button" disabled={future}
                accessibilityLabel={`${Number(day.slice(8))} ${MONTHS[view.month]}${end ? ', selected' : ''}`}
              >
                <View
                  style={[
                    styles.day,
                    inside && styles.inside,
                    end && styles.end,
                    day === today && !end && styles.today,
                    future && styles.future,
                  ]}
                >
                  <Text style={[styles.dayText, end && styles.endText]}>{Number(day.slice(8))}</Text>
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
      <Text style={styles.hint}>
        {picking ? 'Now tap the last day' : 'Tap a first day, then a last day'}
      </Text>
      </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACE.sm },
  titleBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  month: { fontSize: 16, fontWeight: '600' },
  months: { flexDirection: 'row', flexWrap: 'wrap' },
  monthCell: { width: '25%', height: 52, alignItems: 'center', justifyContent: 'center' },
  monthPill: { minWidth: 56, height: 36, borderRadius: 18, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', color: C.muted, fontSize: 12, paddingVertical: 4 },
  cell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 15 },
  inside: { backgroundColor: C.accentBg, borderRadius: 8 },
  end: { backgroundColor: C.link },
  endText: { color: C.onAccent, fontWeight: '600' },
  today: { borderWidth: 1, borderColor: C.link },
  future: { opacity: 0.3 },
  hint: { color: C.muted, fontSize: 12, textAlign: 'center', marginTop: SPACE.xs },
});
