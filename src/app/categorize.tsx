import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import {
  Category, getMerchantDefaults, getMerchantInfo, ignoreClosed,
  getTransaction, getTxnCategory, listCategories, listMergeTargets, listNames, MerchantInfo, MerchantRow, Txn,
  mergeMerchant, unmergeMerchant, setMerchantDefault, setMerchantLabel, setTxnCategory,
} from '../db/db';
import { accountLabel, formatWhen, inr } from '../format';
import { LoanLinkCard } from '../components/LoanLinkCard';
import { CategoryPicker } from '../components/CategoryPicker';
import { Ionicons } from '@expo/vector-icons';
import { PALETTE } from '../categoryIcons';
import { isCounted } from '../split';
import { C, Text, TextInput } from '../theme';
import {
  animateLayout, Button, Card, FadeIn, ListRow, PressableScale, SectionTitle, SPACE,
} from '../ui';

// "credit|1013|2026-12-07T00:00:00" -> "Last: received ₹1,013 on 7 Dec"
function lastText(last: string): string {
  const [type, amount, at] = last.split('|');
  const day = new Date(at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `Last: ${type === 'credit' ? 'received' : 'paid'} ${inr(Number(amount))} on ${day}`;
}

// Edit a merchant: set a label, change its category (for all its payments or
// just the one you tapped), see every name it has appeared under in SMS, or
// merge another name into it.
export default function Categorize() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { key, type, txn } = useLocalSearchParams<{ key: string; type: string; txn?: string }>();
  const txnId = txn ? Number(txn) : null;

  const [cats, setCats] = useState<Category[]>([]);
  const [info, setInfo] = useState<MerchantInfo>({ name: '', label: null });
  const [label, setLabel] = useState('');
  const [names, setNames] = useState<MerchantRow[]>([]);
  // The label is read-only until you tap Edit.
  const [editingLabel, setEditingLabel] = useState(false);
  const [defaults, setDefaults] = useState<{ pay: number | null; receive: number | null }>({
    pay: null, receive: null,
  });
  const [txnCat, setTxnCat] = useState<number | null>(null);
  const [txnInfo, setTxnInfo] = useState<Txn | null>(null);
  // Tapping the selected category only deselects it on screen; nothing is saved
  // until you pick another one or use Clear selection, so going back keeps the old one.
  const [deselected, setDeselected] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [loanOpen, setLoanOpen] = useState(false);
  const [merging, setMerging] = useState(false);
  const [query, setQuery] = useState('');
  const [targets, setTargets] = useState<MerchantRow[]>([]);

  const shownName = info.label ?? info.name;
  const direction: 'debit' | 'credit' = type === 'credit' ? 'credit' : 'debit';

  function nameOf(id: number | null): string | null {
    const c = cats.find((x) => x.id === id);
    if (!c) return null;
    const par = c.parent_id ? cats.find((x) => x.id === c.parent_id) : undefined;
    return par ? `${par.name} › ${c.name}` : c.name;
  }


  async function load() {
    setCats(await listCategories(db));
    if (!key) return;
    const i = await getMerchantInfo(db, key);
    setInfo(i);
    setLabel(i.label ?? '');
    setNames(await listNames(db, key));
    setDefaults(await getMerchantDefaults(db, key));
    if (txnId !== null) {
      setTxnCat(await getTxnCategory(db, txnId));
      setTxnInfo(await getTransaction(db, txnId));
    }
  }

  useEffect(() => {
    load().catch(ignoreClosed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, txnId]);

  useEffect(() => {
    let alive = true;
    if (merging && key) {
      listMergeTargets(db, key, query).then((r) => {
        if (alive) setTargets(r);
      }).catch(ignoreClosed);
    }
    return () => {
      alive = false;
    };
  }, [merging, query, key, db]);

  async function saveLabel() {
    const clash = await setMerchantLabel(db, key, label);
    if (clash) {
      Alert.alert(
        'Name already used',
        `"${label.trim()}" is already the name of ${clash.name}. Names must be unique. ` +
          'If it is the same person, add that UPI ID to them instead.',
      );
      return;
    }
    animateLayout();
    await load();
    setEditingLabel(false);
  }

  function startEditLabel() {
    animateLayout();
    setLabel(info.label ?? '');
    setEditingLabel(true);
  }

  function cancelEditLabel() {
    animateLayout();
    setLabel(info.label ?? '');
    setEditingLabel(false);
  }

  async function removeLabel() {
    await setMerchantLabel(db, key, '');
    setLabel('');
    animateLayout();
    await load();
  }

  // Merchants screen: one default per direction (paid / received).
  function defaultBlock(title: string, dir: 'debit' | 'credit', kind: 'expense' | 'income') {
    const id = dir === 'credit' ? defaults.receive : defaults.pay;
    return (
      <FadeIn key={dir} index={dir === 'credit' ? 1 : 0}>
        <SectionTitle>{title}</SectionTitle>
        <Card style={styles.pad}>
          <Text style={styles.current}>
            Current: <Text style={styles.currentValue}>{nameOf(id) ?? 'none (stays in To review)'}</Text>
          </Text>
          <CategoryPicker
            cats={cats}
            kind={kind}
            selectedId={id}
            onPick={async (c) => {
              await setMerchantDefault(db, key, dir, c);
              await load();
            }}
          />
          {id !== null ? (
            <PressableScale
              onPress={async () => {
                await setMerchantDefault(db, key, dir, null);
                await load();
              }}
            >
              <Text style={styles.remove}>Remove default</Text>
            </PressableScale>
          ) : null}
        </Card>
      </FadeIn>
    );
  }

  function confirmUnmerge(n: MerchantRow) {
    Alert.alert(
      'Remove this name?',
      `"${n.name}" is taken out of "${shownName}" and becomes its own merchant again, with the ` +
        'payments that used this name.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            animateLayout();
            await unmergeMerchant(db, n.key);
            await load();
          },
        },
      ],
    );
  }

  function confirmMerge(target: MerchantRow) {
    Alert.alert(
      'Add this name?',
      `All payments of "${target.name}", past and future, will show as "${shownName}". ` +
        'You can remove the name again later.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add name',
          onPress: async () => {
            animateLayout();
            await mergeMerchant(db, target.key, key);
            setMerging(false);
            setQuery('');
            await load();
          },
        },
      ],
    );
  }

  // Opened from a transaction: only choose its category. Select one, tap it again
  // to deselect, or clear the selection; either way it goes back to To review.
  if (txnId !== null) {
    // Borrowed money, and paying it back, is not spending or income: no category needed.
    const noCategory = !!txnInfo?.loan_id && !isCounted(txnInfo);
    return (
      <ScrollView
        style={{ backgroundColor: C.bg }}
        contentContainerStyle={styles.container}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        {txnInfo ? (
          <>
            <FadeIn>
              <View style={styles.hero}>
                <Text
                  style={[styles.heroAmount, { color: txnInfo.type === 'credit' ? C.green : C.text }]}
                  accessibilityLabel={`${txnInfo.type === 'credit' ? 'Received' : 'Paid'} ${inr(txnInfo.amount)}`}
                >
                  {txnInfo.type === 'credit' ? '+' : '\u2212'}{inr(txnInfo.amount)}
                </Text>
                <Text style={styles.heroSub}>
                  {txnInfo.type === 'credit' ? 'Credited' : 'Debited'}
                  {txnInfo.channel && ['upi', 'card', 'mandate'].includes(txnInfo.channel)
                    ? ` · ${txnInfo.channel.toUpperCase()}` : ''}
                </Text>
              </View>
            </FadeIn>
            <FadeIn index={1}>
              <Card>
                <ListRow
                  icon="storefront" iconColor={PALETTE.orange} title="Person"
                  right={<Text style={styles.value} numberOfLines={1}>{txnInfo.merchant_name ?? shownName}</Text>}
                />
                {txnInfo.sms_name && txnInfo.sms_name !== (txnInfo.merchant_name ?? shownName) ? (
                  <ListRow
                    icon="at" iconColor={PALETTE.grey}
                    title={txnInfo.sms_name.includes('@') ? 'UPI ID' : 'Merchant'}
                    right={<Text style={styles.value} numberOfLines={1}>{txnInfo.sms_name}</Text>}
                  />
                ) : null}
                {noCategory ? null : (
                  <ListRow
                    icon="folder" iconColor={PALETTE.blue} title="Category"
                    right={
                      <Text style={styles.value} numberOfLines={1}>
                        {deselected ? 'None' : nameOf(txnCat) ?? 'To review'}
                      </Text>
                    }
                    onPress={() => { animateLayout(); setPickerOpen(!pickerOpen); }}
                  />
                )}
                <ListRow
                  icon="business" iconColor={PALETTE.blue} title="Account"
                  right={
                    <Text style={styles.value} numberOfLines={1}>
                      {accountLabel(txnInfo.bank, txnInfo.channel, txnInfo.last4) ?? 'Manual entry'}
                    </Text>
                  }
                />
                <ListRow
                  icon="calendar" iconColor={PALETTE.pink} title="Date" last={!txnInfo.note}
                  right={
                    <Text style={styles.value} numberOfLines={1}>
                      {formatWhen(txnInfo.occurred_at, txnInfo.time_assumed === 1)}
                    </Text>
                  }
                />
                {txnInfo.note ? (
                  <ListRow
                    icon="document-text" iconColor={PALETTE.grey} title="Note" last
                    right={<Text style={styles.value} numberOfLines={2}>{txnInfo.note}</Text>}
                  />
                ) : null}
              </Card>
              {txnInfo.time_assumed === 1 ? (
                <Text style={styles.footer}>Time in brackets is when the message reached the app.</Text>
              ) : null}
            </FadeIn>

            {noCategory ? null : (pickerOpen || txnCat === null || deselected) ? (
              <FadeIn index={2}>
                <SectionTitle>Pick a category</SectionTitle>
                <Card style={styles.pad}>
                  {deselected ? (
                    <Text style={styles.hint}>
                      Pick another category, or go back to keep {nameOf(txnCat)}. Use Clear selection to move
                      it to To review.
                    </Text>
                  ) : null}
                  <CategoryPicker
                    cats={cats}
                    kind={direction === 'credit' ? 'income' : 'expense'}
                    selectedId={deselected ? null : txnCat}
                    onPick={async (id) => {
                      if (!deselected && id === txnCat) {
                        setDeselected(true);
                        return;
                      }
                      await setTxnCategory(db, txnId, id);
                      setDeselected(false);
                      setPickerOpen(false);
                      await load();
                    }}
                  />
                  {txnCat !== null ? (
                    <PressableScale
                      onPress={async () => {
                        await setTxnCategory(db, txnId, null);
                        setDeselected(false);
                        await load();
                      }}
                    >
                      <Text style={styles.remove}>Clear selection</Text>
                    </PressableScale>
                  ) : null}
                </Card>
              </FadeIn>
            ) : null}

            {txnInfo.raw_text ? (
              <FadeIn index={3}>
                <SectionTitle>Message</SectionTitle>
                <View style={styles.smsBox}>
                  <Text style={styles.smsText} selectable>{txnInfo.raw_text}</Text>
                </View>
              </FadeIn>
            ) : null}

            {/* Optional and low-key: a plain text row, opened only when wanted. */}
            <FadeIn index={4}>
              {loanOpen || txnInfo.loan_id || txnInfo.split_share != null ? (
                <Card style={{ marginTop: SPACE.lg }}>
                  <LoanLinkCard txn={txnInfo} onChanged={() => { load().catch(ignoreClosed); }} />
                </Card>
              ) : (
                <PressableScale
                  onPress={() => { animateLayout(); setLoanOpen(true); }}
                  label="Mark as lent, split or borrowed, optional"
                >
                  <View style={styles.optionalRow}>
                    <Ionicons name="swap-horizontal" size={16} color={C.muted as string} />
                    <Text style={styles.optionalText}>
                      {txnInfo.type === 'debit' ? 'Lent or split this?' : 'Borrowed or got repaid?'}
                      {' '}Mark it (optional)
                    </Text>
                  </View>
                </PressableScale>
              )}
            </FadeIn>
            <Text style={styles.footer}>Names, defaults and merging are in Manage → People.</Text>
          </>
        ) : (
          <Text style={styles.title}>{shownName}</Text>
        )}
      </ScrollView>
    );
  }

  return (
    <ScrollView
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={styles.title}>{shownName}</Text>

      <SectionTitle>Name</SectionTitle>
      <FadeIn>
        <Card style={styles.pad}>
          {editingLabel ? (
            <>
              <TextInput
                style={styles.searchInput} value={label} onChangeText={setLabel}
                placeholder={info.name} autoFocus
              />
              <View style={styles.row}>
                <Button title="Cancel" variant="secondary" onPress={cancelEditLabel} style={{ flex: 1 }} />
                <Button title="Save" onPress={saveLabel} style={{ flex: 1 }} />
              </View>
              <Text style={styles.hint}>
                Shown everywhere instead of the UPI ID or name in the message. Save it empty to show the message's own name.
              </Text>
            </>
          ) : (
            <>
              {/* Name and Edit share one line; the hint sits below at full width, so the
                  button lines up with the name instead of floating beside the hint. */}
              <View style={styles.row}>
                <Text style={[styles.labelValue, { flex: 1 }]} numberOfLines={2}>{info.label ?? info.name}</Text>
                <Button
                  title="Edit" variant="secondary" onPress={startEditLabel}
                  style={styles.smallBtn}
                />
              </View>
              <Text style={styles.hint}>
                {info.label ? `Name you set. The message shows: ${info.name}` : 'No name set: the UPI ID or name from the message is shown.'}
              </Text>
              {info.label ? (
                <PressableScale onPress={removeLabel}>
                  <Text style={styles.remove}>Remove name</Text>
                </PressableScale>
              ) : null}
            </>
          )}
        </Card>
      </FadeIn>

      <SectionTitle>UPI IDs & names</SectionTitle>
      <FadeIn index={1}>
        <Card>
          {names.map((n, i) => (
            <ListRow
              key={n.key} title={n.name} last={i === names.length - 1}
              right={n.key !== key ? (
                <PressableScale onPress={() => confirmUnmerge(n)}>
                  <Text style={[styles.link, { color: C.red }]}>Remove</Text>
                </PressableScale>
              ) : undefined}
            />
          ))}
        </Card>
      </FadeIn>

      <Text style={styles.footer}>
        Used when a transaction has no category of its own. With no default, it stays in
        To review. Transactions that already have a category are never changed.
      </Text>
      {defaultBlock('Default when I pay', 'debit', 'expense')}
      {defaultBlock('Default when I receive', 'credit', 'income')}

      {key.startsWith('unspecified') ? null : <SectionTitle>Add another UPI ID</SectionTitle>}
      {key.startsWith('unspecified') ? null : !merging ? (
        <Card style={styles.pad}>
          <PressableScale
            onPress={() => {
              animateLayout();
              setMerging(true);
            }}
          >
            <Text style={styles.link}>Add another UPI ID or name…</Text>
          </PressableScale>
        </Card>
      ) : (
        <Card style={styles.pad}>
          <Text style={styles.hint}>
            Pick the name to add. Its payments will show as {shownName}:
          </Text>
          <TextInput
            style={styles.searchInput} placeholder="Search people" value={query}
            onChangeText={setQuery} autoFocus
          />
          {targets.length === 0 ? <Text style={styles.hint}>No matches.</Text> : null}
          {targets.map((t) => (
            <PressableScale key={t.key} style={styles.target} onPress={() => confirmMerge(t)}>
              <Text style={styles.targetText}>{t.name}</Text>
              {t.last ? <Text style={styles.hint}>{lastText(t.last)}</Text> : null}
              {t.seen && t.seen !== t.name ? (
                <Text style={styles.hint}>Seen as: {t.seen}</Text>
              ) : null}
            </PressableScale>
          ))}
        </Card>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingBottom: 40 },
  pad: { padding: 16, gap: 10 },
  labelValue: { fontSize: 17, fontWeight: '600' },
  smallBtn: { paddingVertical: 8, paddingHorizontal: 18 },
  title: { fontSize: 20, fontWeight: '700' },
  summaryTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  hero: { alignItems: 'center', paddingVertical: SPACE.lg, gap: 4 },
  heroAmount: { fontSize: 40, fontWeight: '700' },
  heroSub: { fontSize: 15, color: C.muted },
  value: { fontSize: 16, color: C.text, maxWidth: 200, textAlign: 'right' },
  optionalRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 14, marginTop: SPACE.md,
  },
  optionalText: { fontSize: 14, color: C.muted },
  smsBox: { backgroundColor: C.fill, borderRadius: 12, padding: 12 },
  smsText: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 19, color: C.text },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  input: { flex: 1, backgroundColor: C.fill, borderRadius: 12, padding: 12, fontSize: 16 },
  searchInput: { backgroundColor: C.fill, borderRadius: 12, padding: 12, fontSize: 16 },
  link: { color: C.link, fontSize: 16 },
  hint: { color: C.muted, fontSize: 13 },
  footer: { color: C.muted, fontSize: 13, marginTop: 8, marginHorizontal: 16 },
  detailAmount: { fontSize: 22, fontWeight: '700' },
  detailLine: { fontSize: 14, color: C.muted },
  current: { color: C.muted, fontSize: 14 },
  currentValue: { color: C.text, fontWeight: '600' },
  remove: { color: C.red, fontSize: 16 },
  target: { backgroundColor: C.tint, borderRadius: 12, padding: 12, gap: 2 },
  targetText: { fontSize: 17 },
});
