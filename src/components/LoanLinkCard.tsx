import { useEffect, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { linkTxnToLoan, listOpenLoans, Loan, Txn, unlinkTxnFromLoan } from '../db/db';
import { inr } from '../format';
import { C, Text, TextInput } from '../theme';
import { Button, ListRow, RADIUS, SPACE } from '../ui';
import { DateField } from './DateField';

// On a transaction: mark it as money you lent or borrowed, or as a repayment. Marked
// transactions are not counted as spending or income. Undo puts it back.
type Mode = 'new' | 'payment' | null;

export function LoanLinkCard({ txn, onChanged }: { txn: Txn; onChanged: () => void }) {
  const db = useSQLiteContext();
  const [mode, setMode] = useState<Mode>(null);
  const [person, setPerson] = useState(txn.merchant_name ?? '');
  const [note, setNote] = useState('');
  const [promised, setPromised] = useState<string | null>(null);
  const [open, setOpen] = useState<Loan[]>([]);
  const [error, setError] = useState('');

  const debit = txn.type === 'debit';
  // A debit is either money lent out or a repayment of something you borrowed; a credit is
  // either something you borrowed or a repayment of something you lent.
  const newDirection: 'lent' | 'borrowed' = debit ? 'lent' : 'borrowed';
  const payDirection: 'lent' | 'borrowed' = debit ? 'borrowed' : 'lent';

  useEffect(() => {
    if (mode === 'payment') listOpenLoans(db, payDirection).then(setOpen).catch(() => {});
  }, [db, mode, payDirection]);

  async function finish(result: Awaited<ReturnType<typeof linkTxnToLoan>>) {
    if (result === 'ok') {
      setMode(null);
      setError('');
      onChanged();
      return;
    }
    setError(
      result === 'too-much'
        ? 'That is more than what is still owed on this entry.'
        : result === 'wrong-direction'
          ? 'This payment goes the other way for that entry.'
          : result === 'bad-input'
            ? 'Type the person\'s name first.'
            : 'Could not save. Try again.',
    );
  }

  function undo() {
    Alert.alert('Undo?', 'This goes back to being a normal payment and counts again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Undo',
        style: 'destructive',
        onPress: async () => {
          const r = await unlinkTxnFromLoan(db, txn.id);
          if (r === 'has-payments') {
            Alert.alert(
              'Repayments recorded',
              'Remove the repayments on this entry first (or delete the entry in Lend & borrow).',
            );
            return;
          }
          onChanged();
        },
      },
    ]);
  }

  if (txn.loan_id !== null) {
    const repayment = txn.loan_payment_id !== null;
    const lentEntry = txn.loan_direction === 'lent';
    const text = repayment
      ? lentEntry ? `Repayment received from ${txn.loan_person}` : `Repayment paid to ${txn.loan_person}`
      : lentEntry ? `Lent to ${txn.loan_person}` : `Borrowed from ${txn.loan_person}`;
    return (
      <View style={styles.box}>
        <Text style={styles.status}>{text}</Text>
        <Text style={styles.hint}>Not counted as spending or income. Details are in Manage → Lend & borrow.</Text>
        <Button title="Undo" variant="secondary" onPress={undo} />
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <Button
            title={debit ? 'I lent this' : 'I borrowed this'}
            variant={mode === 'new' ? 'primary' : 'secondary'} style={styles.choice}
            onPress={() => { setMode(mode === 'new' ? null : 'new'); setError(''); }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Button
            title={debit ? 'I repaid' : 'They repaid'}
            variant={mode === 'payment' ? 'primary' : 'secondary'} style={styles.choice}
            onPress={() => { setMode(mode === 'payment' ? null : 'payment'); setError(''); }}
          />
        </View>
      </View>

      {mode === 'new' ? (
        <View style={styles.panel}>
          <TextInput
            style={styles.input} value={person} onChangeText={setPerson}
            placeholder={debit ? 'Lent to (name)' : 'Borrowed from (name)'}
          />
          <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Note (optional)" />
          <DateField label="Promised by" value={promised} onChange={setPromised} />
          <Button
            title={debit ? `Mark ${inr(txn.amount)} as lent` : `Mark ${inr(txn.amount)} as borrowed`}
            onPress={async () => finish(await linkTxnToLoan(db, txn.id, {
              kind: 'new', direction: newDirection, person, dueDate: promised, note,
            }))}
          />
        </View>
      ) : null}

      {mode === 'payment' ? (
        <View style={styles.panel}>
          {open.length === 0 ? (
            <Text style={styles.hint}>
              No open {payDirection === 'lent' ? 'lent' : 'borrowed'} entries. Add one in Manage → Lend &
              borrow first.
            </Text>
          ) : (
            <>
              <Text style={styles.hint}>Which entry is this {inr(txn.amount)} for?</Text>
              <View style={styles.list}>
                {open.map((l, i) => (
                  <ListRow
                    key={l.id} title={l.person} last={i === open.length - 1}
                    subtitle={`${inr(l.outstanding)} still ${payDirection === 'lent' ? 'owed to you' : 'owed by you'}`}
                    onPress={async () => finish(await linkTxnToLoan(db, txn.id, { kind: 'payment', loanId: l.id }))}
                  />
                ))}
              </View>
            </>
          )}
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { padding: SPACE.lg, gap: SPACE.md },
  row: { flexDirection: 'row', gap: SPACE.sm, alignItems: 'stretch' },
  choice: { flex: 1, justifyContent: 'center' },
  panel: { gap: SPACE.sm },
  input: { backgroundColor: C.tint, borderRadius: RADIUS.md, padding: SPACE.md, fontSize: 16 },
  list: { borderRadius: RADIUS.md, overflow: 'hidden' },
  status: { fontSize: 17, fontWeight: '600' },
  hint: { fontSize: 13, color: C.muted },
  error: { fontSize: 13, color: C.red },
});
