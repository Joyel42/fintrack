import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { DateRange, Preset, toDateStr } from '../analytics';
import { toLocalIso } from '../filters';
import { Text, C } from '../theme';
import { animateLayout, Card, Chip, PressableScale, SPACE } from '../ui';
import { RangeCalendar } from './RangeCalendar';

interface Props {
  // Quick links shown as chips. "custom" is ignored: tapping days on the calendar is custom.
  options: ReadonlyArray<readonly [Preset, string]>;
  value: Preset;
  onChange: (p: Preset) => void;
  // The range being shown on the calendar: the preset's dates, or the picked ones.
  range: DateRange;
  onCustomChange: (r: DateRange) => void;
  // Also pick a time of day for each end. Then range.from / range.to are local date-times.
  time?: boolean;
  // When given, show only this one-line summary (for example "Dec · 1 – 31 Dec"); tapping it
  // opens the preset chips and the calendar together in one panel.
  summary?: string;
}

const dayOf = (s: string) => s.slice(0, 10);
const timeOf = (s: string, fallback: string) => (s.length > 10 ? s.slice(11, 16) : fallback);
const at = (s: string) => new Date(s.length > 10 ? s : `${s}T12:00:00`);

// One date-range picker for the whole app: preset chips (Today, Week, months, All) and a
// calendar where you tap the first and last day, together. Insights and the Transactions
// filter both use it.
export function DateRangeControl({ options, value, onChange, range, onCustomChange, time = false, summary }: Props) {
  const [open, setOpen] = useState(false);
  const today = toDateStr(new Date());
  const collapsible = summary !== undefined;

  function close() {
    if (collapsible) { animateLayout(); setOpen(false); }
  }

  // Order matters: the parent switches to "custom" first, then stores the dates.
  function setDays(from: string, to: string) {
    onChange('custom');
    onCustomChange(time
      ? { from: `${from}T${timeOf(range.from, '00:00')}:00`, to: `${to}T${timeOf(range.to, '23:59')}:00` }
      : { from, to });
  }

  function setTime(which: 'from' | 'to', d?: Date) {
    if (!d) return;
    onChange('custom');
    onCustomChange({ ...range, [which]: `${dayOf(range[which])}${toLocalIso(d).slice(10)}` });
  }

  const panel = (
    <View style={styles.wrap}>
      <View style={styles.chips}>
        {options.filter(([k]) => k !== 'custom').map(([k, label]) => (
          <Chip
            key={k} label={label} selected={value === k}
            onPress={() => { onChange(k); close(); }}
          />
        ))}
      </View>
      <RangeCalendar from={dayOf(range.from)} to={dayOf(range.to)} today={today} onChange={setDays} onComplete={close} />
      {time && value !== 'all' ? (
        <View style={styles.times}>
          <Text style={styles.label}>From</Text>
          <DateTimePicker mode="time" display="compact" value={at(range.from)} maximumDate={new Date()} onChange={(_, d) => setTime('from', d)} />
          <Text style={styles.label}>To</Text>
          <DateTimePicker mode="time" display="compact" value={at(range.to)} maximumDate={new Date()} onChange={(_, d) => setTime('to', d)} />
        </View>
      ) : null}
    </View>
  );

  if (!collapsible) return panel;
  return (
    <Card style={styles.card}>
      <PressableScale
        onPress={() => { animateLayout(); setOpen(!open); }}
        label={`Date range, ${summary}`}
      >
        <View style={styles.head}>
          <Ionicons name="calendar-outline" size={18} color={C.link as string} />
          <Text style={styles.summary} numberOfLines={1}>{summary}</Text>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted as string} />
        </View>
      </PressableScale>
      {open ? <View style={styles.panel}>{panel}</View> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: SPACE.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  card: { padding: 0, overflow: 'hidden' },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 48, paddingHorizontal: SPACE.lg },
  summary: { flex: 1, fontSize: 16, fontWeight: '600' },
  panel: { padding: SPACE.lg, paddingTop: SPACE.xs },
  times: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  label: { color: C.muted, fontSize: 15 },
});
