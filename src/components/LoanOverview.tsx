import { StyleSheet, View } from 'react-native';
import { inr } from '../format';
import { LoanStats, shortDate } from '../loanStats';
import { C, Text } from '../theme';
import { ProgressBar, SPACE } from '../ui';

function Row({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={[styles.value, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

// Lent out / returned / still owed (and the same for borrowed), overdue and the next
// promised date. Used on the Lend & borrow screen and as an Insights card.
export function LoanOverview({ stats }: { stats: LoanStats }) {
  const { lent, borrowed, nextDue } = stats;
  if (lent.entries === 0 && borrowed.entries === 0) {
    return <Text style={styles.empty}>Nothing lent or borrowed yet.</Text>;
  }
  return (
    <View style={styles.box}>
      {lent.entries > 0 ? (
        <View style={styles.group}>
          <Text style={styles.heading}>Lent</Text>
          <Row label="Given" value={inr(lent.total)} />
          <Row label="Returned" value={inr(lent.returned)} color={C.green as string} />
          <Row label="Still owed to you" value={inr(lent.outstanding)} />
          <ProgressBar pct={lent.total > 0 ? lent.returned / lent.total : 0} color={C.green} height={6} />
        </View>
      ) : null}
      {borrowed.entries > 0 ? (
        <View style={styles.group}>
          <Text style={styles.heading}>Borrowed</Text>
          <Row label="Taken" value={inr(borrowed.total)} />
          <Row label="Repaid" value={inr(borrowed.returned)} color={C.green as string} />
          <Row label="You still owe" value={inr(borrowed.outstanding)} />
          <ProgressBar
            pct={borrowed.total > 0 ? borrowed.returned / borrowed.total : 0} color={C.green} height={6}
          />
        </View>
      ) : null}
      {lent.overdue + borrowed.overdue > 0 ? (
        <Text style={styles.overdue}>
          {lent.overdue > 0
            ? `${lent.overdue} overdue to you · ${inr(lent.overdueAmount)}`
            : ''}
          {lent.overdue > 0 && borrowed.overdue > 0 ? '   ' : ''}
          {borrowed.overdue > 0
            ? `${borrowed.overdue} overdue from you · ${inr(borrowed.overdueAmount)}`
            : ''}
        </Text>
      ) : null}
      {nextDue ? (
        <Text style={styles.next}>
          Next promised: {nextDue.person} · {shortDate(nextDue.due)} · {inr(nextDue.amount)}
          {nextDue.direction === 'borrowed' ? ' (you owe)' : ''}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: SPACE.lg, gap: SPACE.md },
  group: { gap: 6 },
  heading: { fontSize: 13, fontWeight: '600', color: C.muted, textTransform: 'uppercase' },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  label: { fontSize: 15, color: C.text },
  value: { fontSize: 15, fontWeight: '600', color: C.text },
  overdue: { fontSize: 14, fontWeight: '600', color: C.red },
  next: { fontSize: 13, color: C.muted },
  empty: { color: C.muted, fontSize: 14, padding: SPACE.lg },
});
