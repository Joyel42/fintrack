import { useCallback, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { rangeFor, toDateStr } from '../../analytics';
import { BudgetLine, budgetLines } from '../../budgets';
import { useDataVersion } from '../../dataVersion';
import {
  CardRow, Category, getOverallBudget, ignoreClosed, importMessageLog, listCards, listCategories,
  listLoans, listMerchantSummaries, listTransactionsBetween,
} from '../../db/db';
import { loanStats, LoanStats } from '../../loanStats';
import { budgetsStatus, cardsStatus, categoriesStatus, loansStatus } from '../../planStatus';
import { ScreenHeader } from '../../components/ScreenHeader';
import { TAB_SPACE } from '../../components/TabBar';
import { C, Text } from '../../theme';
import { Card, FadeIn, ListRow, PressableScale, SectionTitle, SPACE } from '../../ui';

type IconName = keyof typeof Ionicons.glyphMap;

interface Tile {
  icon: IconName;
  title: string;
  status: string;
  route: '/budgets' | '/cards' | '/ledger' | '/categories';
  flag?: boolean; // status needs attention (adds a warning icon, so colour is never the only cue)
}

// Plan: budgets, cards, lending and categories as live tiles, plus ways to bring data in.
export default function Plan() {
  const db = useSQLiteContext();
  const router = useRouter();
  const version = useDataVersion();
  const [lines, setLines] = useState<BudgetLine[]>([]);
  const [cards, setCards] = useState<CardRow[]>([]);
  const [loans, setLoans] = useState<LoanStats | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [people, setPeople] = useState({ count: 0, merged: 0 });

  useFocusEffect(
    useCallback(() => {
      (async () => {
        const today = toDateStr(new Date());
        const categories = await listCategories(db);
        const range = rangeFor('month', today);
        const month = await listTransactionsBetween(db, range.from, range.to);
        setCats(categories);
        setLines(budgetLines(month, categories, await getOverallBudget(db)));
        setCards(await listCards(db, today.slice(0, 7)));
        setLoans(loanStats(await listLoans(db), today));
        const merchants = await listMerchantSummaries(db);
        setPeople({ count: merchants.length, merged: merchants.reduce((s, m) => s + m.alias_count, 0) });
      })().catch(ignoreClosed);
    }, [db, version]),
  );

  // Messages the Shortcut saved to a file while the phone was locked (one per line).
  async function importSavedMessages() {
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['text/plain', '*/*'], copyToCacheDirectory: true,
      });
      if (res.canceled || res.assets.length === 0) return;
      const r = await importMessageLog(db, await new File(res.assets[0].uri).text());
      Alert.alert(
        'Saved messages imported',
        `Added ${r.added}. Already saved ${r.duplicate}. Not recognised ${r.unparsed}.`,
      );
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : String(e));
    }
  }

  function chooseImport() {
    Alert.alert('Import', 'Saved messages or a bank statement', [
      { text: 'Saved messages', onPress: importSavedMessages },
      { text: 'Bank statement', onPress: () => router.push('/import') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  const tiles: Tile[] = [
    {
      icon: 'speedometer', title: 'Budgets', status: budgetsStatus(lines), route: '/budgets',
      flag: lines.some((l) => l.status === 'over'),
    },
    { icon: 'card', title: 'Credit cards', status: cardsStatus(cards), route: '/cards' },
    {
      icon: 'swap-horizontal', title: 'Lend & borrow', route: '/ledger',
      status: loans ? loansStatus(loans) : ' ',
    },
    { icon: 'pricetags', title: 'Categories', status: categoriesStatus(cats), route: '/categories' },
  ];

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="never"
      showsVerticalScrollIndicator={false}
    >
      <ScreenHeader title="Plan" />
      <View style={styles.grid}>
        {tiles.map((t, i) => (
          <FadeIn key={t.title} index={i} style={styles.tileSlot}>
            <PressableScale
              style={styles.tile} label={`${t.title}. ${t.status}`} onPress={() => router.push(t.route)}
            >
              <View style={styles.tileIcon}>
                <Ionicons name={t.icon} size={22} color={C.link as string} />
              </View>
              <Text style={styles.tileTitle}>{t.title}</Text>
              <Text style={styles.tileStatus}>
                {t.flag ? <Ionicons name="warning" size={13} color={C.red as string} /> : null}
                {t.flag ? ' ' : ''}{t.status}
              </Text>
            </PressableScale>
          </FadeIn>
        ))}
      </View>

      <SectionTitle>Bring in data</SectionTitle>
      <FadeIn index={4}>
        <Card>
          <ListRow
            icon="download" iconColor="#1c7ed6" title="Import"
            subtitle="Saved messages or a bank statement" onPress={chooseImport}
          />
          <ListRow
            icon="people" iconColor="#e8590c" title="People & rules" last
            subtitle={`${people.count} ${people.count === 1 ? 'person' : 'people'} · ${people.merged} merged names`}
            onPress={() => router.push('/merchants')}
          />
        </Card>
      </FadeIn>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { paddingHorizontal: SPACE.lg, paddingBottom: TAB_SPACE },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.md, marginTop: SPACE.sm },
  tileSlot: { width: '47.5%', flexGrow: 1 },
  tile: {
    minHeight: 130, padding: SPACE.lg, borderRadius: 16, backgroundColor: C.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, gap: 4,
  },
  tileIcon: {
    width: 40, height: 40, borderRadius: 12, backgroundColor: C.accentBg, alignItems: 'center',
    justifyContent: 'center', marginBottom: SPACE.sm,
  },
  tileTitle: { fontSize: 17, fontWeight: '600' },
  tileStatus: { fontSize: 13, color: C.muted },
});
