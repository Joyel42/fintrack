import { Fragment, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ColorValue, NativeScrollEvent, NativeSyntheticEvent, Pressable, ScrollView,
  StyleSheet, useWindowDimensions, View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useDataVersion } from '../../dataVersion';
import { RefreshResult, useLastNew, useLastSynced, usePullRefresh } from '../../sync';
import { daysUntil, loanStats, loanTag } from '../../loanStats';
import {
  CardRow, Category, getLayout, getOverallBudget, ignoreClosed, listCards, listCategories,
  listLoans, listTransactions, Loan, Txn,
} from '../../db/db';
import { PAGE_ITEMS, resolveLayout } from '../../layout';
import { budgetLines } from '../../budgets';
import {
  accountKey, byCategory, inRange, rangeFor, summarise, toDateStr,
} from '../../analytics';
import { accountLabel, formatWhen, inr } from '../../format';
import { Ring } from '../../components/Ring';
import { pullFinishMs, usePullToRefresh } from '../../components/PullRefresh';
import { HeaderButton, ScreenHeader } from '../../components/ScreenHeader';
import { SyncLine, SyncToast, ToastData, toastFor } from '../../components/SyncStatus';
import { TAB_SPACE } from '../../components/TabBar';
import { C, Text } from '../../theme';
import {
  AnimatedNumber, Button, CategoryBubble, Card, FadeIn, PressableScale, ProgressBar, SectionTitle,
  SPACE,
} from '../../ui';

const STATUS = { ok: C.spend, warn: C.amber, over: C.red } as const;
const PEEK = 28; // how much of the next Needs attention card shows at the edge
const CARD_GAP = 12;

// A titled card. When `rows` is true the card holds tappable rows of its own, so only
// the header action is tappable; otherwise the whole card is.
function HomeCard(
  { title, action, onPress, index, rows, children }: {
    title: string; action?: string; onPress?: () => void; index: number; rows?: boolean;
    children: ReactNode;
  },
) {
  const header = (
    <View style={styles.head}>
      <SectionTitle>{title}</SectionTitle>
      {action ? <Text style={styles.action}>{action}</Text> : null}
    </View>
  );
  const card = <Card style={rows ? undefined : styles.cardBody}>{children}</Card>;
  return (
    <FadeIn index={index}>
      {rows ? (
        <>
          <Pressable onPress={onPress} disabled={!onPress} accessibilityRole="button">{header}</Pressable>
          {card}
        </>
      ) : (
        <PressableScale onPress={onPress} disabled={!onPress}>
          {header}
          {card}
        </PressableScale>
      )}
    </FadeIn>
  );
}

// "Thursday, 10 December"
function dateLine(): string {
  const d = new Date();
  const weekday = d.toLocaleDateString('en-US', { weekday: 'long' });
  const month = d.toLocaleDateString('en-US', { month: 'long' });
  return `${weekday}, ${d.getDate()} ${month}`;
}

function Stat({ label, value, color }: { label: string; value: string; color?: ColorValue }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.small}>{label}</Text>
      <Text style={[styles.mid, color ? { color } : null]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

// A round icon with a soft fill, used where the category icon does not apply.
function Bubble({ icon, bg, fg }: { icon: keyof typeof Ionicons.glyphMap; bg: ColorValue; fg: ColorValue }) {
  return (
    <View style={[styles.bubble, { backgroundColor: bg }]}>
      <Ionicons name={icon} size={20} color={fg as string} />
    </View>
  );
}

function RecentRow(
  { t, last, onPress }: { t: Txn; last: boolean; onPress?: () => void },
) {
  const credit = t.type === 'credit';
  const uncategorized = t.category_id === null && !t.is_transfer && !t.loan_id;
  const subtitle = uncategorized
    ? 'Uncategorized'
    : [loanTag(t), t.category_name, formatWhen(t.occurred_at, !!t.time_assumed)]
      .filter(Boolean).join(' · ');
  const body = (
    <View style={[styles.recent, !last && styles.recentLine]}>
      {uncategorized ? (
        <View style={[styles.bubble, { backgroundColor: C.fill }]}>
          <Text style={styles.question}>?</Text>
        </View>
      ) : (
        <CategoryBubble name={t.category_name} type={t.type} />
      )}
      <View style={styles.recentText}>
        <Text style={styles.title} numberOfLines={1}>{t.merchant_name ?? 'Unknown'}</Text>
        <Text style={styles.small} numberOfLines={1}>{subtitle}</Text>
      </View>
      <Text style={[styles.title, { color: credit ? C.green : C.text }]}>
        {credit ? '+' : '−'}{inr(t.amount)}
      </Text>
    </View>
  );
  return onPress ? <PressableScale onPress={onPress}>{body}</PressableScale> : body;
}

interface AttentionItem {
  key: string;
  icon: keyof typeof Ionicons.glyphMap;
  tone: 'amber' | 'red';
  title: string;
  subtitle: string;
  button: string;
  onPress: () => void;
}

// Swipeable, paging cards with page dots underneath.
function AttentionPager({ items, index }: { items: AttentionItem[]; index: number }) {
  const { width } = useWindowDimensions();
  const [page, setPage] = useState(0);
  const cardW = width - SPACE.lg * 2 - PEEK;
  const step = cardW + CARD_GAP;
  const offsets = items.map((_, i) => i * step);

  function onScroll(e: NativeSyntheticEvent<NativeScrollEvent>) {
    const p = Math.max(0, Math.min(items.length - 1, Math.round(e.nativeEvent.contentOffset.x / step)));
    if (p !== page) setPage(p);
  }

  return (
    <FadeIn index={index}>
      <View style={[styles.head, styles.attentionHead]}>
        <SectionTitle>Needs attention</SectionTitle>
        <Text style={styles.action}>{items.length}</Text>
      </View>
      <ScrollView
        horizontal showsHorizontalScrollIndicator={false} style={styles.pager}
        contentContainerStyle={styles.pagerContent}
        snapToOffsets={offsets} decelerationRate="fast"
        onScroll={onScroll} scrollEventThrottle={16}
      >
        {items.map((it) => (
          <Card key={it.key} style={[styles.attention, { width: items.length > 1 ? cardW : width - SPACE.lg * 2 }]}>
            <View style={styles.attentionTop}>
              <Bubble
                icon={it.icon} bg={it.tone === 'red' ? C.red : C.amber} fg={it.tone === 'red' ? C.onStatus : C.onAmber}
              />
              <View style={styles.attentionText}>
                <Text style={styles.textBold}>{it.title}</Text>
                <Text style={styles.small}>{it.subtitle}</Text>
              </View>
            </View>
            <Button title={it.button} variant="secondary" onPress={it.onPress} />
          </Card>
        ))}
      </ScrollView>
      {items.length > 1 ? (
        <View style={styles.dots} accessibilityLabel={`Card ${page + 1} of ${items.length}`}>
          {items.map((it, i) => (
            <View key={it.key} style={[styles.dot, i === page && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </FadeIn>
  );
}

// Landing page: a summary of this month, with each card opening its full screen.
export default function Home() {
  const db = useSQLiteContext();
  const version = useDataVersion();
  const router = useRouter();
  const [txns, setTxns] = useState<Txn[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [cats, setCats] = useState<Category[]>([]);
  const [overall, setOverall] = useState<number | null>(null);
  const [loans, setLoans] = useState<Loan[]>([]);
  const [cards, setCards] = useState<CardRow[]>([]);
  const [toast, setToast] = useState<ToastData | null>(null);
  const [layout, setLayoutItems] = useState(() => resolveLayout(PAGE_ITEMS.home, null));
  const lastSynced = useLastSynced();
  const lastNew = useLastNew();

  // Pull-to-refresh and the sync line share this: check the inbox, then tell the user.
  // The toast waits for the logo's finishing animation, so the two don't land on top of
  // each other at the top of the screen.
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);
  const onResult = useCallback((r: RefreshResult) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(toastFor(r)), pullFinishMs(r.added));
    if (r.skipped) return; // nothing was checked, so no success buzz
    Haptics.notificationAsync(
      r.ok ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Error,
    ).catch(() => {});
  }, []);
  const { refreshing, onRefresh, round, added } = usePullRefresh(onResult);
  const pull = usePullToRefresh(refreshing, onRefresh, added);

  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(id);
  }, [toast]);

  useFocusEffect(
    useCallback(() => {
      getOverallBudget(db).then(setOverall).catch(ignoreClosed);
      listLoans(db).then(setLoans).catch(ignoreClosed);
      listCards(db, toDateStr(new Date()).slice(0, 7)).then(setCards).catch(ignoreClosed);
      listTransactions(db, false, 100000)
        .then((rows) => {
          setTxns(rows);
          setLoaded(true);
        })
        .catch(ignoreClosed);
      listCategories(db).then(setCats).catch(ignoreClosed);
      getLayout(db, 'home')
        .then((s) => setLayoutItems(resolveLayout(PAGE_ITEMS.home, s)))
        .catch(ignoreClosed);
    }, [db, version]),
  );

  const todayStr = toDateStr(new Date());
  const range = rangeFor('month', todayStr);
  const month = useMemo(() => txns.filter((t) => inRange(t, range)), [txns, range.from, range.to]);
  const summary = summarise(month);
  const topCats = byCategory(month, cats, 'debit').slice(0, 4);

  const accounts = useMemo(() => {
    const map = new Map<string, { label: string; txns: Txn[] }>();
    month.forEach((t) => {
      const label = accountLabel(t.bank, t.channel, t.last4);
      if (!label) return;
      const k = accountKey(t);
      const entry = map.get(k) ?? { label, txns: [] };
      entry.txns.push(t);
      map.set(k, entry);
    });
    return Array.from(map.entries()).map(([key, a]) => ({ key, label: a.label, ...summarise(a.txns) }));
  }, [month]);

  const recent = txns.slice(0, 5);
  const budgets = budgetLines(month, cats, overall);
  const stats = loanStats(loans, todayStr);
  const cardsSpent = cards.reduce((s, c) => s + c.month_spend, 0);

  const now = new Date();
  const day = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const spentPct = summary.income > 0 ? summary.spent / summary.income : 0;

  function openTxn(t: Txn) {
    if (!t.merchant_key || (t.is_transfer && !t.loan_id)) return undefined;
    return () =>
      router.push({
        pathname: '/categorize',
        params: { key: t.merchant_key!, type: t.type, txn: String(t.id) },
      });
  }

  // Needs attention: transactions to categorize, then budgets that are over their limit.
  const attention: AttentionItem[] = [];
  const pending = txns.filter((t) => t.needs_review === 1);
  if (pending.length > 0) {
    const oldest = pending.reduce((a, b) => (a.occurred_at < b.occurred_at ? a : b));
    const weekday = new Date(oldest.occurred_at).toLocaleDateString('en-US', { weekday: 'long' });
    attention.push({
      key: 'review', icon: 'pricetag', tone: 'amber', title: `${pending.length} to categorize`,
      subtitle: `Oldest from ${weekday}`, button: 'Review all', onPress: () => router.push('/review'),
    });
  }
  budgets.filter((b) => b.status === 'over').forEach((b) => {
    attention.push({
      key: `budget-${b.categoryId ?? 'overall'}`, icon: 'alert-circle', tone: 'red',
      title: `${b.name} over by ${inr(b.spent - b.limit)}`,
      subtitle: `${inr(b.spent)} of ${inr(b.limit)} this month`,
      button: 'View budget', onPress: () => router.push('/budgets'),
    });
  });

  const header = (
    <ScreenHeader
      band title="Home" eyebrow={dateLine()}
      right={(
        <HeaderButton label="Settings" onPress={() => router.push('/settings')}>
          <Ionicons name="options" size={22} color={C.text as string} />
        </HeaderButton>
      )}
    >
      <SyncLine lastSynced={lastSynced} lastNew={lastNew} checking={refreshing} onPress={onRefresh} />
    </ScreenHeader>
  );

  const cardsTile = (
    <View style={styles.tileCol}>
      <SectionTitle>Credit cards</SectionTitle>
      <PressableScale onPress={() => router.push('/cards')}>
        <Card style={styles.tile}>
          <Text style={styles.tileBig} numberOfLines={1} adjustsFontSizeToFit>{inr(cardsSpent)}</Text>
          <Text style={styles.small}>spent this month</Text>
          <Text style={styles.tileLine} numberOfLines={1}>
            {accountLabel(cards[0]?.bank, 'card', cards[0]?.last4)}
            {cards.length > 1 ? ` +${cards.length - 1}` : ''}
          </Text>
        </Card>
      </PressableScale>
    </View>
  );

  const toGet = stats.people.filter((p) => p.net > 0).length;
  const toPay = stats.people.filter((p) => p.net < 0).length;
  const peopleWord = (n: number) => (n === 0 ? 'no one' : `${n} ${n === 1 ? 'person' : 'people'}`);
  const due = stats.nextDue;
  const dueDays = due ? daysUntil(due.due, todayStr) : 0;
  const dueText = due
    ? `${due.direction === 'lent' ? due.person + ' to pay you' : 'You pay ' + due.person} ${inr(due.amount)} · ${
      dueDays < 0 ? `overdue by ${-dueDays} ${dueDays === -1 ? 'day' : 'days'}`
        : dueDays === 0 ? 'due today' : `due in ${dueDays} ${dueDays === 1 ? 'day' : 'days'}`}`
    : null;
  const ledgerEmpty = stats.lent.outstanding === 0 && stats.borrowed.outstanding === 0;

  // The compact version, shown beside the credit-cards tile when both are on Home.
  const ledgerTile = (
    <View style={styles.tileCol}>
      <SectionTitle>Lend & borrow</SectionTitle>
      <PressableScale onPress={() => router.push('/ledger')}>
        <Card style={styles.tile}>
          {ledgerEmpty ? (
            <Text style={styles.muted}>Track money you lent or borrowed.</Text>
          ) : (
            <>
              <Text style={styles.small}>To get · {peopleWord(toGet)}</Text>
              <Text style={[styles.tileBig, { color: C.green }]} numberOfLines={1} adjustsFontSizeToFit>
                {inr(stats.lent.outstanding)}
              </Text>
              <Text style={styles.small}>You owe</Text>
              <Text
                style={[styles.tileBig, stats.borrowed.outstanding === 0 && { color: C.muted }]}
                numberOfLines={1} adjustsFontSizeToFit
              >
                {inr(stats.borrowed.outstanding)}
              </Text>
            </>
          )}
        </Card>
      </PressableScale>
    </View>
  );

  const blocks: Record<string, (i: number) => ReactNode> = {
    attention: (i) => (attention.length > 0 ? <AttentionPager items={attention} index={i} /> : null),
    month: (i) => (
      <HomeCard title="This month" action="Insights" index={i} onPress={() => router.navigate('/insights')}>
        <View style={styles.spread}>
          <Text style={styles.small}>Spent so far</Text>
          <Text style={styles.small}>Day {day} of {daysInMonth} · {daysInMonth - day} days left</Text>
        </View>
        <AnimatedNumber value={summary.spent} format={inr} style={styles.big} />
        <ProgressBar pct={spentPct} color={spentPct > 1 ? C.red : C.spend} />
        <Text style={styles.muted}>
          {summary.income > 0
            ? `${Math.round(spentPct * 100)}% of this month's income spent`
            : 'No income recorded this month'}
        </Text>
        <View style={styles.statRow}>
          <Stat label="Income" value={inr(summary.income)} />
          <Stat
            label="Net" color={summary.net < 0 ? C.red : C.green}
            value={`${summary.net < 0 ? '−' : '+'}${inr(Math.abs(summary.net))}`}
          />
          <Stat label="Per day" value={inr(Math.round(summary.spent / day))} />
        </View>
      </HomeCard>
    ),
    budgets: (i) => (
      <FadeIn index={i}>
        <Pressable
          onPress={() => router.push('/budgets')} accessibilityRole="button"
          accessibilityLabel={budgets.length > 0 ? 'Budgets, see all' : 'Budgets, set up'}
        >
          <View style={styles.head}>
            <SectionTitle>Budgets</SectionTitle>
            <Text style={styles.action}>
              {budgets.length === 0 ? 'Set up' : budgets.length > 3 ? `See all ${budgets.length}` : 'See all'}
            </Text>
          </View>
        </Pressable>
        {budgets.length === 0 ? (
          <Card style={styles.cardBody}>
            <Text style={styles.muted}>Set a monthly limit and get alerts at 80% and 100%.</Text>
          </Card>
        ) : (
          <View style={styles.rings}>
            {budgets.slice(0, 3).map((b) => (
              <PressableScale key={b.categoryId ?? 'overall'} onPress={() => router.push('/budgets')} style={styles.ringTile}>
                <Card style={styles.ringCard}>
                  <Ring pct={b.pct} color={STATUS[b.status]} />
                  <Text style={styles.ringName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                    {b.name}
                  </Text>
                  <Text
                    style={[styles.ringLeft, b.status !== 'ok' && { color: STATUS[b.status] }]}
                    numberOfLines={1} adjustsFontSizeToFit
                  >
                    {b.status === 'over'
                      ? `${inr(b.spent - b.limit)} over`
                      : `${inr(b.limit - b.spent)} left`}
                  </Text>
                </Card>
              </PressableScale>
            ))}
          </View>
        )}
      </FadeIn>
    ),
    cards: (i) => (cards.length > 0 ? <FadeIn index={i}>{cardsTile}</FadeIn> : null),
    ledger: (i) => (
      <HomeCard title="Lend & borrow" action="Open" index={i} onPress={() => router.push('/ledger')}>
        {ledgerEmpty ? (
          <Text style={styles.muted}>Track money you lent or borrowed.</Text>
        ) : (
          <>
            <View style={styles.ledgerRow}>
              <View style={styles.ledgerSide}>
                <Text style={styles.small}>To get</Text>
                <Text style={[styles.mid, { color: C.green }]} numberOfLines={1} adjustsFontSizeToFit>
                  {inr(stats.lent.outstanding)}
                </Text>
                <Text style={styles.small}>{peopleWord(toGet)}</Text>
              </View>
              <View style={styles.ledgerDivider} />
              <View style={styles.ledgerSide}>
                <Text style={styles.small}>You owe</Text>
                <Text
                  style={[styles.mid, stats.borrowed.outstanding === 0 && { color: C.muted }]}
                  numberOfLines={1} adjustsFontSizeToFit
                >
                  {inr(stats.borrowed.outstanding)}
                </Text>
                <Text style={styles.small}>{peopleWord(toPay)}</Text>
              </View>
            </View>
            {dueText ? (
              <View style={styles.ledgerDue}>
                <Ionicons
                  name={dueDays < 0 ? 'alert-circle' : 'calendar-outline'} size={16}
                  color={(dueDays < 0 ? C.red : C.muted) as string}
                />
                <Text style={[styles.small, dueDays < 0 && { color: C.red }]} numberOfLines={1}>{dueText}</Text>
              </View>
            ) : null}
          </>
        )}
      </HomeCard>
    ),
    topcats: (i) => (topCats.length > 0 ? (
      <HomeCard title="Top categories" action="Insights" index={i} onPress={() => router.navigate('/insights')}>
        <View style={styles.stack} accessibilityLabel="Share of spending by category">
          {topCats.map((c, n) => (
            <View key={c.id} style={{ flex: c.share, backgroundColor: C.chart[n] }} />
          ))}
          <View style={{ flex: Math.max(0, 1 - topCats.reduce((s, c) => s + c.share, 0)), backgroundColor: C.fill }} />
        </View>
        {topCats.map((c, n) => (
          <View key={c.id} style={styles.legend}>
            <View style={[styles.swatch, { backgroundColor: C.chart[n] }]} />
            <Text style={styles.legendName} numberOfLines={1}>{c.name}</Text>
            <Text style={styles.legendPct}>{Math.round(c.share * 100)}%</Text>
            <Text style={styles.legendAmount}>{inr(c.total)}</Text>
          </View>
        ))}
      </HomeCard>
    ) : null),
    accounts: (i) => (accounts.length > 0 ? (
      <HomeCard title="Accounts & cards" action="Insights" index={i} rows onPress={() => router.navigate('/insights')}>
        {accounts.map((a, n) => (
          <View key={a.key} style={[styles.recent, n < accounts.length - 1 && styles.recentLine]}>
            <Bubble icon="card" bg={C.accentBg} fg={C.link} />
            <View style={styles.recentText}>
              <Text style={styles.title} numberOfLines={1}>{a.label}</Text>
              <Text style={styles.small}>
                spent {inr(a.spent)}{a.income > 0 ? ` · in ${inr(a.income)}` : ''}
              </Text>
            </View>
          </View>
        ))}
      </HomeCard>
    ) : null),
    recent: (i) => (
      <HomeCard
        title="Recent" action="See all" index={i} rows
        onPress={() => router.navigate('/transactions')}
      >
        {recent.map((t, n) => (
          <RecentRow key={t.id} t={t} last={n === recent.length - 1} onPress={openTxn(t)} />
        ))}
      </HomeCard>
    ),
  };

  // Credit cards and Lend & borrow sit side by side when both are shown next to each other.
  const visible = layout.filter((l) => l.visible);
  const body: ReactNode[] = [];
  for (let n = 0; n < visible.length; n += 1) {
    const l = visible[n];
    const next = visible[n + 1];
    const pair = (l.id === 'cards' && next?.id === 'ledger') || (l.id === 'ledger' && next?.id === 'cards');
    if (pair && cards.length > 0) {
      body.push(
        <FadeIn key={`${l.id}-pair`} index={n} style={styles.tiles}>
          {l.id === 'cards' ? cardsTile : ledgerTile}
          {l.id === 'cards' ? ledgerTile : cardsTile}
        </FadeIn>,
      );
      n += 1;
    } else {
      body.push(<Fragment key={l.id}>{blocks[l.id](n)}</Fragment>);
    }
  }

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.container} contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator={false}
        {...pull.scrollProps} refreshControl={pull.refreshControl}
      >
        {header}
        {/* New key after each refresh: the cards fade and slide in again. */}
        <View key={round}>
        {loaded && txns.length === 0 ? (
          <HomeCard
            title="Welcome" action="Add a transaction" index={0}
            onPress={() => router.push('/sms')}
          >
            <Text style={styles.muted}>
              No transactions yet. Paste a bank SMS, or set up the Shortcut so new messages are
              saved automatically.
            </Text>
          </HomeCard>
        ) : body}
        </View>
      </ScrollView>
      {pull.indicator}
      <SyncToast
        toast={toast} onDismiss={() => setToast(null)}
        onView={() => { setToast(null); router.navigate('/transactions'); }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { paddingHorizontal: SPACE.lg, paddingBottom: TAB_SPACE },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  attentionHead: { marginTop: SPACE.sm },
  action: { color: C.link, fontSize: 15, marginRight: SPACE.lg, marginBottom: SPACE.sm },
  cardBody: { padding: SPACE.lg, gap: SPACE.sm },
  big: { fontSize: 38, fontWeight: '700', color: C.text },
  mid: { fontSize: 17, fontWeight: '600', color: C.text },
  small: { fontSize: 13, color: C.muted },
  muted: { color: C.muted, fontSize: 14 },
  textBold: { fontSize: 17, fontWeight: '600', color: C.text },
  title: { fontSize: 17, color: C.text },
  spread: { flexDirection: 'row', justifyContent: 'space-between' },
  statRow: {
    flexDirection: 'row', gap: SPACE.md, marginTop: SPACE.xs, paddingTop: SPACE.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border,
  },
  stat: { flex: 1, gap: 2 },
  bubble: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    marginRight: SPACE.md,
  },
  question: { fontSize: 17, fontWeight: '700', color: C.muted },
  pager: { marginHorizontal: -SPACE.lg },
  pagerContent: { paddingHorizontal: SPACE.lg, gap: CARD_GAP },
  attention: { padding: SPACE.lg, gap: SPACE.md, justifyContent: 'space-between' },
  attentionTop: { flexDirection: 'row', alignItems: 'center' },
  attentionText: { flex: 1 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: SPACE.md },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: C.fill },
  dotActive: { width: 22, backgroundColor: C.link },
  rings: { flexDirection: 'row', gap: 10 },
  ringTile: { flex: 1 },
  ringCard: { alignItems: 'center', paddingVertical: SPACE.md, paddingHorizontal: SPACE.sm, gap: 4 },
  ringName: { fontSize: 15, fontWeight: '600', color: C.text, alignSelf: 'stretch', textAlign: 'center' },
  ringLeft: { fontSize: 13, fontWeight: '600', color: C.text, alignSelf: 'stretch', textAlign: 'center' },
  tiles: { flexDirection: 'row', gap: 10 },
  ledgerRow: { flexDirection: 'row', alignItems: 'stretch' },
  ledgerSide: { flex: 1, gap: 2 },
  ledgerDivider: { width: StyleSheet.hairlineWidth, backgroundColor: C.border, marginHorizontal: SPACE.md },
  ledgerDue: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: SPACE.md, paddingTop: SPACE.md,
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  tileCol: { flex: 1 },
  tile: { padding: SPACE.md, gap: 2, minHeight: 104 },
  tileBig: { fontSize: 22, fontWeight: '700', color: C.text },
  tileLine: { fontSize: 15, color: C.text, marginTop: SPACE.xs },
  stack: { flexDirection: 'row', height: 8, borderRadius: 4, overflow: 'hidden', gap: 2 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 32 },
  swatch: { width: 12, height: 12, borderRadius: 3 },
  legendName: { flex: 1, fontSize: 16, color: C.text },
  legendPct: { fontSize: 14, color: C.muted, minWidth: 40, textAlign: 'right' },
  legendAmount: { fontSize: 16, fontWeight: '600', color: C.text, minWidth: 84, textAlign: 'right' },
  recent: {
    flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: SPACE.lg,
    backgroundColor: C.card,
  },
  recentLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  recentText: { flex: 1, marginRight: SPACE.sm },
});
