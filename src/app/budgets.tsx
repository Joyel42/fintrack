import { ReactNode, useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  Category, getOverallBudget, ignoreClosed, listCategories, listTransactions, setCategoryLimit,
  setOverallBudget, Txn,
} from '../db/db';
import { BudgetLine, budgetLines, checkLimit, pace, spentByCategory, suggestLimit } from '../budgets';
import { addDays, inRange, rangeFor, toDateStr } from '../analytics';
import { inr } from '../format';
import { isCounted } from '../split';
import { ensureNotificationPermission } from '../notify';
import { C, Text, TextInput } from '../theme';
import {
  Button, Card, CategoryBubble, categoryIcon, Chip, ProgressBar, SectionTitle, SPACE,
} from '../ui';

// Budgets, split in two: categories that have a budget (each with its progress, what is
// left and a daily pace) and categories that don't (with this month's spend, so it is clear
// where a budget would help). Tap any row to set, change or remove its monthly limit.

// Status colours always come with a text label, never colour alone.
const STATUS = { ok: C.spend, warn: C.amber, over: C.red } as const;

type Key = number | 'overall';

// A plain pressable that dims while pressed. This screen avoids LayoutAnimation and
// animated wrappers: on the new architecture, rows that moved during a layout animation
// were left invisible (only the row above the change stayed drawn).
function Tap(
  { children, onPress, label, style }: {
    children: ReactNode; onPress: () => void; label: string; style?: StyleProp<ViewStyle>;
  },
) {
  return (
    <Pressable
      onPress={onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}
    >
      {children}
    </Pressable>
  );
}

interface History {
  thisMonth: Map<number, number>;
  lastMonth: Map<number, number>;
  avg3: Map<number, number>; // average of the last three full months
  totalThis: number;
  totalLast: number;
  totalAvg3: number;
}

const EMPTY: History = {
  thisMonth: new Map(), lastMonth: new Map(), avg3: new Map(), totalThis: 0, totalLast: 0, totalAvg3: 0,
};

const counted = (t: Txn) => t.type === 'debit' && isCounted(t);
const total = (txns: Txn[]) => txns.filter(counted).reduce((s, t) => s + t.amount, 0);

function leftText(l: BudgetLine): string {
  if (l.status === 'over') return `Over by ${inr(l.spent - l.limit)}`;
  return `${inr(l.limit - l.spent)} left`;
}

function Editor(
  { initial, spent, lastMonth, avg3, check, onSave, onClear, onCancel }: {
    initial: number | null; spent: number; lastMonth: number; avg3: number;
    check: (v: number) => { error: string | null; warning: string | null };
    onSave: (v: number) => void; onClear: () => void; onCancel: () => void;
  },
) {
  const [value, setValue] = useState(initial ? String(initial) : '');
  const n = Number(value);
  const { error, warning } = n > 0 ? check(n) : { error: null, warning: null };
  const valid = n > 0 && !error;
  // Quick picks from past spending, rounded to a tidy number; duplicates dropped.
  const picks: Array<[string, number]> = [];
  const add = (label: string, amount: number) => {
    const v = suggestLimit(amount);
    if (v && !picks.some((p) => p[1] === v)) picks.push([label, v]);
  };
  add('Last month', lastMonth);
  add('3-month avg', avg3);
  return (
    <View style={styles.editor}>
      <Text style={styles.small}>
        {spent > 0 ? `${inr(spent)} spent so far this month` : 'Nothing spent yet this month'}
      </Text>
      <View style={styles.inputRow}>
        <Text style={styles.rupee}>₹</Text>
        <TextInput
          style={styles.input} keyboardType="number-pad" placeholder="Monthly limit"
          value={value} onChangeText={(t) => setValue(t.replace(/[^0-9.]/g, ''))}
          autoFocus returnKeyType="done" onSubmitEditing={() => valid && onSave(n)}
          accessibilityLabel="Monthly limit in rupees"
        />
      </View>
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      {warning ? <Text style={styles.warning} accessibilityLiveRegion="polite">{`⚠ ${warning}`}</Text> : null}
      {picks.length ? (
        <View style={styles.picks}>
          {picks.map(([label, v]) => (
            <Chip key={label} label={`${label} · ${inr(v)}`} selected={n === v} onPress={() => setValue(String(v))} />
          ))}
        </View>
      ) : null}
      <View style={styles.actions}>
        <Button title="Cancel" variant="secondary" onPress={onCancel} style={{ flex: 1 }} />
        <Button
          title={initial ? 'Update' : 'Set budget'} disabled={!valid}
          onPress={() => valid && onSave(n)} style={{ flex: 1 }}
        />
      </View>
      {initial ? (
        <Pressable
          onPress={onClear} accessibilityRole="button" style={styles.removeBtn}
          accessibilityLabel="Remove this budget"
        >
          <Text style={styles.removeText}>Remove budget</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function Budgets() {
  const db = useSQLiteContext();
  const [cats, setCats] = useState<Category[]>([]);
  const [month, setMonth] = useState<Txn[]>([]);
  const [hist, setHist] = useState<History>(EMPTY);
  const [overall, setOverall] = useState<number | null>(null);
  const [open, setOpen] = useState<Key | null>(null);
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const today = toDateStr(new Date());

  const load = useCallback(async () => {
    const now = toDateStr(new Date());
    const thisRange = rangeFor('month', now);
    const lastRange = rangeFor('lastMonth', now);
    const [y, m] = thisRange.from.split('-').map(Number);
    const threeRange = { from: toDateStr(new Date(y, m - 4, 1, 12)), to: addDays(thisRange.from, -1) };
    const all = await listTransactions(db, false, 100000);
    const categories = await listCategories(db);
    const inThis = all.filter((t) => inRange(t, thisRange));
    const inLast = all.filter((t) => inRange(t, lastRange));
    const inThree = all.filter((t) => inRange(t, threeRange));
    const avg = spentByCategory(inThree, categories);
    avg.forEach((v, k) => avg.set(k, v / 3));
    setMonth(inThis);
    setCats(categories);
    setHist({
      thisMonth: spentByCategory(inThis, categories),
      lastMonth: spentByCategory(inLast, categories),
      avg3: avg,
      totalThis: total(inThis),
      totalLast: total(inLast),
      totalAvg3: total(inThree) / 3,
    });
    setOverall(await getOverallBudget(db));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load().catch(ignoreClosed);
    }, [load]),
  );

  const lines = budgetLines(month, cats, overall);
  const lineFor = (id: number | null) => lines.find((l) => l.categoryId === id);
  const overallLine = lineFor(null);

  function toggle(id: Key) {
    setOpen(open === id ? null : id);
  }

  function toggleSubs(id: number) {
    const next = new Set(expanded);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpanded(next);
  }

  async function save(id: Key, v: number | null) {
    if (id === 'overall') await setOverallBudget(db, v);
    else await setCategoryLimit(db, id, v);
    if (v) ensureNotificationPermission(); // ask once, so alerts can reach you
    setOpen(null);
    load().catch(ignoreClosed);
  }

  function editor(id: Key, limit: number | null) {
    if (open !== id) return null;
    const pick = (map: Map<number, number>, all: number) => (id === 'overall' ? all : map.get(id) ?? 0);
    return (
      <Editor
        initial={limit}
        spent={pick(hist.thisMonth, hist.totalThis)}
        lastMonth={pick(hist.lastMonth, hist.totalLast)}
        avg3={pick(hist.avg3, hist.totalAvg3)}
        onSave={(v) => save(id, v)}
        onClear={() => save(id, null)}
        onCancel={() => setOpen(null)}
        check={(v) => (id === 'overall' ? { error: null, warning: null } : checkLimit(id, v, cats))}
      />
    );
  }

  // ───── overall ─────

  function overallCard() {
    const isOpen = open === 'overall';
    if (!overallLine) {
      return (
        <Card>
          <Tap onPress={() => toggle('overall')} label="Set a budget for all spending">
            <View style={styles.row}>
              <Text style={styles.small}>Spent this month</Text>
              <Text style={styles.big}>{inr(hist.totalThis)}</Text>
              {!isOpen ? (
                <Text style={[styles.link, { marginTop: SPACE.sm }]}>Set a budget for all spending</Text>
              ) : null}
            </View>
          </Tap>
          {isOpen ? <View style={styles.editorPad}>{editor('overall', null)}</View> : null}
        </Card>
      );
    }
    const l = overallLine;
    const p = pace(l.limit, l.spent, today);
    const color = STATUS[l.status];
    return (
      <Card>
        <Tap
          onPress={() => toggle('overall')}
          label={`All spending. ${leftText(l)} of ${inr(l.limit)}. Tap to change.`}
        >
          <View style={styles.row}>
            <View style={styles.between}>
              <Text style={styles.small}>All spending</Text>
              <Text style={styles.link}>{isOpen ? 'Close' : 'Edit'}</Text>
            </View>
            <Text style={[styles.big, l.status === 'over' && { color }]}>{leftText(l)}</Text>
            <Text style={styles.small}>{`${inr(l.spent)} of ${inr(l.limit)} spent`}</Text>
            <View style={{ marginVertical: SPACE.sm }}>
              <ProgressBar pct={l.pct} color={color} height={10} />
            </View>
            <Text style={styles.small}>
              {l.status === 'over'
                ? 'Over budget for this month.'
                : `About ${inr(Math.floor(p.perDay))} a day for the next ${p.daysLeft} ${p.daysLeft === 1 ? 'day' : 'days'}.`}
            </Text>
          </View>
        </Tap>
        {isOpen ? <View style={styles.editorPad}>{editor('overall', l.limit)}</View> : null}
      </Card>
    );
  }

  // ───── category rows ─────

  // A category with a budget: icon, name, progress, what is left.
  function budgetRow(c: Category, last: boolean, sub = false) {
    const l = lineFor(c.id)!;
    const color = STATUS[l.status];
    const pct = Math.round(l.pct * 100);
    return (
      <View key={c.id} style={[sub ? styles.subRow : styles.row, !last && styles.rowLine]}>
        <Tap
          onPress={() => toggle(c.id)}
          label={`${c.name}. ${leftText(l)}, ${pct} percent of ${inr(l.limit)} used. Tap to change.`}
        >
          <View style={styles.head}>
            {sub ? <View style={[styles.dot, { backgroundColor: categoryIcon(c.name)[1] }]} /> : <CategoryBubble name={c.name} size={34} />}
            <View style={{ flex: 1 }}>
              <View style={styles.between}>
                <Text style={sub ? styles.subName : styles.name} numberOfLines={1}>{c.name}</Text>
                <Text style={[styles.left, { color: l.status === 'ok' ? C.text : color }]}>{leftText(l)}</Text>
              </View>
              <View style={{ marginTop: 6 }}>
                <ProgressBar pct={l.pct} color={color} height={sub ? 6 : 8} />
              </View>
              <View style={[styles.between, { marginTop: 4 }]}>
                <Text style={[styles.status, { color }]}>
                  {l.status === 'warn' ? `⚠ ${pct}% used` : `${pct}% used`}
                </Text>
                <Text style={styles.small}>{`${inr(l.spent)} of ${inr(l.limit)}`}</Text>
              </View>
            </View>
          </View>
        </Tap>
        {editor(c.id, c.monthly_limit)}
      </View>
    );
  }

  // A category without a budget: this month's spend and a "Set" pill.
  function plainRow(c: Category, last: boolean, sub = false, subCount = 0) {
    const spent = hist.thisMonth.get(c.id) ?? 0;
    const isOpen = open === c.id;
    const subsOpen = expanded.has(c.id);
    return (
      <View key={c.id} style={[sub ? styles.subRow : styles.row, !last && styles.rowLine]}>
        <Tap
          onPress={() => toggle(c.id)}
          label={`${c.name}, no budget. ${inr(spent)} spent this month. Tap to set a budget.`}
        >
          <View style={styles.head}>
            {sub ? <View style={[styles.dot, { backgroundColor: categoryIcon(c.name)[1] }]} /> : <CategoryBubble name={c.name} size={34} />}
            <View style={{ flex: 1 }}>
              <Text style={sub ? styles.subName : styles.name} numberOfLines={1}>{c.name}</Text>
              <Text style={sub ? styles.subSmall : styles.small}>
                {spent > 0 ? `${inr(spent)} this month` : 'No spending this month'}
              </Text>
            </View>
            <View style={[styles.pill, sub && styles.pillSmall, isOpen && styles.pillOpen]}>
              <Text style={[styles.pillText, sub && styles.pillTextSmall, isOpen && styles.pillTextOpen]}>
                {isOpen ? 'Close' : 'Set'}
              </Text>
            </View>
          </View>
        </Tap>
        {subCount > 0 ? (
          <Tap
            onPress={() => toggleSubs(c.id)} style={styles.subToggle}
            label={`${subsOpen ? 'Hide' : 'Show'} ${subCount} sub-categories of ${c.name}`}
          >
            <View style={styles.subToggleInner}>
              <Text style={styles.subToggleText}>
                {subsOpen ? 'Hide sub-categories' : `Show ${subCount} sub-categor${subCount === 1 ? 'y' : 'ies'}`}
              </Text>
              <Ionicons name={subsOpen ? 'chevron-up' : 'chevron-down'} size={14} color={C.link as string} />
            </View>
          </Tap>
        ) : null}
        {editor(c.id, c.monthly_limit)}
      </View>
    );
  }

  const row = (c: Category, last: boolean, sub = false, subCount = 0) =>
    (c.monthly_limit && lineFor(c.id) ? budgetRow(c, last, sub) : plainRow(c, last, sub, subCount));

  // Sub-categories sit in an inset panel under their parent's name, edged in the parent's
  // colour, so they read as part of it rather than as more top-level categories.
  function subPanel(parent: Category, subs: Category[], render: (s: Category, last: boolean) => ReactNode) {
    if (!subs.length) return null;
    return (
      <View
        style={[styles.subPanel, { borderLeftColor: categoryIcon(parent.name)[1] }]}
        accessibilityLabel={`Sub-categories of ${parent.name}`}
      >
        {subs.map((s, j) => render(s, j === subs.length - 1))}
      </View>
    );
  }

  // ───── grouping ─────

  const parents = cats.filter((c) => c.kind !== 'income' && c.parent_id === null);
  const subsOf = (id: number) => cats.filter((c) => c.parent_id === id);
  const hasBudget = (c: Category) => !!c.monthly_limit || subsOf(c.id).some((s) => !!s.monthly_limit);

  // Budgeted groups first by how much is used (worst first); the rest by this month's spend.
  const usedPct = (c: Category) => Math.max(
    lineFor(c.id)?.pct ?? 0, ...subsOf(c.id).map((s) => lineFor(s.id)?.pct ?? 0),
  );
  const budgeted = parents.filter(hasBudget).sort((a, b) => usedPct(b) - usedPct(a));
  const spentOf = (c: Category) => hist.thisMonth.get(c.id) ?? 0;
  const unbudgeted = parents.filter((c) => !hasBudget(c))
    .sort((a, b) => spentOf(b) - spentOf(a) || (hist.lastMonth.get(b.id) ?? 0) - (hist.lastMonth.get(a.id) ?? 0));

  const counts = { over: 0, warn: 0 };
  lines.forEach((l) => {
    if (l.categoryId !== null && l.status !== 'ok') counts[l.status] += 1;
  });
  const categoryTotal = cats.reduce(
    (s, c) => s + (c.kind !== 'income' && c.parent_id === null && c.monthly_limit ? c.monthly_limit : 0), 0,
  );

  // One card per budgeted category: the parent, then its sub-categories. Sub-categories
  // without a budget stay folded behind a toggle so the card stays short.
  function budgetedCard(p: Category, i: number) {
    const subs = subsOf(p.id);
    const withBudget = subs.filter((s) => s.monthly_limit);
    const others = subs.filter((s) => !s.monthly_limit);
    const showOthers = expanded.has(p.id) || (open !== null && others.some((s) => s.id === open));
    const shown = [...withBudget, ...(showOthers ? others : [])];
    return (
      <View key={p.id}>
        <Card style={styles.groupCard}>
          {p.monthly_limit ? budgetRow(p, true) : plainRow(p, true)}
          {subPanel(p, shown, (s, last) => row(s, last, true))}
          {others.length ? (
            <Tap
              onPress={() => toggleSubs(p.id)} style={styles.groupFooter}
              label={`${showOthers ? 'Hide' : 'Show'} sub-categories of ${p.name} without a budget`}
            >
              <View style={styles.subToggleInner}>
                <Text style={styles.subToggleText}>
                  {showOthers ? 'Hide sub-categories without a budget' : `Show ${others.length} more sub-categor${others.length === 1 ? 'y' : 'ies'}`}
                </Text>
                <Ionicons name={showOthers ? 'chevron-up' : 'chevron-down'} size={14} color={C.link as string} />
              </View>
            </Tap>
          ) : null}
        </Card>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      <SectionTitle>This month</SectionTitle>
      {overallCard()}
      {overall && categoryTotal > overall ? (
        <Text style={[styles.note, { color: C.amber }]}>
          {`Category budgets add up to ${inr(categoryTotal)}, more than your overall ${inr(overall)}.`}
        </Text>
      ) : null}

      {budgeted.length ? (
        <>
          <View style={styles.sectionHead}>
            <SectionTitle>{`Budgeted · ${budgeted.length}`}</SectionTitle>
            {counts.over || counts.warn ? (
              <Text style={styles.sectionMeta}>
                {[counts.over ? `${counts.over} over` : '', counts.warn ? `${counts.warn} near limit` : '']
                  .filter(Boolean).join(' · ')}
              </Text>
            ) : null}
          </View>
          {budgeted.map((p, i) => budgetedCard(p, i))}
        </>
      ) : null}

      <SectionTitle>{budgeted.length ? `No budget · ${unbudgeted.length}` : 'Categories'}</SectionTitle>
      {!budgeted.length ? (
        <Text style={[styles.note, styles.noteAbove]}>
          Start with the categories you spend most on. They are listed first.
        </Text>
      ) : null}
      {unbudgeted.length ? (
        <View>
          <Card>
            {unbudgeted.map((p, i) => {
              const subs = subsOf(p.id);
              const lastParent = i === unbudgeted.length - 1;
              const showSubs = expanded.has(p.id);
              return (
                <View key={p.id} style={!lastParent && styles.rowLine}>
                  {plainRow(p, true, false, subs.length)}
                  {showSubs ? subPanel(p, subs, (s, last) => plainRow(s, last, true)) : null}
                </View>
              );
            })}
          </Card>
        </View>
      ) : null}

      <Text style={[styles.note, { marginTop: SPACE.lg }]}>
        You get an alert at 80% and again past 100% of a budget. A budget on a category also
        covers its sub-categories.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, paddingBottom: 40 },
  note: { color: C.muted, fontSize: 13, marginHorizontal: 16, marginTop: SPACE.sm },
  noteAbove: { marginTop: 0, marginBottom: SPACE.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  sectionMeta: { color: C.amber, fontSize: 13, fontWeight: '600', marginRight: 16, marginBottom: 6 },
  groupCard: { marginBottom: SPACE.md },
  row: { paddingVertical: 12, paddingHorizontal: 16 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  // Sub-category rows live inside subPanel, which starts under the parent's name.
  subRow: { paddingVertical: 10, paddingHorizontal: 12 },
  subPanel: {
    marginLeft: 16 + 34 + SPACE.md, marginRight: 16, marginBottom: 12, borderRadius: 12,
    backgroundColor: C.tint, borderLeftWidth: 3, overflow: 'hidden',
  },
  dot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  subSmall: { fontSize: 12, color: C.muted },
  head: { flexDirection: 'row', alignItems: 'center' },
  between: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: SPACE.sm },
  name: { fontSize: 17, color: C.text, flexShrink: 1 },
  subName: { fontSize: 15, color: C.text, flexShrink: 1 },
  left: { fontSize: 15, fontWeight: '600' },
  big: { fontSize: 28, fontWeight: '700', color: C.text, marginTop: 2 },
  link: { fontSize: 15, color: C.link, fontWeight: '600' },
  status: { fontSize: 13, fontWeight: '600' },
  small: { fontSize: 13, color: C.muted },
  pill: { backgroundColor: C.accentBg, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 6 },
  pillText: { color: C.link, fontSize: 14, fontWeight: '600' },
  pillOpen: { backgroundColor: C.fill },
  pillSmall: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  pillTextSmall: { fontSize: 13 },
  pillTextOpen: { color: C.text2 },
  removeBtn: { alignSelf: 'center', paddingVertical: 8, paddingHorizontal: 12 },
  removeText: { color: C.red, fontSize: 15, fontWeight: '600' },
  error: { color: C.red, fontSize: 13, fontWeight: '600' },
  warning: { color: C.amber, fontSize: 13 },
  subToggle: { alignSelf: 'flex-start', marginTop: 6, marginLeft: 34 + SPACE.md },
  subToggleInner: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  subToggleText: { color: C.link, fontSize: 13, fontWeight: '600' },
  groupFooter: { paddingBottom: 10, paddingLeft: 16 + 34 + SPACE.md, alignSelf: 'flex-start' },
  editorPad: { paddingHorizontal: 16, paddingBottom: 12 },
  editor: { marginTop: SPACE.md, gap: SPACE.sm },
  inputRow: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: C.tint, borderRadius: 12, paddingHorizontal: 12,
  },
  rupee: { fontSize: 20, color: C.muted, marginRight: 6 },
  input: { flex: 1, paddingVertical: 12, fontSize: 20, fontWeight: '600' },
  picks: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  actions: { flexDirection: 'row', gap: SPACE.sm },
});
