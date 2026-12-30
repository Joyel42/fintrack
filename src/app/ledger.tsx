import { useCallback, useMemo, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Ionicons } from '@expo/vector-icons';
import {
  addLoan, addLoanPayment, deleteLoan, ignoreClosed, listLoans, Loan, setLoanDueDate, setLoanNote,
  settleLoan,
} from '../db/db';
import { toDateStr } from '../analytics';
import { DateField } from '../components/DateField';
import { DueBadge } from '../components/DueBadge';
import { LoanOverview } from '../components/LoanOverview';
import { SplitsCard } from '../components/SplitsCard';
import { loanPurpose, splitGroups } from '../split';
import { loanStats, shortDate } from '../loanStats';
import { formatWhen, inr } from '../format';
import { PALETTE } from '../categoryIcons';
import { C, Text, TextInput } from '../theme';
import {
  animateLayout, Button, Card, FadeIn, ListRow, PressableScale, ProgressBar, RADIUS, Segmented,
  SectionTitle, SPACE,
} from '../ui';

const DIRECTIONS = [['lent', 'I lent'], ['borrowed', 'I borrowed']] as const;

export default function Ledger() {
  const db = useSQLiteContext();
  const router = useRouter();
  const [loans, setLoans] = useState<Loan[]>([]);
  const [person, setPerson] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [direction, setDirection] = useState<'lent' | 'borrowed'>('lent');
  const [open, setOpen] = useState<number | null>(null);
  const [repay, setRepay] = useState('');
  const [purpose, setPurpose] = useState('');
  const [promised, setPromised] = useState<string | null>(null);
  const today = toDateStr(new Date());

  const load = useCallback(async () => {
    setLoans(await listLoans(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load().catch(ignoreClosed);
    }, [load]),
  );

  const owedToMe = loans.filter((l) => l.direction === 'lent').reduce((s, l) => s + l.outstanding, 0);
  const iOwe = loans.filter((l) => l.direction === 'borrowed').reduce((s, l) => s + l.outstanding, 0);

  const splits = useMemo(() => splitGroups(loans), [loans]);
  const stats = useMemo(() => loanStats(loans, today), [loans, today]);

  // Net per person across all their open loans (positive = they owe you).
  const people = useMemo(() => {
    const map = new Map<string, number>();
    loans.forEach((l) => {
      const sign = l.direction === 'lent' ? 1 : -1;
      map.set(l.person, (map.get(l.person) ?? 0) + sign * l.outstanding);
    });
    return Array.from(map.entries()).filter(([, v]) => v !== 0).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  }, [loans]);

  async function add() {
    const v = Number(amount);
    if (!person.trim() || !(v > 0)) return;
    await addLoan(db, person, direction, v, note, promised);
    setPromised(null);
    setPerson('');
    setAmount('');
    setNote('');
    animateLayout();
    load();
  }

  async function record(l: Loan) {
    const v = Number(repay);
    if (!(v > 0)) return;
    await addLoanPayment(db, l.id, v);
    setRepay('');
    animateLayout();
    load();
  }

  async function settle(l: Loan) {
    await settleLoan(db, l.id);
    animateLayout();
    load();
  }

  function confirmPaid(l: Loan) {
    const lent = l.direction === 'lent';
    Alert.alert(
      lent ? `${l.person} paid you ${inr(l.outstanding)}?` : `You paid ${l.person} ${inr(l.outstanding)}?`,
      `If the money is already in Transactions, open that payment and choose ${lent ? 'They' : 'I'} repaid instead, so the two are linked.`,
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Mark paid', onPress: () => settle(l) }],
    );
  }

  function openPayment(l: Loan) {
    if (!l.origin_key || !l.origin_txn_id) return;
    router.push({
      pathname: '/categorize',
      params: { key: l.origin_key, type: l.origin_type ?? 'debit', txn: String(l.origin_txn_id) },
    });
  }

  function confirmDelete(l: Loan) {
    const effect = l.split_txn_id !== null && l.origin_txn_id !== null
      ? ' Their share is added to yours.' : '';
    Alert.alert('Delete this entry?', `${l.person} · ${inr(l.amount)}.${effect} This can't be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive',
        onPress: async () => {
          await deleteLoan(db, l.id);
          animateLayout();
          setOpen(null);
          load();
        },
      },
    ]);
  }

  const sorted = [...loans].sort((a, b) => Number(a.outstanding === 0) - Number(b.outstanding === 0));

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      <View style={styles.tiles}>
        <FadeIn index={0} style={{ flex: 1 }}>
          <Card style={styles.tile}>
            <Text style={styles.tileLabel}>Owed to you</Text>
            <Text style={[styles.tileValue, { color: C.green }]}>{inr(owedToMe)}</Text>
          </Card>
        </FadeIn>
        <FadeIn index={1} style={{ flex: 1 }}>
          <Card style={styles.tile}>
            <Text style={styles.tileLabel}>You owe</Text>
            <Text style={styles.tileValue}>{inr(iOwe)}</Text>
          </Card>
        </FadeIn>
      </View>

      <FadeIn index={2}>
        <SectionTitle>Overview</SectionTitle>
        <Card><LoanOverview stats={stats} /></Card>
      </FadeIn>

      {people.length > 0 ? (
        <FadeIn index={2}>
          <SectionTitle>By person</SectionTitle>
          <Card>
            {people.map(([name, net], i) => (
              <ListRow
                key={name} title={name} last={i === people.length - 1}
                right={(
                  <Text style={[styles.value, { color: net > 0 ? C.green : C.text }]}>
                    {net > 0 ? `owes you ${inr(net)}` : `you owe ${inr(-net)}`}
                  </Text>
                )}
              />
            ))}
          </Card>
        </FadeIn>
      ) : null}

      {splits.length > 0 ? (
        <FadeIn index={2}>
          <SectionTitle>Splits</SectionTitle>
          <SplitsCard groups={splits} today={today} onSettle={confirmPaid} onOpenPayment={openPayment} />
        </FadeIn>
      ) : null}

      <FadeIn index={3}>
        <SectionTitle>Add</SectionTitle>
        <Card style={styles.form}>
          <Segmented
            options={DIRECTIONS} value={direction}
            onChange={(d) => {
              animateLayout();
              setDirection(d);
            }}
          />
          <View style={styles.row}>
            <TextInput
              style={[styles.input, { flex: 2 }]} placeholder="Person"
              value={person} onChangeText={setPerson}
            />
            <TextInput
              style={[styles.input, { flex: 1 }]} placeholder="₹ amount" keyboardType="decimal-pad"
              value={amount} onChangeText={setAmount}
            />
          </View>
          <TextInput
            style={styles.input} placeholder="What was it for? (optional)" value={note} onChangeText={setNote}
          />
          <DateField label="Pay back by" value={promised} onChange={setPromised} />
          <Button title="Add" onPress={add} />
        </Card>
      </FadeIn>

      <SectionTitle>Entries</SectionTitle>
      {sorted.length === 0 ? <Text style={styles.empty}>Nothing yet.</Text> : null}
      {sorted.length > 0 ? (
        <Card>
          {sorted.map((l, i) => {
            const settled = l.outstanding === 0;
            const isOpen = open === l.id;
            const lent = l.direction === 'lent';
            const reason = loanPurpose(l);
            const verb = l.split_txn_id !== null ? 'Split, their share' : lent ? 'You lent' : 'You borrowed';
            const subtitle =
              `${reason ? `For ${reason}\n` : ''}${verb} ${inr(l.amount)} on ${shortDate(l.created_at)}` +
              `${l.paid > 0 && !settled ? ` · repaid ${inr(l.paid)}` : ''}`;
            return (
              <FadeIn key={l.id} index={i}>
                <ListRow
                  icon={l.split_txn_id !== null ? 'people' : lent ? 'arrow-up' : 'arrow-down'}
                  iconColor={l.split_txn_id !== null ? PALETTE.orange : lent ? PALETTE.blue : PALETTE.grey}
                  title={`${l.person}${settled ? '  ✓ settled' : ''}`}
                  subtitle={subtitle}
                  last={i === sorted.length - 1 && !isOpen} expanded={isOpen}
                  right={(
                    <Text style={[styles.value, { color: lent ? C.green : C.text }]}>
                      {lent ? '+' : '-'}{inr(settled ? l.amount : l.outstanding)}
                    </Text>
                  )}
                  onPress={() => {
                    animateLayout();
                    setOpen(isOpen ? null : l.id);
                    setRepay('');
                    setPurpose(l.note ?? '');
                  }}
                >
                  <DueBadge due={l.due_date} today={today} outstanding={l.outstanding} />
                  {l.paid > 0 && !settled ? (
                    <View style={styles.progress}>
                      <ProgressBar pct={l.paid / l.amount} color={C.green} height={6} />
                    </View>
                  ) : null}
                </ListRow>
                {isOpen ? (
                  <View style={[styles.panel, i < sorted.length - 1 && styles.panelLine]}>
                    {l.origin_key && l.origin_at ? (
                      <PressableScale onPress={() => openPayment(l)} label="View the original payment">
                        <View style={styles.origin}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.originTitle}>View payment</Text>
                            <Text style={styles.originText}>
                              {[l.origin_name, inr(l.origin_amount ?? l.amount), formatWhen(l.origin_at)]
                                .filter(Boolean).join(' · ')}
                            </Text>
                          </View>
                          <Ionicons name="chevron-forward" size={18} color={C.faint as string} />
                        </View>
                      </PressableScale>
                    ) : <Text style={styles.originText}>Added by hand, so there is no payment to open.</Text>}
                    <View style={[styles.row, { alignItems: 'center' }]}>
                      <TextInput
                        style={[styles.input, { flex: 1 }]} placeholder="What was it for?"
                        value={purpose} onChangeText={setPurpose}
                      />
                      {purpose.trim() !== (l.note ?? '') ? (
                        <Button
                          title="Save" variant="secondary"
                          onPress={async () => {
                            await setLoanNote(db, l.id, purpose);
                            animateLayout();
                            load();
                          }}
                        />
                      ) : null}
                    </View>
                    {!settled ? (
                      <>
                        <DateField
                          label="Pay back by" value={l.due_date}
                          onChange={async (d) => {
                            await setLoanDueDate(db, l.id, d);
                            load();
                          }}
                        />
                        <View style={[styles.row, { alignItems: 'center' }]}>
                          <TextInput
                            style={[styles.input, { flex: 1 }]} placeholder="Part repayment ₹"
                            keyboardType="decimal-pad" value={repay} onChangeText={setRepay}
                          />
                          <Button title="Record" variant="secondary" onPress={() => record(l)} />
                        </View>
                        <Button title={`Mark ${inr(l.outstanding)} as paid`} onPress={() => confirmPaid(l)} />
                      </>
                    ) : null}
                    <PressableScale label="Delete entry" onPress={() => confirmDelete(l)}>
                      <Text style={styles.delete}>Delete entry</Text>
                    </PressableScale>
                  </View>
                ) : null}
              </FadeIn>
            );
          })}
        </Card>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: SPACE.lg, paddingBottom: 40 },
  tiles: { flexDirection: 'row', gap: SPACE.md },
  tile: { padding: SPACE.lg },
  tileLabel: { color: C.muted, fontSize: 13 },
  tileValue: { fontSize: 26, fontWeight: '700', marginTop: SPACE.xs },
  value: { fontSize: 15, fontWeight: '600', marginLeft: SPACE.sm },
  form: { padding: SPACE.lg, gap: SPACE.md },
  row: { flexDirection: 'row', gap: SPACE.sm },
  input: {
    backgroundColor: C.tint, borderRadius: RADIUS.md, padding: SPACE.md, fontSize: 16,
  },
  progress: { marginTop: SPACE.sm },
  panel: { padding: SPACE.lg, gap: SPACE.md, backgroundColor: C.card },
  panelLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  origin: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.sm,
    backgroundColor: C.tint, borderRadius: RADIUS.md, padding: SPACE.md,
  },
  originTitle: { fontSize: 16, color: C.link },
  originText: { fontSize: 13, color: C.muted },
  delete: { color: C.red, fontSize: 15, textAlign: 'center', paddingVertical: SPACE.md },
  empty: { color: C.muted, marginLeft: SPACE.lg },
});
