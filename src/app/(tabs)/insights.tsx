import { Fragment, ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useDataVersion } from '../../dataVersion';
import { DateRangeControl } from '../../components/DateRangeControl';
import { rangeOptions } from '../../dateRange';
import {
  Category, getLayout, ignoreClosed, listCategories, listLoans, listTransactions, Loan, Txn,
} from '../../db/db';
import { LoanOverview } from '../../components/LoanOverview';
import { ScreenHeader } from '../../components/ScreenHeader';
import { TAB_SPACE } from '../../components/TabBar';
import { loanStats } from '../../loanStats';
import { PAGE_ITEMS, resolveLayout } from '../../layout';
import {
  accountKey, biggestDay, byCategory, CategoryRow, changePct, comparison, DateRange,
  daysBetween, FlowType,
  categoryMatcher, highlights, inRange, OTHER_ID, pieSlices, Preset, rangeFor, rangeLabel, spanLabel, summarise, toDateStr, topMerchants,
} from '../../analytics';
import { DonutChart, FlowChart } from '../../components/Charts';
import { dayTitle, flowGroups, flowMode } from '../../flowGroups';
import { accountLabel, inr } from '../../format';
import { C, Text, useChartColors } from '../../theme';
import {
  animateLayout, AnimatedNumber, CategoryBubble, Card, Chip, FadeIn, PressableScale,
  ProgressBar, SectionTitle, Segmented,
} from '../../ui';

const INK = C.text;
const INK_2 = C.muted;
const GRID = C.border;

const FLOW_OPTIONS = [['debit', 'Spend'], ['credit', 'Income']] as const;
const PER: Record<string, string> = { hour: '3 hours', day: 'day', week: 'week', month: 'month' };
const COMPARED: Partial<Record<Preset, string>> = {
  today: 'yesterday', '7d': 'the previous 7 days', month: 'last month', lastMonth: 'the month before',
};

interface Compared {
  spent: [now: number, before: number];
  income: [now: number, before: number];
  current: DateRange;
  previous: DateRange;
  days: number;
}

// Spend or income now against the period before: two bars on one scale, and the change in words.
// For spend, less is good (green); for income, more is good.
function CompareRow({ label, values: [now, before], spans, color, goodWhenUp }: {
  label: string; values: [number, number]; spans: [string, string]; color: string; goodWhenUp: boolean;
}) {
  const chart = useChartColors();
  const pct = changePct(now, before);
  // Nothing yet in this period (e.g. just after midnight): "100% less" would only be noise.
  const change = pct === null ? '' : now === 0 ? 'nothing yet' : pct === 0 ? 'no change'
    : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}% ${pct > 0 ? 'more' : 'less'}`;
  const plain = pct === null || pct === 0 || now === 0;
  const max = Math.max(now, before, 1);
  return (
    <View
      style={styles.cmpRow} accessible
      accessibilityLabel={`${label}: ${inr(now)} in ${spans[0]}, ${inr(before)} in ${spans[1]}. ${change.replace(/[▲▼] /, '')}`}
    >
      <View style={styles.cmpHead}>
        <Text style={styles.cmpLabel}>{label}</Text>
        <Text style={[styles.cmpChange, !plain && { color: pct > 0 === goodWhenUp ? C.green : C.red }]}>{change}</Text>
      </View>
      {([[spans[0], now, color], [spans[1], before, chart.other]] as const).map(([span, value, fill], i) => (
        <View key={i} style={styles.cmpLine}>
          <Text style={styles.cmpSpan} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{span}</Text>
          <View style={{ flex: 1 }}>
            <View style={[styles.cmpBar, { backgroundColor: fill, width: `${(value / max) * 100}%` }]} />
          </View>
          <Text style={styles.cmpValue} numberOfLines={1} adjustsFontSizeToFit>{inr(value)}</Text>
        </View>
      ))}
    </View>
  );
}

// The lower half of the Spent / Income / Net card.
function Comparison({ cmp, name }: { cmp: Compared; name: string }) {
  const chart = useChartColors();
  const spans: [string, string] = [spanLabel(cmp.current), spanLabel(cmp.previous)];
  const any = ([now, before]: [number, number]) => now > 0 || before > 0;
  if (cmp.spent[1] <= 0 && cmp.income[1] <= 0) {
    return <Text style={styles.cmpNote}>Nothing from {spans[1]} to compare with yet.</Text>;
  }
  return (
    <View style={styles.cmpBox}>
      <Text style={styles.cmpNote}>Compared with {name}</Text>
      {any(cmp.spent) ? (
        <CompareRow label="Spent" values={cmp.spent} spans={spans} color={chart.spend} goodWhenUp={false} />
      ) : null}
      {any(cmp.income) ? (
        <CompareRow label="Income" values={cmp.income} spans={spans} color={chart.income} goodWhenUp />
      ) : null}
    </View>
  );
}

// Category list: icon, name, % of total, amount, chevron. Tap a row to select it (the donut
// highlights it and Top people narrows to it) and to open its sub-categories; tap it again to clear.
function CategoryList(
  { rows, selectedId, onSelect }: {
    rows: CategoryRow[]; selectedId: number | null; onSelect: (id: number | null) => void;
  },
) {
  const [open, setOpen] = useState<number | null>(null);
  // A selection made on the donut opens the matching row.
  useEffect(() => {
    if (selectedId === null) return;
    const parent = rows.find((r) => r.id === selectedId || r.children.some((c) => c.id === selectedId));
    if (parent && parent.children.length > 0) setOpen(parent.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);
  function tap(r: CategoryRow) {
    animateLayout();
    if (selectedId === r.id) {
      onSelect(null);
      setOpen(null);
    } else {
      onSelect(r.id);
      setOpen(r.children.length > 0 ? r.id : null);
    }
  }
  return (
    <View>
      {rows.map((r) => {
        const expanded = open === r.id;
        const expandable = r.children.length > 0;
        return (
          <View key={r.id}>
            <Pressable
              style={[styles.catRow, selectedId === r.id && styles.catOn]} onPress={() => tap(r)}
              accessibilityRole="button"
              accessibilityState={{ selected: selectedId === r.id, expanded: expandable ? expanded : undefined }}
              accessibilityLabel={`${r.name}, ${Math.round(r.share * 100)} percent, ${inr(r.total)}`}
            >
              <CategoryBubble name={r.name} size={32} />
              <Text style={styles.catName} numberOfLines={1}>{r.name}</Text>
              <Text style={styles.pct}>{Math.round(r.share * 100)}%</Text>
              <Text style={styles.catValue}>{inr(r.total)}</Text>
              <View style={styles.chev}>
                {expandable ? (
                  <Ionicons name={expanded ? 'chevron-down' : 'chevron-forward'} size={16} color={C.faint as string} />
                ) : null}
              </View>
            </Pressable>
            {expanded
              ? r.children.map((c) => (
                <Pressable
                  key={c.id} style={[styles.subRow, selectedId === c.id && styles.catOn]}
                  onPress={() => onSelect(selectedId === c.id ? null : c.id)}
                  accessibilityRole="button" accessibilityState={{ selected: selectedId === c.id }}
                  accessibilityLabel={`${c.name}, ${inr(c.total)}`}
                >
                  <Text style={styles.subName} numberOfLines={1}>{c.name}</Text>
                  <Text style={styles.pct}>{Math.round(c.share * 100)}%</Text>
                  <Text style={styles.subValue}>{inr(c.total)}</Text>
                </Pressable>
              ))
              : null}
          </View>
        );
      })}
    </View>
  );
}

export default function Insights() {
  const db = useSQLiteContext();
  const version = useDataVersion();
  const chart = useChartColors();
  const [txns, setTxns] = useState<Txn[]>([]);
  const [cats, setCats] = useState<Category[]>([]);
  const today = toDateStr(new Date());
  const [preset, setPreset] = useState<Preset>('month');
  const [custom, setCustom] = useState<DateRange>({ from: today, to: today });
  const [type, setType] = useState<FlowType>('debit');
  const [account, setAccount] = useState<string | null>(null);
  // The category picked on the donut or in the list below it; Top people narrows to it.
  const [selCat, setSelCat] = useState<number | null>(null);
  // Start clean when what the donut is showing changes.
  useEffect(() => {
    setSelCat(null);
  }, [type, preset, account, custom.from, custom.to]);
  const router = useRouter();
  const [loans, setLoans] = useState<Loan[]>([]);
  const [layout, setLayoutItems] = useState(() => resolveLayout(PAGE_ITEMS.insights, null));

  useFocusEffect(
    useCallback(() => {
      listLoans(db).then(setLoans).catch(ignoreClosed);
      getLayout(db, 'insights')
        .then((l) => setLayoutItems(resolveLayout(PAGE_ITEMS.insights, l)))
        .catch(ignoreClosed);
      listTransactions(db, false, 100000).then(setTxns).catch(ignoreClosed);
      listCategories(db).then(setCats).catch(ignoreClosed);
    }, [db, version]),
  );

  const earliest = useMemo(
    () => txns.reduce((m, t) => (t.occurred_at.slice(0, 10) < m ? t.occurred_at.slice(0, 10) : m), today),
    [txns, today],
  );
  const range = preset === 'custom' ? custom : rangeFor(preset, today, earliest);

  const accounts = useMemo(() => {
    const seen = new Map<string, string>();
    txns.forEach((t) => {
      const label = accountLabel(t.bank, t.channel, t.last4);
      if (label) seen.set(accountKey(t), label);
    });
    return Array.from(seen.entries());
  }, [txns]);

  const scoped = useMemo(
    () => txns.filter((t) => inRange(t, range) && (account === null || accountKey(t) === account)),
    [txns, range, account],
  );
  const summary = summarise(scoped);
  const mode = flowMode(preset, range);
  const groups = useMemo(
    () => flowGroups(scoped, range, preset, today, new Date().getHours()),
    [scoped, range, preset, today],
  );
  const rows = byCategory(scoped, cats, type);
  // Rows folded into the donut's "Other" slice (not among its top slices).
  const topSliceIds = pieSlices(rows, 5).map((s) => s.id);
  const otherIds = rows.filter((r) => !topSliceIds.includes(r.id)).map((r) => r.id);
  // A selection only counts while it still exists in the current rows.
  const selName: string | null = (() => {
    if (selCat === null) return null;
    if (selCat === OTHER_ID) return otherIds.length > 0 ? 'Other' : null;
    for (const r of rows) {
      if (r.id === selCat) return r.name;
      const c = r.children.find((k) => k.id === selCat);
      if (c) return c.name;
    }
    return null;
  })();
  const activeCat = selName === null ? null : selCat;
  const merchants = topMerchants(
    activeCat === null ? scoped : scoped.filter(categoryMatcher(activeCat, cats, otherIds)), type, 8,
  );
  const cmp = useMemo((): Compared | null => {
    if (preset === 'all') return null;
    const c = comparison(range, today);
    if (!c) return null;
    const inAccount = (t: Txn) => account === null || accountKey(t) === account;
    const now = summarise(txns.filter((t) => inRange(t, c.current) && inAccount(t)));
    const before = summarise(txns.filter((t) => inRange(t, c.previous) && inAccount(t)));
    return {
      spent: [now.spent, before.spent],
      income: [now.income, before.income],
      ...c,
      days: daysBetween(c.current.from, c.current.to),
    };
  }, [txns, range, today, account, preset]);
  const days = cmp?.days ?? daysBetween(range.from, range.to < today ? range.to : today);
  const hl = highlights(scoped, type, days);
  const total = type === 'debit' ? summary.spent : summary.income;
  const word = type === 'debit' ? 'Spend' : 'Income';
  const bigDay = biggestDay(scoped, type);


  // "Dec · 1 – 31 Dec": the quick link's name, then the dates it covers.
  const presetName = preset === 'custom' ? null : rangeOptions(today).find(([k]) => k === preset)?.[1];
  const dateSummary = presetName ? `${presetName} · ${rangeLabel(range)}` : rangeLabel(range);

  function choosePreset(p: Preset) {
    animateLayout();
    setPreset(p);
  }

  function chooseType(f: FlowType) {
    animateLayout();
    setType(f);
  }

  // The cards, keyed by id (see layout.ts). The Spend / Income toggle is drawn just before
  // the first card that depends on it, wherever the layout puts that card.
  const TYPED = ['highlights', 'categories', 'merchants'];
  const blocks: Record<string, (i: number) => ReactNode> = {
    summary: (i) => (
      <>
        <FadeIn>
          <Card style={styles.cardPad}>
            <View style={styles.tiles}>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Spent</Text>
              <AnimatedNumber value={summary.spent} format={inr} style={styles.tileValue} />
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Income</Text>
              <AnimatedNumber value={summary.income} format={inr} style={styles.tileValue} />
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Net</Text>
              <AnimatedNumber
                value={summary.net}
                format={(n) => `${n < 0 ? '-' : n > 0 ? '+' : ''}${inr(Math.abs(n))}`}
                style={[styles.tileValue, summary.net !== 0 && { color: summary.net > 0 ? C.green : C.red }]}
              />
            </View>
            </View>
            {cmp ? (
              <>
                <View style={styles.divider} />
                <Comparison cmp={cmp} name={COMPARED[preset] ?? 'the previous period'} />
              </>
            ) : null}
          </Card>
        </FadeIn>
      </>
    ),
    trend: (i) => (
      <>
        {summary.spent + summary.income > 0 ? (
          <>
            <View style={styles.titleRow}>
              <SectionTitle>Spend vs income</SectionTitle>
              <Text style={styles.range}>By {PER[mode]}</Text>
            </View>
            <FadeIn index={1}>
              <Card style={styles.cardPad}>
                <FlowChart groups={groups} perLabel={PER[mode]} />
              </Card>
            </FadeIn>
          </>
        ) : null}
      </>
    ),
    highlights: (i) => (total === 0 ? null : (
      <>
            <SectionTitle>Highlights</SectionTitle>
            <FadeIn index={1}>
              <Card style={[styles.cardPad, styles.tiles]}>
                <View style={styles.tile}>
                  <Text style={styles.tileLabel}>{type === 'debit' ? 'Payments' : 'Credits'}</Text>
                  <Text style={styles.hlValue}>{hl.count}</Text>
                </View>
                <View style={styles.tile}>
                  <Text style={styles.tileLabel}>Per day</Text>
                  <Text style={styles.hlValue} numberOfLines={1} adjustsFontSizeToFit>{inr(hl.perDay)}</Text>
                </View>
                {bigDay ? (
                  <View style={styles.tile}>
                    <Text style={styles.tileLabel}>Biggest day</Text>
                    <Text style={styles.hlValue} numberOfLines={1} adjustsFontSizeToFit>{inr(bigDay.total)}</Text>
                    <Text style={styles.pct} numberOfLines={1}>{dayTitle(bigDay.date)}</Text>
                  </View>
                ) : null}
              </Card>
            </FadeIn>
      </>
    )),
    categories: (i) => (total === 0 ? null : (
      <>
            <SectionTitle>By category</SectionTitle>
            <FadeIn index={2}>
              <Card style={styles.cardPad}>
                <DonutChart
                  key={`${type}-${rows.length}`} rows={rows} total={total}
                  selectedId={activeCat} onSelect={setSelCat}
                />
                <View style={styles.divider} />
                <CategoryList key={type} rows={rows} selectedId={activeCat} onSelect={setSelCat} />
              </Card>
            </FadeIn>
      </>
    )),
    loans: (i) => (
      <>
        <SectionTitle>Lend & borrow · all time</SectionTitle>
        <FadeIn index={i}>
          <PressableScale label="Open Lend & borrow" onPress={() => router.push('/ledger')}>
            <Card><LoanOverview stats={loanStats(loans, today)} /></Card>
          </PressableScale>
        </FadeIn>
      </>
    ),
    merchants: (i) => (total === 0 ? null : (
      <>
            <View style={styles.titleRow}>
              <SectionTitle>Top people</SectionTitle>
              {selName ? <Text style={styles.range} numberOfLines={1}>in {selName}</Text> : null}
            </View>
            <FadeIn index={3}>
              <Card>
                {merchants.map((m, i) => (
                  <View
                    key={m.key}
                    style={[styles.merchantRow, i < merchants.length - 1 && styles.merchantLine]}
                  >
                    <View style={styles.initial}>
                      <Text style={styles.initialText}>{(Array.from(m.name.trim())[0] ?? '?').toUpperCase()}</Text>
                    </View>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.merchantTop}>
                        <Text style={styles.merchantName} numberOfLines={1}>{m.name}</Text>
                        <Text style={styles.merchantValue}>{inr(m.total)}</Text>
                      </View>
                      <View style={styles.merchantTop}>
                        <View style={{ flex: 1 }}>
                          <ProgressBar
                            pct={m.total / merchants[0].total} height={5}
                            color={type === 'debit' ? chart.spend : chart.income}
                          />
                        </View>
                        <Text style={styles.pct}>{m.count} {m.count === 1 ? 'payment' : 'payments'}</Text>
                      </View>
                    </View>
                  </View>
                ))}
              </Card>
            </FadeIn>
      </>
    )),
  };
  const shown = layout.filter((l) => l.visible).map((l) => l.id);
  const firstTyped = shown.find((id) => TYPED.includes(id));
  const toggle = (
    <View style={styles.segmentWrap}>
      <Segmented options={FLOW_OPTIONS} value={type} onChange={chooseType} />
    </View>
  );

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
    >
      <ScreenHeader title="Insights" />
      <DateRangeControl
        options={rangeOptions(today)} value={preset} onChange={choosePreset}
        range={range} onCustomChange={setCustom}
        summary={dateSummary}
      />

      {accounts.length > 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          <Chip label="All accounts" selected={account === null} onPress={() => setAccount(null)} />
          {accounts.map(([k, label]) => (
            <Chip
              key={k} label={label} selected={account === k}
              onPress={() => setAccount(account === k ? null : k)}
            />
          ))}
        </ScrollView>
      ) : null}

      {shown.map((id, i) => (
        <Fragment key={id}>
          {id === firstTyped ? toggle : null}
          {id === firstTyped && total === 0 ? (
            <Text style={styles.empty}>No {word.toLowerCase()} in this period.</Text>
          ) : null}
          {blocks[id](i)}
        </Fragment>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, paddingTop: 0, paddingBottom: TAB_SPACE, gap: 8 },
  chipRow: { gap: 8, paddingVertical: 4 },
  range: { color: INK_2, fontSize: 13, marginBottom: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1 },
  tileLabel: { color: INK_2, fontSize: 13 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: GRID, marginVertical: 12 },
  cmpBox: { gap: 14 },
  cmpNote: { fontSize: 13, color: INK_2 },
  cmpRow: { gap: 6 },
  cmpHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  cmpLabel: { fontSize: 15, fontWeight: '600' },
  cmpChange: { fontSize: 13, fontWeight: '600', color: INK_2 },
  cmpLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cmpSpan: { fontSize: 13, color: INK_2, width: 84 },
  cmpBar: { height: 10, borderTopRightRadius: 4, borderBottomRightRadius: 4 },
  cmpValue: { fontSize: 14, fontWeight: '600', width: 72, textAlign: 'right' },
  hlValue: { color: INK, fontSize: 18, fontWeight: '700', marginTop: 4 },
  tileValue: { fontSize: 20, fontWeight: '700', marginTop: 4, color: INK },
  segmentWrap: { marginTop: 8 },
  empty: { textAlign: 'center', color: INK_2, marginTop: 40 },
  cardPad: { padding: 16 },
  caption: { color: INK_2, fontSize: 14, marginBottom: 8 },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 6 },
  chev: { width: 16, alignItems: 'center' },
  catName: { fontSize: 16, color: INK, flex: 1 },
  catValue: { fontSize: 16, color: INK, fontWeight: '600', minWidth: 76, textAlign: 'right' },
  pct: { color: INK_2, fontWeight: '400', fontSize: 13 },
  catOn: { backgroundColor: C.accentBg, borderRadius: 10 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 42, paddingRight: 26, minHeight: 36 },
  subName: { color: INK_2, fontSize: 14, flex: 1 },
  subValue: { color: INK_2, fontSize: 14, minWidth: 76, textAlign: 'right' },
  merchantRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16 },
  merchantLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  merchantTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  merchantName: { fontSize: 16, color: INK, flex: 1 },
  merchantValue: { fontSize: 16, fontWeight: '600' },
  initial: { width: 34, height: 34, borderRadius: 17, backgroundColor: C.accentBg, alignItems: 'center', justifyContent: 'center' },
  initialText: { fontSize: 14, fontWeight: '700', color: C.link },
});
