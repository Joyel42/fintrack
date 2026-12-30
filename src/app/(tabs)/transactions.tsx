import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useDataVersion } from '../../dataVersion';
import { usePullRefresh } from '../../sync';
import { usePullToRefresh } from '../../components/PullRefresh';
import { HeaderButton, ScreenHeader } from '../../components/ScreenHeader';
import { TAB_SPACE } from '../../components/TabBar';
import { loanCategoryText, loanTag } from '../../loanStats';
import {
  Category, ignoreClosed, listCategories, listMerchantSummaries, listTransactions, MerchantSummary, Txn,
} from '../../db/db';
import { FilterSheet } from '../../components/FilterSheet';
import {
  EMPTY_FILTER, filterCount, matchesFilter, matchesSearch, TxnFilter,
} from '../../filters';
import { accountLabel, inr } from '../../format';
import { matchesType, TypeFilter, TypeFilterValue } from '../../components/TypeFilter';
import { accountKey, summarise } from '../../analytics';
import { groupByDay, timeOf } from '../../txnGroups';
import { isCounted } from '../../split';
import type { DayGroup } from '../../txnGroups';
import { C, Text, TextInput } from '../../theme';
import {
  animateLayout, Card, CategoryBubble, FadeIn, PressableScale, RADIUS, SPACE,
} from '../../ui';

function TxnRow(
  { item, last, onPress }: { item: Txn; last: boolean; onPress?: () => void },
) {
  const account = accountLabel(item.bank, item.channel, item.last4) ?? 'Manual entry';
  const uncategorised = !item.category_name && isCounted(item);
  const category = loanTag(item) ? loanCategoryText(item)
    : item.is_transfer ? 'Transfer' : item.category_name ?? 'Uncategorized';
  const time = timeOf(item.occurred_at, !!item.time_assumed);
  const subtitle = [category, time, account].filter(Boolean).join(' · ');
  const credit = item.type === 'credit';
  const name = item.merchant_name ?? 'Unknown';
  const body = (
    <View style={[styles.row, !last && styles.rowLine]}>
      {uncategorised ? (
        <View style={styles.unknown}>
          <Ionicons name="help" size={18} color={C.muted as string} />
        </View>
      ) : (
        <CategoryBubble name={item.category_name} type={item.type} />
      )}
      <View style={styles.rowText}>
        <Text style={styles.merchant} numberOfLines={1}>{name}</Text>
        <Text style={styles.meta} numberOfLines={1}>{subtitle}</Text>
      </View>
      <Text style={[styles.amount, { color: credit ? C.green : C.text }]}>
        {credit ? '+' : '-'}{inr(item.amount)}
      </Text>
    </View>
  );
  return onPress ? (
    <PressableScale onPress={onPress} label={`${name}, ${credit ? 'received' : 'paid'} ${inr(item.amount)}, ${subtitle}`}>
      {body}
    </PressableScale>
  ) : body;
}

function dayTotal(net: number | null): string {
  if (net === null) return '';
  if (net === 0) return inr(0);
  return `${net < 0 ? '-' : '+'}${inr(Math.abs(net))}`;
}

// Generous cap so older months and All time are not silently truncated.
const TXN_LIMIT = 5000;

export default function Transactions() {
  const db = useSQLiteContext();
  const { refreshing, onRefresh, round, added } = usePullRefresh();
  const pull = usePullToRefresh(refreshing, onRefresh, added);
  const router = useRouter();
  const [txns, setTxns] = useState<Txn[]>([]);
  const [filter, setFilter] = useState<TypeFilterValue>('all');
  const [cats, setCats] = useState<Category[]>([]);
  const [merchants, setMerchants] = useState<MerchantSummary[]>([]);
  const [advanced, setAdvanced] = useState<TxnFilter>(EMPTY_FILTER);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [query, setQuery] = useState('');
  // With filters on, search either inside them (default) or across everything.
  const [searchAll, setSearchAll] = useState(false);

  const version = useDataVersion();
  const load = useCallback(async () => {
    setTxns(await listTransactions(db, false, TXN_LIMIT));
    setCats(await listCategories(db));
    setMerchants(await listMerchantSummaries(db));
  }, [db, version]);

  const active = filterCount(advanced);
  const searchText = query.trim();
  const ignoreFilters = searchText !== '' && searchAll;
  const shown = txns.filter(
    (t) =>
      (ignoreFilters ||
        (matchesType(t.type, filter) &&
          matchesFilter(t, advanced, cats))) &&
      matchesSearch(t, searchText),
  );
  const groups = useMemo(() => groupByDay(shown, new Date()), [shown]);
  const accounts = useMemo(() => {
    const seen = new Map<string, string>();
    txns.forEach((t) => {
      const label = accountLabel(t.bank, t.channel, t.last4);
      if (label) seen.set(accountKey(t), label);
    });
    return Array.from(seen.entries());
  }, [txns]);
  // What the two tiles total: everything listed except the Spent / Received choice itself.
  const totals = useMemo(
    () => summarise(txns.filter((t) => (ignoreFilters || matchesFilter(t, advanced, cats)) && matchesSearch(t, searchText))),
    [txns, advanced, cats, searchText, ignoreFilters],
  );

  useFocusEffect(
    useCallback(() => {
      load().catch(ignoreClosed);
    }, [load]),
  );

  function changeType(v: TypeFilterValue) {
    animateLayout();
    setFilter(v);
  }

  function applyFilter(f: TxnFilter) {
    animateLayout();
    setAdvanced(f);
  }

  function open(item: Txn) {
    if (!item.merchant_key || (item.is_transfer && !item.loan_id)) return undefined;
    return () =>
      router.push({
        pathname: '/categorize',
        params: { key: item.merchant_key!, type: item.type, txn: String(item.id) },
      });
  }

  const filtersOn = filter !== 'all' || active > 0;
  const narrowed = filtersOn;
  const scopeText = !searchAll && filtersOn ? ' within your filters' : '';

  return (
    <View style={styles.container}>
      <FlatList
        data={groups}
        {...pull.scrollProps} refreshControl={pull.refreshControl}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        // Keys change after each refresh, so the day cards play their entrance again.
        keyExtractor={(g: DayGroup) => `${g.key}-${round}`}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View>
            <ScreenHeader
              title="Transactions"
              right={
                <HeaderButton
                  label={active > 0 ? `Filters, ${active} active` : 'Filters'}
                  onPress={() => setSheetOpen(true)}
                  icon={
                    <Ionicons
                      name={active > 0 ? 'funnel' : 'funnel-outline'} size={20}
                      color={(active > 0 ? C.link : C.text) as string}
                    />
                  }
                >
                  {active > 0 ? <View style={styles.dot} /> : null}
                </HeaderButton>
              }
            />
            <View style={styles.searchBox}>
              <Ionicons name="search" size={18} color={C.muted as string} />
              <TextInput
                style={styles.searchInput} value={query} onChangeText={setQuery}
                placeholder="Search merchant, note, amount" returnKeyType="search"
                autoCorrect={false} clearButtonMode="while-editing"
                accessibilityLabel="Search transactions"
              />
            </View>
            {searchText !== '' ? (
              <View style={styles.searchMeta}>
                <Text style={styles.meta}>
                  {shown.length} {shown.length === 1 ? 'result' : 'results'}
                  {scopeText}
                </Text>
                {narrowed ? (
                  <Pressable
                    style={styles.linkBtn} accessibilityRole="button"
                    onPress={() => {
                      animateLayout();
                      setSearchAll(!searchAll);
                    }}
                  >
                    <Text style={styles.searchLink}>
                      {searchAll ? 'Use filters' : 'Search all instead'}
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            <View style={styles.filterRow}>
              <View style={{ flex: 1 }}>
                <TypeFilter value={filter} onChange={changeType} spent={totals.spent} income={totals.income} />
              </View>
            </View>
          </View>
        }
        ListEmptyComponent={
          <Text style={styles.empty}>
            {txns.length === 0
              ? 'No transactions yet.'
              : searchText !== ''
                ? `Nothing found for "${searchText}".`
                : 'No transactions match the filters.'}
          </Text>
        }
        renderItem={({ item: g, index }) => (
          <FadeIn index={index < 8 ? index : 0}>
            <View style={styles.dayHead}>
              <Text style={styles.dayTitle} accessibilityRole="header">{g.title}</Text>
              <Text style={styles.dayNet}>{dayTotal(g.net)}</Text>
            </View>
            <Card>
              {g.txns.map((t, i) => (
                <TxnRow key={t.id} item={t} last={i === g.txns.length - 1} onPress={open(t)} />
              ))}
            </Card>
          </FadeIn>
        )}
      />
      {pull.indicator}
      <FilterSheet
        visible={sheetOpen}
        cats={cats}
        merchants={merchants}
        accounts={accounts}
        value={advanced}
        onApply={applyFilter}
        onClose={() => setSheetOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: SPACE.lg, paddingTop: 0, paddingBottom: TAB_SPACE },
  dot: {
    position: 'absolute', top: 9, right: 9, width: 10, height: 10, borderRadius: 5,
    backgroundColor: C.red, borderWidth: 1.5, borderColor: C.bg,
  },
  searchBox: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, backgroundColor: C.fill,
    borderRadius: RADIUS.md, paddingHorizontal: SPACE.md, marginBottom: SPACE.md, minHeight: 44,
  },
  searchInput: { flex: 1, fontSize: 16, paddingVertical: 11 },
  searchMeta: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: SPACE.sm, paddingHorizontal: SPACE.xs,
  },
  linkBtn: { minHeight: 44, justifyContent: 'center' },
  searchLink: { fontSize: 13, fontWeight: '600', color: C.link },
  filterRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginBottom: SPACE.sm },
  period: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, minHeight: 44, maxWidth: 160,
    paddingHorizontal: SPACE.md, borderRadius: 22, backgroundColor: C.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  periodText: { fontSize: 15, flexShrink: 1 },
  dayHead: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    paddingHorizontal: SPACE.lg, marginTop: SPACE.md, marginBottom: SPACE.sm,
  },
  dayTitle: { fontSize: 13, fontWeight: '600', color: C.muted, letterSpacing: 0.5 },
  dayNet: { fontSize: 13, fontWeight: '600', color: C.muted },
  row: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: SPACE.lg,
    minHeight: 60,
  },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  unknown: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.fill, marginRight: SPACE.md,
  },
  rowText: { flex: 1, marginRight: SPACE.sm },
  merchant: { fontSize: 17 },
  meta: { fontSize: 13, color: C.muted, marginTop: 2 },
  amount: { fontSize: 17, fontWeight: '600' },
  empty: { textAlign: 'center', color: C.muted, marginTop: 40, fontSize: 15 },
  scrim: { flex: 1, backgroundColor: C.scrim },
  sheet: {
    backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: SPACE.lg, paddingBottom: SPACE.xl + SPACE.lg,
  },
  sheetTitle: { fontSize: 17, fontWeight: '600', marginBottom: SPACE.sm },
  monthRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border,
  },
  monthText: { fontSize: 17 },
});
