import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import { linkTxnToLoan, listLoans, splitTxn, Txn } from '../db/db';
import { inr } from '../format';
import { splitEqually, splitProblem, unassigned } from '../split';
import { C, Text, TextInput } from '../theme';
import { animateLayout, Button, Chip, PressableScale, RADIUS, Segmented, SPACE } from '../ui';
import { DateField } from './DateField';

// Who owes you for a payment you made. One person and not you = the whole amount is lent;
// anything else is a split. Either way the full payment stays in your spending.
interface Row { id: number; name: string; amount: string }

const MODES = [['equal', 'Equal'], ['custom', 'Custom']] as const;
const SUGGESTIONS = 6;

export function SplitForm({ txn, onDone }: { txn: Txn; onDone: () => void }) {
  const db = useSQLiteContext();
  const nextId = useRef(1);
  const [rows, setRows] = useState<Row[]>([{ id: 0, name: txn.merchant_name ?? '', amount: '' }]);
  const [meIn, setMeIn] = useState(false);
  const [mode, setMode] = useState<'equal' | 'custom'>('equal');
  const [mine, setMine] = useState('');
  const [note, setNote] = useState('');
  const [promised, setPromised] = useState<string | null>(null);
  const [known, setKnown] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listLoans(db).then((ls) => setKnown([...new Set(ls.map((l) => l.person))])).catch(() => {});
  }, [db]);

  const lendAll = rows.length === 1 && !meIn;
  const custom = mode === 'custom' && !lendAll;
  // You come first, so any leftover paise are yours when you are in the split.
  const equal = splitEqually(txn.amount, rows.length + (meIn ? 1 : 0));
  const myShare = !meIn ? 0 : custom ? Number(mine) : equal[0];
  const shares = rows.map((r, i) => (custom ? Number(r.amount) : equal[i + (meIn ? 1 : 0)]));
  const left = unassigned(txn.amount, [myShare, ...shares].map((v) => v || 0));

  const used = new Set(rows.map((r) => r.name.trim().toLowerCase()));
  const suggestions = known.filter((n) => !used.has(n.trim().toLowerCase())).slice(0, SUGGESTIONS);

  function change(id: number, patch: Partial<Row>) {
    setError('');
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  function add(name = '') {
    animateLayout();
    setError('');
    const id = nextId.current++;
    setRows((rs) => {
      const blank = name ? rs.find((r) => !r.name.trim()) : undefined;
      if (blank) return rs.map((r) => (r === blank ? { ...r, name } : r));
      return [...rs, { id, name, amount: '' }];
    });
  }

  function changeMode(m: 'equal' | 'custom') {
    animateLayout();
    setError('');
    if (m === 'custom') {
      // Start from the equal shares, so only the odd ones need changing.
      setMine(meIn ? String(equal[0]) : '');
      setRows((rs) => rs.map((r, i) => ({ ...r, amount: String(equal[i + (meIn ? 1 : 0)]) })));
    }
    setMode(m);
  }

  async function save() {
    const people = rows.map((r, i) => ({ person: r.name, amount: shares[i] }));
    const problem = splitProblem(txn.amount, people, myShare);
    if (problem) {
      setError(problem);
      return;
    }
    setSaving(true);
    try {
      const result = lendAll
        ? await linkTxnToLoan(db, txn.id, {
          kind: 'new', direction: 'lent', person: rows[0].name, dueDate: promised, note,
        })
        : await splitTxn(db, txn.id, { people, myShare, dueDate: promised, note });
      if (result === 'ok') onDone();
      else setError('Could not save. Try again.');
    } catch {
      setError('Could not save. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <View style={styles.panel}>
      <TextInput
        style={styles.input} value={note} onChangeText={setNote}
        placeholder="What was it for? (e.g. Dinner)"
      />

      <Text style={styles.label}>Who owes you?</Text>
      {rows.map((r, i) => (
        <View key={r.id} style={styles.row}>
          <TextInput
            style={[styles.input, styles.name]} value={r.name} placeholder="Name"
            onChangeText={(name) => change(r.id, { name })}
          />
          {custom ? (
            <TextInput
              style={[styles.input, styles.amount]} value={r.amount} placeholder="₹" keyboardType="decimal-pad"
              accessibilityLabel={`Share of ${r.name || 'this person'}`}
              onChangeText={(amount) => change(r.id, { amount })}
            />
          ) : <Text style={styles.share}>{inr(shares[i])}</Text>}
          {rows.length > 1 ? (
            <PressableScale
              label={`Remove ${r.name || 'this person'}`}
              onPress={() => {
                animateLayout();
                setError('');
                setRows((rs) => rs.filter((x) => x.id !== r.id));
              }}
            >
              <Ionicons name="close-circle" size={24} color={C.muted as string} />
            </PressableScale>
          ) : null}
        </View>
      ))}
      {suggestions.length > 0 ? (
        <View style={styles.chips}>
          {suggestions.map((n) => <Chip key={n} label={n} onPress={() => add(n)} />)}
        </View>
      ) : null}
      <Button title="Add person" variant="secondary" onPress={() => add()} />

      <View style={styles.row}>
        <Text style={styles.me}>Include me in the split</Text>
        {meIn && !custom ? <Text style={styles.share}>{inr(myShare)}</Text> : null}
        {meIn && custom ? (
          <TextInput
            style={[styles.input, styles.amount]} value={mine} placeholder="₹" keyboardType="decimal-pad"
            accessibilityLabel="Your share" onChangeText={(v) => { setMine(v); setError(''); }}
          />
        ) : null}
        <Switch
          value={meIn} accessibilityLabel="Include me in the split"
          onValueChange={(v) => { animateLayout(); setError(''); setMeIn(v); }}
        />
      </View>

      {lendAll ? null : <Segmented options={MODES} value={mode} onChange={changeMode} />}
      {custom && left !== 0 ? (
        <Text style={styles.hint}>
          {left > 0 ? `${inr(left)} left to assign` : `${inr(-left)} more than the payment`}
        </Text>
      ) : null}

      <DateField label="Promised by" value={promised} onChange={setPromised} />
      <Text style={styles.hint}>
        The full {inr(txn.amount)} stays in your spending, in its own category, with a Lent tag.
      </Text>
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Button
        title={lendAll ? `Mark ${inr(txn.amount)} as lent` : `Split ${inr(txn.amount)}`}
        disabled={saving} onPress={save}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { gap: SPACE.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  label: { fontSize: 13, color: C.muted },
  input: { backgroundColor: C.tint, borderRadius: RADIUS.md, padding: SPACE.md, fontSize: 16 },
  name: { flex: 1 },
  amount: { width: 100, textAlign: 'right' },
  share: { fontSize: 16, fontWeight: '600', color: C.text },
  me: { flex: 1, fontSize: 16, color: C.text },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  hint: { fontSize: 13, color: C.muted },
  error: { fontSize: 13, color: C.red },
});
