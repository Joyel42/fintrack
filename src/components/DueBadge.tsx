import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dueLabel } from '../loanStats';
import { C, Text } from '../theme';
import { SPACE } from '../ui';

const TONES = {
  normal: { bg: C.tint, fg: C.text2 },
  soon: { bg: C.amberBg, fg: C.amber },
  overdue: { bg: C.redBg, fg: C.red },
} as const;

// When an entry is due, as a small pill inside its row: grey, amber when it is close, red
// when it is late. Nothing without a date or once it is settled.
export function DueBadge({ due, today, outstanding }: {
  due: string | null; today: string; outstanding: number;
}) {
  const label = outstanding > 0 ? dueLabel(due, today) : null;
  if (!label) return null;
  const tone = TONES[label.tone];
  return (
    <View style={[styles.pill, { backgroundColor: tone.bg }]}>
      <Ionicons name={label.tone === 'overdue' ? 'alert-circle' : 'calendar'} size={13} color={tone.fg as string} />
      <Text style={[styles.text, { color: tone.fg }]}>{label.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5,
    borderRadius: 10, paddingHorizontal: SPACE.sm, paddingVertical: 4, marginTop: 6,
  },
  text: { flexShrink: 1, fontSize: 13, fontWeight: '600' },
});
