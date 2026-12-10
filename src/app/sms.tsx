import { useEffect, useState } from 'react';
import { ColorValue, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as Clipboard from 'expo-clipboard';
import DateTimePicker from '@react-native-community/datetimepicker';
import { toLocalIso } from '../filters';
import {
  addManual, BudgetAlert, Category, checkBudgets, getTransaction, IngestResult, ingestSms,
  listCategories,
} from '../db/db';
import { accountLabel, formatWhen, inr } from '../format';
import { captureSms } from '../incoming';
import { alertText, notifyBudgetAlerts } from '../notify';
import { C, Text, TextInput } from '../theme';
import {
  animateLayout, Button, Card, Chip, FadeIn, PressableScale, RADIUS, Segmented, SPACE,
} from '../ui';

type Outcome =
  | {
      kind: 'saved' | 'review'; amount: number; type: 'debit' | 'credit';
      who: string; date: string; account: string | null; alerts: BudgetAlert[];
    }
  | { kind: 'duplicate' }
  | { kind: 'failed' };

const STYLE = {
  saved: { color: C.green, bg: C.greenBg, icon: '✓', title: 'Saved' },
  review: { color: C.amber, bg: C.amberBg, icon: '!', title: 'Saved: needs a category' },
  duplicate: { color: C.text2, bg: C.fill, icon: '=', title: 'Already saved' },
  failed: { color: C.red, bg: C.redBg, icon: '✕', title: 'Not saved' },
} as const;

const MODES = [['manual', 'Manual'], ['sms', 'From SMS']] as const;

// Add a transaction: type it in (Manual) or paste a bank SMS. Also the target of the
// iOS Shortcut deep link (.../sms?text=<message>), which saves straight away.
function FieldIcon(
  { name, tint, bg }: { name: keyof typeof Ionicons.glyphMap; tint: ColorValue; bg: ColorValue },
) {
  return (
    <View style={[styles.fieldIcon, { backgroundColor: bg }]}>
      <Ionicons name={name} size={18} color={tint as string} />
    </View>
  );
}

export default function SmsScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const { text: incoming } = useLocalSearchParams<{ text?: string }>();
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [mode, setMode] = useState<'manual' | 'sms'>('manual');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [when, setWhen] = useState(() => new Date());
  const [note, setNote] = useState('');
  const [direction, setDirection] = useState<'debit' | 'credit'>('debit');
  const [categories, setCategories] = useState<Category[]>([]);
  const [recent, setRecent] = useState<number[]>([]);
  const [categoryId, setCategoryId] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listCategories(db).then(setCategories).catch(() => {});
    db.getAllAsync<{ category_id: number }>(
      `SELECT category_id FROM transactions WHERE category_id IS NOT NULL
       GROUP BY category_id ORDER BY MAX(occurred_at) DESC LIMIT 5`,
    ).then((r) => setRecent(r.map((x) => x.category_id))).catch(() => {});
  }, [db]);

  // "Parent › Sub" for sub-categories, as elsewhere in the app.
  function categoryName(id: number): string {
    const c = categories.find((x) => x.id === id);
    if (!c) return '';
    const p = c.parent_id ? categories.find((x) => x.id === c.parent_id) : null;
    return p ? `${p.name} › ${c.name}` : c.name;
  }

  // Pasted text is saved here. A Shortcut link is saved by captureSms (see incoming.ts),
  // which may already have run before this screen opened.
  async function submit(message: string, fromLink = false) {
    if (!message.trim()) return;
    const res = fromLink ? await captureSms(message) : await ingestSms(db, message);
    show(res, !fromLink);
  }

  function show(res: IngestResult, notify: boolean) {
    animateLayout();
    if (res.status === 'added') {
      setOutcome({
        kind: res.needsReview ? 'review' : 'saved',
        amount: res.parsed.amount,
        type: res.parsed.type,
        who: res.merchantName ?? res.parsed.counterparty ?? 'Unspecified',
        date: formatWhen(res.occurredAt, res.timeAssumed),
        account: accountLabel(res.parsed.bank, res.parsed.channel, res.parsed.last4 ?? null),
        alerts: res.alerts,
      });
      if (notify) notifyBudgetAlerts(res.alerts);
      setText('');
    } else {
      setOutcome({ kind: res.status === 'duplicate' ? 'duplicate' : 'failed' });
    }
  }

  async function submitManual() {
    const value = Number(amount);
    if (saving || !value || value <= 0) return;
    setSaving(true);
    try {
      const id = await addManual(db, value, merchant, categoryId, direction, toLocalIso(when), note);
      const t = await getTransaction(db, id);
      const alerts = direction === 'debit' ? await checkBudgets(db, id) : [];
      animateLayout();
      setOutcome({
        kind: t?.needs_review ? 'review' : 'saved',
        amount: value,
        type: direction,
        who: t?.merchant_name ?? 'Unspecified',
        date: formatWhen(t?.occurred_at ?? new Date().toISOString().slice(0, 19), false),
        account: 'Manual entry',
        alerts,
      });
      notifyBudgetAlerts(alerts);
      setAmount('');
      setMerchant('');
      setNote('');
      setWhen(new Date());
      setCategoryId(null);
      setPicking(false);
    } finally {
      setSaving(false);
    }
  }

  // Categories offered for the chosen direction: expense for debit, income for credit.
  const kind = direction === 'debit' ? 'expense' : 'income';
  const choices = categories.filter((c) => c.kind === kind);
  const recentChoices = recent.filter((id) => categories.find((c) => c.id === id)?.kind === kind);

  function changeDirection(next: 'debit' | 'credit') {
    const nextKind = next === 'debit' ? 'expense' : 'income';
    const chosen = categories.find((c) => c.id === categoryId);
    if (chosen && chosen.kind !== nextKind) setCategoryId(null);
    setDirection(next);
  }

  useEffect(() => {
    if (incoming) submit(incoming, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incoming]);

  const s = outcome ? STYLE[outcome.kind] : null;
  const detail =
    outcome && (outcome.kind === 'saved' || outcome.kind === 'review') ? outcome : null;

  return (
    <ScrollView
      style={{ backgroundColor: C.bg }}
      contentContainerStyle={styles.container}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      {incoming !== undefined && !incoming.trim() && !outcome ? (
        <FadeIn>
          <Card style={[styles.result, { backgroundColor: STYLE.failed.bg }]}>
            <Text style={[styles.cardTitle, { color: STYLE.failed.color }]}>
              ✕ No message received
            </Text>
            <Text style={styles.note}>
              The link opened this screen but the message text was empty. In the Shortcut, check
              that the URL Encode output is placed right after text= in the Open URL action.
            </Text>
          </Card>
        </FadeIn>
      ) : null}

      {outcome && s ? (
        <FadeIn>
          <Card style={[styles.result, { backgroundColor: s.bg }]}>
            <View style={styles.cardHead}>
              <View style={[styles.badge, { backgroundColor: s.color }]}>
                <Text style={styles.badgeText}>{s.icon}</Text>
              </View>
              <Text style={[styles.cardTitle, { color: s.color }]}>{s.title}</Text>
            </View>
            {detail ? (
              <View style={styles.detail}>
                <Text style={[styles.amount, detail.type === 'credit' && { color: C.green }]}>
                  {detail.type === 'credit' ? '+' : '-'}{inr(detail.amount)}
                </Text>
                <Text style={styles.who}>
                  {detail.type === 'credit' ? 'from' : 'to'} {detail.who}
                </Text>
                <Text style={styles.date}>
                  {detail.date}{detail.account ? ` · ${detail.account}` : ''}
                </Text>
              </View>
            ) : null}
            {detail && detail.alerts.length > 0 ? (
              <View style={{ gap: 8 }}>
                {detail.alerts.map((a) => {
                  const t = alertText(a);
                  const over = a.level === 'over';
                  return (
                    <View
                      key={a.name}
                      style={[styles.alert, { backgroundColor: over ? C.redBg : C.amberBg }]}
                    >
                      <Text style={[styles.alertTitle, { color: over ? C.red : C.amber }]}>
                        {over ? '✕ ' : '⚠ '}{t.title}
                      </Text>
                      <Text style={styles.small}>{t.body}</Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
            {outcome.kind === 'duplicate' ? (
              <Text style={styles.note}>This transaction is already in your list.</Text>
            ) : null}
            {outcome.kind === 'failed' ? (
              <Text style={styles.note}>
                The message format isn't recognised yet. Nothing was saved.
              </Text>
            ) : null}
            {outcome.kind === 'failed' && incoming ? (
              <Text style={styles.small} selectable>
                Received text: {JSON.stringify(incoming)}
              </Text>
            ) : null}
            <View style={styles.actions}>
              {outcome.kind === 'review' ? (
                <Button
                  title="Categorise now" style={styles.action}
                  onPress={() => router.push('/review')}
                />
              ) : null}
              <Button
                title={outcome.kind === 'failed' ? 'Try again' : 'Add another'}
                style={styles.action} variant="secondary"
                onPress={() => {
                  animateLayout();
                  if (outcome.kind === 'failed' && incoming === undefined) setMode('sms');
                  setOutcome(null);
                }}
              />
              <Button
                title="View transactions" style={styles.action}
                variant={outcome.kind === 'review' ? 'secondary' : 'primary'}
                onPress={() => router.dismissTo('/transactions')}
              />
            </View>
          </Card>
        </FadeIn>
      ) : null}

      {outcome ? null : (
        <FadeIn>
          <Segmented
            options={MODES} value={mode}
            onChange={(m) => {
              animateLayout();
              setMode(m);
            }}
          />
        </FadeIn>
      )}

      {outcome || mode !== 'manual' ? null : (
        <FadeIn index={1} style={styles.form}>
          <Segmented
            options={[['debit', 'Debit'], ['credit', 'Credit']] as const} value={direction}
            onChange={changeDirection}
          />
          <View style={styles.amountBox}>
            <View style={styles.amountRow}>
              <Text style={styles.big}>₹</Text>
              <TextInput
                style={[styles.big, styles.bigInput]} placeholder="0" keyboardType="decimal-pad"
                value={amount} onChangeText={setAmount} accessibilityLabel="Amount in rupees"
                selectionColor={C.btn as string} autoFocus
              />
            </View>
            <Text style={styles.small}>Amount</Text>
          </View>
          <Card>
            <View style={[styles.fieldRow, styles.line]}>
              <FieldIcon name="storefront-outline" tint={C.amber} bg={C.amberBg} />
              <Text style={styles.fieldLabel}>Merchant</Text>
              <TextInput
                style={styles.fieldInput} value={merchant} onChangeText={setMerchant}
                placeholder={direction === 'debit' ? 'Paid to' : 'Received from'}
              />
            </View>
            <PressableScale
              onPress={() => { animateLayout(); setPicking((v) => !v); }}
              label="Category"
            >
              <View style={[styles.fieldRow, styles.line]}>
                <FieldIcon name="folder-outline" tint={C.link} bg={C.accentBg} />
                <Text style={styles.fieldLabel}>Category</Text>
                <Text style={styles.fieldValue} numberOfLines={1}>
                  {categoryId ? categoryName(categoryId) : 'Choose'}
                </Text>
                <Ionicons
                  name={picking ? 'chevron-down' : 'chevron-forward'} size={18}
                  color={C.faint as string}
                />
              </View>
            </PressableScale>
            {picking ? (
              <View style={[styles.chips, styles.line, { padding: SPACE.md }]}>
                {choices.map((c) => (
                  <Chip
                    key={c.id} label={categoryName(c.id)} selected={categoryId === c.id}
                    onPress={() => {
                      setCategoryId(categoryId === c.id ? null : c.id);
                      animateLayout();
                      setPicking(false);
                    }}
                  />
                ))}
              </View>
            ) : null}
            <View style={[styles.fieldRow, styles.line]}>
              <FieldIcon name="business-outline" tint={C.link} bg={C.accentBg} />
              <Text style={styles.fieldLabel}>Account</Text>
              <Text style={styles.fieldValue}>Manual entry</Text>
            </View>
            <View style={[styles.fieldRow, styles.line]}>
              <FieldIcon name="calendar-outline" tint={C.red} bg={C.redBg} />
              <Text style={styles.fieldLabel}>Date</Text>
              <DateTimePicker
                mode="datetime" display="compact" value={when} maximumDate={new Date()}
                onChange={(_, d) => {
                  if (d) setWhen(d);
                }}
              />
            </View>
            <View style={styles.fieldRow}>
              <FieldIcon name="document-text-outline" tint={C.muted} bg={C.fill} />
              <Text style={styles.fieldLabel}>Note</Text>
              <TextInput
                style={styles.fieldInput} value={note} onChangeText={setNote} placeholder="Optional"
              />
            </View>
          </Card>
          {recentChoices.length > 0 ? (
            <>
              <Text style={styles.small}>Recent categories</Text>
              <View style={styles.chips}>
                {recentChoices.map((id) => (
                  <Chip
                    key={id} label={categoryName(id)} selected={categoryId === id}
                    onPress={() => setCategoryId(categoryId === id ? null : id)}
                  />
                ))}
              </View>
            </>
          ) : null}
          <Button
            title="Save transaction" onPress={submitManual} disabled={saving || !Number(amount)}
          />
        </FadeIn>
      )}

      {outcome || mode !== 'sms' ? null : (
        <FadeIn index={1} style={styles.form}>
          <TextInput
            style={[styles.field, styles.multiline]} multiline
            placeholder="Paste a bank SMS here"
            value={text} onChangeText={setText}
          />
          <View style={styles.row}>
            <Button
              title="Paste" variant="secondary"
              onPress={async () => setText(await Clipboard.getStringAsync())}
            />
            <Button title="Save" style={{ flex: 1 }} onPress={() => submit(text)} />
          </View>
        </FadeIn>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: SPACE.lg, gap: SPACE.md },
  form: { gap: SPACE.md },
  result: { padding: SPACE.lg, gap: SPACE.md },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  badge: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: C.onStatus, fontWeight: '800', fontSize: 16 },
  cardTitle: { fontSize: 17, fontWeight: '700' },
  detail: { gap: 2 },
  amount: { fontSize: 32, fontWeight: '700', color: C.text },
  who: { fontSize: 17, color: C.text2 },
  date: { fontSize: 14, color: C.muted },
  note: { fontSize: 14, color: C.text2 },
  small: { color: C.text2, fontSize: 13 },
  alert: { borderRadius: RADIUS.md, padding: SPACE.md, gap: 2 },
  alertTitle: { fontWeight: '700', fontSize: 15 },
  actions: { flexDirection: 'row', gap: SPACE.sm, flexWrap: 'wrap' },
  action: { flexGrow: 1 },
  row: { flexDirection: 'row', gap: SPACE.sm },
  amountBox: { alignItems: 'center', paddingVertical: SPACE.lg, gap: 4 },
  amountRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  big: { fontSize: 52, fontWeight: '700', color: C.text },
  bigInput: { minWidth: 60, padding: 0, textAlign: 'center' },
  fieldRow: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 56,
    paddingHorizontal: SPACE.lg,
  },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.border },
  fieldIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  fieldLabel: { fontSize: 16, color: C.muted },
  fieldInput: { flex: 1, fontSize: 16, textAlign: 'right', minHeight: 44 },
  fieldValue: { flex: 1, fontSize: 16, textAlign: 'right' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  field: { backgroundColor: C.card, borderRadius: RADIUS.md, padding: SPACE.md, fontSize: 16 },
  multiline: { minHeight: 120, textAlignVertical: 'top' },
});
