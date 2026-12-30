import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Loan } from '../db/db';
import { PALETTE } from '../categoryIcons';
import { inr } from '../format';
import { shortDate } from '../loanStats';
import { loanPurpose, SplitGroup } from '../split';
import { C, Text } from '../theme';
import { DueBadge } from './DueBadge';
import { animateLayout, Button, Card, ListRow, ProgressBar, SPACE } from '../ui';

// Payments you split, one row each: who has paid you back and what is left. Tap for the
// people, and for the payment itself.
export function SplitsCard({ groups, today, onSettle, onOpenPayment }: {
  groups: SplitGroup<Loan>[]; today: string; onSettle: (l: Loan) => void; onOpenPayment: (l: Loan) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Card>
      {groups.map((g, i) => {
        const first = g.entries[0];
        const isOpen = open === g.txnId;
        // The earliest date among the people who still owe you.
        const due = g.entries.filter((l) => l.outstanding > 0 && l.due_date).map((l) => l.due_date!).sort()[0];
        const last = i === groups.length - 1;
        const progress = g.left === 0
          ? 'all paid back' : `${g.paidCount} of ${g.entries.length} paid · ${inr(g.left)} left`;
        return (
          <View key={g.txnId}>
            <ListRow
              icon="people" iconColor={PALETTE.orange}
              title={loanPurpose(first) ?? first.origin_name ?? 'Split payment'}
              subtitle={`${shortDate(first.created_at)} · ${progress}`}
              last={last || isOpen} expanded={isOpen}
              right={<Text style={styles.value}>{inr(first.origin_amount ?? g.owed)}</Text>}
              onPress={() => {
                animateLayout();
                setOpen(isOpen ? null : g.txnId);
              }}
            >
              <DueBadge due={due ?? null} today={today} outstanding={g.left} />
            </ListRow>
            {isOpen ? (
              <View style={styles.panel}>
                <ProgressBar pct={g.owed > 0 ? (g.owed - g.left) / g.owed : 0} color={C.green} height={6} />
                {g.entries.map((l) => (
                  <View key={l.id} style={styles.person}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.name}>{l.person}</Text>
                      <Text style={styles.hint}>
                        {l.outstanding === 0
                          ? `Paid ${inr(l.amount)}`
                          : `Owes ${inr(l.outstanding)}${l.paid > 0 ? ` of ${inr(l.amount)}` : ''}`}
                      </Text>
                    </View>
                    {l.outstanding > 0 ? (
                      <Button
                        title="Mark paid" variant="secondary" style={styles.small} onPress={() => onSettle(l)}
                      />
                    ) : <Text style={styles.done}>✓</Text>}
                  </View>
                ))}
                {first.origin_amount !== null ? (
                  <Text style={styles.hint}>
                    Your share: {inr(Math.max(0, Math.round((first.origin_amount - g.owed) * 100) / 100))}
                  </Text>
                ) : null}
                {first.origin_key ? (
                  <Button title="View payment" variant="secondary" onPress={() => onOpenPayment(first)} />
                ) : null}
              </View>
            ) : null}
          </View>
        );
      })}
    </Card>
  );
}

const styles = StyleSheet.create({
  value: { fontSize: 15, fontWeight: '600', marginLeft: SPACE.sm, color: C.text },
  panel: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.lg, gap: SPACE.md, backgroundColor: C.card },
  person: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  name: { fontSize: 16, color: C.text },
  hint: { fontSize: 13, color: C.muted },
  small: { paddingVertical: 8, paddingHorizontal: 14 },
  done: { fontSize: 17, fontWeight: '700', color: C.green },
});
