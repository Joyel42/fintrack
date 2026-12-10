import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  Category, getOverallBudget, ignoreClosed, listCategories, listTransactions, setCategoryLimit,
  setOverallBudget, Txn,
} from '../db/db';
import { BudgetLine, budgetLines } from '../budgets';
import { inRange, rangeFor, toDateStr } from '../analytics';
import { inr } from '../format';
import { ensureNotificationPermission } from '../notify';
import { C, Text, TextInput } from '../theme';
import { animateLayout, Button, Card, FadeIn, PressableScale, ProgressBar, SectionTitle } from '../ui';

const INK = C.text;
const INK_2 = C.muted;
// Status colors always come with a text label, never color alone.
const STATUS = { ok: C.spend, warn: C.amber, over: C.red } as const;

function statusText(l: BudgetLine): string {
  if (l.status === 'over') return `Over by ${inr(l.spent - l.limit)} · ${Math.round(l.pct * 100)}%`;
  if (l.status === 'warn') return `⚠ ${Math.round(l.pct * 100)}% used`;
  return `${Math.round(l.pct * 100)}% used`;
}

function Editor(
  { initial, onSave, onClear }: {
    initial: number | null; onSave: (v: number) => void; onClear: () => void;
  },
) {
  const [value, setValue] = useState(initial ? String(initial) : '');
  return (
    <View style={styles.editor}>
      <TextInput
        style={styles.input} keyboardType="decimal-pad" placeholder="Monthly limit ₹"
        value={value} onChangeText={setValue}
      />
      <Button
        title="Save"
        onPress={() => {
          const n = Number(value);
          if (n > 0) onSave(n);
        }}
      />
      {initial ? <Button title="Remove" variant="secondary" onPress={onClear} /> : null}
    </View>
  );
}

export default function Budgets() {
  const db = useSQLiteContext();
  const [cats, setCats] = useState<Category[]>([]);
  const [month, setMonth] = useState<Txn[]>([]);
  const [overall, setOverall] = useState<number | null>(null);
  const [open, setOpen] = useState<number | 'overall' | null>(null);

  const load = useCallback(async () => {
    const range = rangeFor('month', toDateStr(new Date()));
    const all = await listTransactions(db, false, 100000);
    setMonth(all.filter((t) => inRange(t, range)));
    setCats(await listCategories(db));
    setOverall(await getOverallBudget(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load().catch(ignoreClosed);
    }, [load]),
  );

  const lines = budgetLines(month, cats, overall);
  const lineFor = (id: number | null) => lines.find((l) => l.categoryId === id);

  function toggle(id: number | 'overall') {
    animateLayout();
    setOpen(open === id ? null : id);
  }

  async function save(id: number | 'overall', v: number | null) {
    animateLayout();
    if (id === 'overall') await setOverallBudget(db, v);
    else await setCategoryLimit(db, id, v);
    if (v) ensureNotificationPermission(); // ask once, so alerts can reach you
    setOpen(null);
    load();
  }

  function row(id: number | 'overall', name: string, limit: number | null, last: boolean, indent = false) {
    const line = lineFor(id === 'overall' ? null : id);
    const isOpen = open === id;
    return (
      <View key={String(id)} style={[styles.row, !last && styles.rowLine, indent && { paddingLeft: 32 }]}>
        <PressableScale onPress={() => toggle(id)}>
          <View style={styles.rowHead}>
            <Text style={styles.name}>{name}</Text>
            <Text style={limit ? styles.limit : styles.set}>
              {limit ? `${inr(limit)} / month` : 'Set budget'}
            </Text>
          </View>
          {line ? (
            <View style={{ gap: 4, marginTop: 6 }}>
              <ProgressBar pct={line.pct} color={STATUS[line.status]} />
              <View style={styles.rowHead}>
                <Text style={[styles.status, { color: STATUS[line.status] }]}>{statusText(line)}</Text>
                <Text style={styles.small}>{inr(line.spent)} spent</Text>
              </View>
            </View>
          ) : null}
        </PressableScale>
        {isOpen ? (
          <Editor
            initial={limit}
            onSave={(v) => save(id, v)}
            onClear={() => save(id, null)}
          />
        ) : null}
      </View>
    );
  }

  const parents = cats.filter((c) => c.kind !== 'income' && c.parent_id === null);

  // Each parent category with its visible sub-categories, flattened into card rows.
  function categoryRows(p: Category, lastParent: boolean) {
    const showSubs = open === p.id || cats.some((c) => c.parent_id === p.id && c.monthly_limit);
    const subs = showSubs ? cats.filter((c) => c.parent_id === p.id) : [];
    const out = [row(p.id, p.name, p.monthly_limit, lastParent && subs.length === 0)];
    subs.forEach((s, i) => {
      out.push(row(s.id, s.name, s.monthly_limit, lastParent && i === subs.length - 1, true));
    });
    return out;
  }

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={styles.note}>
        You get an alert when spending reaches 80% and again when it passes 100% of a budget.
        A budget on a category also covers its sub-categories.
      </Text>
      <SectionTitle>Overall</SectionTitle>
      <FadeIn>
        <Card>{row('overall', 'All spending', overall, true)}</Card>
      </FadeIn>
      <SectionTitle>By category</SectionTitle>
      <FadeIn index={1}>
        <Card>{parents.map((p, i) => categoryRows(p, i === parents.length - 1))}</Card>
      </FadeIn>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, paddingBottom: 40 },
  note: { color: INK_2, fontSize: 13, marginLeft: 16 },
  row: { paddingVertical: 12, paddingHorizontal: 16 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  rowHead: { flexDirection: 'row', justifyContent: 'space-between' },
  name: { fontSize: 17, color: INK },
  limit: { fontSize: 17, color: INK_2 },
  set: { fontSize: 17, color: C.link },
  status: { fontSize: 13, fontWeight: '600' },
  small: { fontSize: 13, color: INK_2 },
  editor: { flexDirection: 'row', gap: 8, marginTop: 10 },
  input: { flex: 1, backgroundColor: C.tint, borderRadius: 12, padding: 12, fontSize: 16 },
});
