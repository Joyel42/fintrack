import { Fragment, ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useDataVersion } from '../../dataVersion';
import { DateRangeControl } from '../../components/DateRangeControl';
import { TileSwitch } from '../../components/TileSwitch';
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
  categoryMatcher, highlights, inRange, OTHER_ID, pieSlices, Preset, rangeFor, rangeLabel, summarise, toDateStr, topMerchants,
} from '../../analytics';
import { DonutChart, FlowChart } from '../../components/Charts';
import { dayTitle, flowGroups, flowMode } from '../../flowGroups';
import { accountLabel, inr } from '../../format';
import { C, Text } from '../../theme';
import {
  animateLayout, AnimatedNumber, CategoryBubble, Card, Chip, FadeIn, PressableScale,
  SectionTitle,
} from '../../ui';

const INK = C.text;
const INK_2 = C.muted;
const GRID = C.border;

const PER: Record<string, string> = { hour: '3 hours', day: 'day', week: 'week', month: 'month' };
const COMPARED: Partial<Record<Preset, string>> = {
  today: 'yesterday', '7d': 'the previous 7 days', month: 'last month', lastMonth: 'the month before',
};

// "▲ 12% vs last period" under a tile. For spend, up is bad (red); for income, up is good.
function Delta({ pct, goodWhenUp, current }: { pct: number | null; goodWhenUp: boolean; current: number }) {
  if (pct === null) return <Text style={styles.delta}> </Text>;
  // Nothing yet in this period (e.g. just after midnight): "100% down" would only be noise.
  if (current === 0 && pct < 0) return <Text style={styles.delta} numberOfLines={1}>nothing yet</Text>;
  if (pct === 0) return <Text style={styles.delta} numberOfLines={1}>no change</Text>;
  const up = pct > 0;
  const good = up === goodWhenUp;
  return (
    <Text
      style={[styles.delta, { color: good ? C.green : C.red }]}
      numberOfLines={1} adjustsFontSizeToFit
      accessibilityLabel={`${up ? 'up' : 'down'} ${Math.abs(pct)} percent versus previous period`}
    >
      {up ? '▲' : '▼'} {Math.abs(pct)}%
    </Text>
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
  const cmp = useMemo(() => {
    if (preset === 'all') return null;
    const c = comparison(range, today);
    if (!c) return null;
    const inAccount = (t: Txn) => account === null || accountKey(t) === account;
    const now = summarise(txns.filter((t) => inRange(t, c.current) && inAccount(t)));
    const before = summarise(txns.filter((t) => inRange(t, c.previous) && inAccount(t)));
    return {
      spent: changePct(now.spent, before.spent),
      income: changePct(now.income, before.income),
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
          <Card style={styles.tiles}>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Spent</Text>
              <AnimatedNumber value={summary.spent} format={inr} style={styles.tileValue} />
              <Delta pct={cmp ? cmp.spent : null} goodWhenUp={false} current={summary.spent} />
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Income</Text>
              <AnimatedNumber value={summary.income} format={inr} style={styles.tileValue} />
              <Delta pct={cmp ? cmp.income : null} goodWhenUp current={summary.income} />
            </View>
            <View style={styles.tile}>
              <Text style={styles.tileLabel}>Net</Text>
              <AnimatedNumber
                value={summary.net}
                format={(n) => `${n < 0 ? '-' : n > 0 ? '+' : ''}${inr(Math.abs(n))}`}
                style={[styles.tileValue, summary.net !== 0 && { color: summary.net > 0 ? C.green : C.red }]}
              />
            </View>
          </Card>
        </FadeIn>
        {cmp ? (
          <Text style={styles.range}>Change vs {COMPARED[preset] ?? 'the previous period'}</Text>
        ) : null}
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
              <Card style={styles.cardPad}>
                <View style={styles.hlRow}>
                  <Text style={styles.hlLabel}>{type === 'debit' ? 'Payments' : 'Credits'}</Text>
                  <Text style={styles.hlValue}>{hl.count}</Text>
                </View>
                <View style={styles.hlRow}>
                  <Text style={styles.hlLabel}>Average per day</Text>
                  <Text style={styles.hlValue}>{inr(hl.perDay)}</Text>
                </View>
                {bigDay ? (
                  <View style={styles.hlRow}>
                    <Text style={styles.hlLabel}>Biggest day</Text>
                    <Text style={styles.hlValue} numberOfLines={1}>
                      {inr(bigDay.total)}
                      <Text style={styles.pct}>  {dayTitle(bigDay.date)}</Text>
                    </Text>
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
                    <View style={{ flex: 1 }}>
                      <Text style={styles.merchantName}>{m.name}</Text>
                      <Text style={styles.pct}>{m.count} {m.count === 1 ? 'payment' : 'payments'}</Text>
                    </View>
                    <Text style={styles.catValue}>{inr(m.total)}</Text>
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
      <TileSwitch
        options={[
          { key: 'debit', label: 'Spend', value: inr(summary.spent), icon: 'arrow-up' },
          { key: 'credit', label: 'Income', value: inr(summary.income), icon: 'arrow-down', tint: C.green },
        ] as const}
        value={type} onChange={chooseType}
      />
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
  tiles: { flexDirection: 'row', padding: 16, gap: 8 },
  tile: { flex: 1 },
  tileLabel: { color: INK_2, fontSize: 13 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: GRID, marginVertical: 12 },
  delta: { fontSize: 11, color: INK_2, marginTop: 2 },
  hlRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 7, gap: 12 },
  hlLabel: { color: INK_2, fontSize: 15 },
  hlValue: { color: INK, fontSize: 15, fontWeight: '600', flexShrink: 1 },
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
  merchantRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
  merchantLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  merchantName: { fontSize: 17, color: INK },
});
