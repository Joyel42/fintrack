import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Pressable, ScrollView, StyleSheet, Switch, useWindowDimensions, View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Category, ignoreClosed, listCategories, listTransactions, reviewHints, setMerchantDefault,
  setMerchantLabel, setTxnCategory, Txn,
} from '../db/db';
import { accountLabel, formatWhen, inr } from '../format';
import { C, Text, TextInput } from '../theme';
import {
  animateLayout, Button, Card, categoryIcon, FadeIn, ListRow, PressableScale, ProgressBar, RADIUS, SPACE,
} from '../ui';

const MONO = { fontFamily: 'Menlo' } as const; // iOS monospace; the app runs on iPhone

// A category tile: icon above the name. The selected one gets a thick outline and a check,
// the suggested one the word "Suggested" (so neither relies on colour alone).
function Tile(
  { cat, width, selected, suggested, open, onPress }: {
    cat: Category; width: number; selected: boolean; suggested: boolean; open: boolean;
    onPress: () => void;
  },
) {
  const [icon, color] = categoryIcon(cat.name);
  return (
    <PressableScale
      onPress={onPress} label={`${cat.name}${suggested ? ', suggested' : ''}`}
      style={[styles.tile, { width }, open && styles.tileOpen, selected && styles.tileOn]}
    >
      <View style={[styles.tileIcon, { backgroundColor: `${color}22` }]}>
        <Ionicons name={icon} size={22} color={color} />
      </View>
      <Text style={styles.tileName} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{cat.name}</Text>
      {open ? <Ionicons name="chevron-down" size={14} color={C.muted as string} /> : null}
      {suggested ? <Text style={styles.suggested}>Suggested</Text> : null}
      {selected ? (
        <Ionicons name="checkmark-circle" size={18} color={C.link as string} style={styles.check} />
      ) : null}
    </PressableScale>
  );
}

// Walks through the uncategorised transactions one at a time.
export function ReviewFlow() {
  const db = useSQLiteContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenW } = useWindowDimensions();

  const [loaded, setLoaded] = useState(false);
  const [cats, setCats] = useState<Category[]>([]);
  const [queue, setQueue] = useState<Txn[]>([]);
  const [handled, setHandled] = useState(0);
  const skipped = useRef(new Set<number>());
  const [skippedCount, setSkippedCount] = useState(0);

  const [suggestedId, setSuggestedId] = useState<number | null>(null);
  const [olderCount, setOlderCount] = useState(0);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [openParent, setOpenParent] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [useDefault, setUseDefault] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [choosing, setChoosing] = useState(false);

  const current = queue[0] ?? null;

  const refresh = useCallback(async () => {
    const all = await listTransactions(db, true);
    setCats(await listCategories(db)); // before the queue: the suggestion needs the categories
    setQueue(all.filter((t) => !skipped.current.has(t.id)));
    setLoaded(true);
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      refresh().catch(ignoreClosed);
    }, [refresh]),
  );

  // A new transaction on screen: reset the form and look up the suggestion.
  const currentId = current?.id;
  useEffect(() => {
    if (!current) return undefined;
    let live = true;
    setSelectedId(null);
    setOpenParent(null);
    setName('');
    setUseDefault(true);
    setError('');
    setSuggestedId(null);
    setOlderCount(0);
    reviewHints(db, current.merchant_key, current.type, current.id)
      .then((h) => {
        if (!live) return;
        setSuggestedId(h.suggestedId);
        setOlderCount(h.olderCount);
        setSelectedId(h.suggestedId);
        const sug = cats.find((c) => c.id === h.suggestedId);
        setOpenParent(sug?.parent_id ?? null);
      })
      .catch(ignoreClosed);
    return () => {
      live = false;
    };
    // `cats` is only read for the suggestion's parent; reloading it must not reset the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, currentId]);

  const total = handled + queue.length;
  const kind = current?.type === 'credit' ? 'income' : 'expense';
  const parents = cats.filter((c) => (c.kind === kind || c.kind === 'both') && c.parent_id === null);
  const subsOf = (id: number) => cats.filter((c) => c.parent_id === id);
  const selected = cats.find((c) => c.id === selectedId) ?? null;
  const suggestedParent = cats.find((c) => c.id === suggestedId)?.parent_id ?? suggestedId;
  const tileW = Math.floor((screenW - SPACE.lg * 2 - SPACE.sm * 2) / 3);
  const rows = Array.from({ length: Math.ceil(parents.length / 3) }, (_, i) => parents.slice(i * 3, i * 3 + 3));
  const open = openParent !== null ? cats.find((c) => c.id === openParent) ?? null : null;

  function tapParent(c: Category) {
    if (subsOf(c.id).length > 0) {
      animateLayout();
      setOpenParent(openParent === c.id ? null : c.id);
    } else {
      setSelectedId(selectedId === c.id ? null : c.id);
      setOpenParent(null);
    }
  }

  // Jump to a chosen transaction: it goes to the front, the rest keep their order.
  function pick(id: number) {
    animateLayout();
    setQueue((q) => [...q.filter((t) => t.id === id), ...q.filter((t) => t.id !== id)]);
    setChoosing(false);
  }

  function next(wasSkipped: boolean) {
    if (current && wasSkipped) {
      skipped.current.add(current.id);
      setSkippedCount(skipped.current.size);
    }
    animateLayout();
    setHandled((h) => h + 1);
    return refresh();
  }

  async function skip() {
    if (saving) return;
    setSaving(true);
    try {
      await next(true);
    } catch (e) {
      ignoreClosed(e);
    } finally {
      setSaving(false);
    }
  }

  async function save() {
    if (!current || selectedId === null || saving) return;
    setSaving(true);
    try {
      if (name.trim() !== '' && current.merchant_key) {
        const taken = await setMerchantLabel(db, current.merchant_key, name);
        if (taken) {
          setError(`"${name.trim()}" is already used for ${taken.name}.`);
          return;
        }
      }
      await setTxnCategory(db, current.id, selectedId, useDefault);
      // Also files the merchant's other uncategorised payments and pre-fills future ones.
      if (useDefault && current.merchant_key) {
        await setMerchantDefault(db, current.merchant_key, current.type, selectedId);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await next(false);
    } catch (e) {
      ignoreClosed(e);
    } finally {
      setSaving(false);
    }
  }

  async function reviewSkipped() {
    skipped.current.clear();
    setSkippedCount(0);
    setHandled(0);
    await refresh();
  }

  const done = loaded && !current;
  const title = current?.merchant_name ?? 'Unknown';
  const account = current ? accountLabel(current.bank, current.channel, current.last4) : null;
  const credit = current?.type === 'credit';

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + SPACE.sm }]}>
        <View style={styles.headRow}>
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            style={styles.back} accessibilityRole="button" accessibilityLabel="Back to Home"
          >
            <Ionicons name="chevron-back" size={24} color={C.link as string} />
            <Text style={styles.backText}>Home</Text>
          </Pressable>
          {current ? (
            <Pressable
              onPress={() => { animateLayout(); setChoosing(!choosing); }} hitSlop={8}
              style={styles.countBtn} accessibilityRole="button"
              accessibilityLabel={`${handled + 1} of ${total}. Choose which to review`}
            >
              <Text style={styles.count}>{handled + 1} of {total}</Text>
              <Ionicons name={choosing ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted as string} />
            </Pressable>
          ) : null}
        </View>
        <Text style={styles.title} accessibilityRole="header">Review</Text>
        {current ? (
          <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: total, now: handled }}>
            <ProgressBar pct={total > 0 ? handled / total : 0} color={C.link} />
          </View>
        ) : null}
      </View>

      {done ? (
        <View style={styles.clear}>
          <Ionicons name="checkmark-circle" size={56} color={C.green as string} />
          <Text style={styles.clearTitle}>All clear</Text>
          <Text style={styles.clearText}>
            {skippedCount > 0
              ? `Nothing left to review, apart from ${skippedCount} you skipped.`
              : 'Every transaction has a category.'}
          </Text>
          {skippedCount > 0 ? (
            <Button title={`Review ${skippedCount} skipped`} variant="secondary" onPress={reviewSkipped} />
          ) : null}
        </View>
      ) : null}

      {current && choosing ? (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.content}>
          <Text style={styles.section}>CHOOSE ONE TO REVIEW</Text>
          <Card>
            {queue.map((t, i) => (
              <ListRow
                key={t.id} title={t.merchant_name ?? 'Unknown'} last={i === queue.length - 1}
                subtitle={formatWhen(t.occurred_at, !!t.time_assumed)}
                right={
                  <Text style={{ color: t.type === 'credit' ? C.green : C.text, fontWeight: '600', marginRight: SPACE.sm }}>
                    {t.type === 'credit' ? '+' : '-'}{inr(t.amount)}
                  </Text>
                }
                onPress={() => pick(t.id)}
              />
            ))}
          </Card>
          <Text style={styles.meta}>
            Skipped ones stay in To review and come back the next time you open it.
          </Text>
        </ScrollView>
      ) : null}

      {current && !choosing ? (
        <>
          <ScrollView
            style={{ flex: 1 }} contentContainerStyle={styles.content}
            keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets
          >
            <FadeIn key={current.id}>
              <Card style={styles.txnCard}>
                <View style={styles.txnTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.payee} numberOfLines={2}>{title}</Text>
                    <Text style={styles.meta}>
                      {formatWhen(current.occurred_at, !!current.time_assumed)}
                      {' · '}{account ?? 'Manual entry'}
                    </Text>
                  </View>
                  <Text style={[styles.amount, { color: credit ? C.green : C.text }]}>
                    {credit ? '+' : '-'}{inr(current.amount)}
                  </Text>
                </View>
                {current.raw_text ? (
                  <View style={styles.sms}>
                    <Text style={styles.smsText} selectable>{current.raw_text}</Text>
                  </View>
                ) : null}
                {current.merchant_key ? (
                  <View style={styles.nameBox}>
                    <Ionicons name="pencil" size={16} color={C.muted as string} />
                    <TextInput
                      style={styles.nameInput} value={name} placeholder="Name this payee (optional)"
                      onChangeText={(v) => {
                        setName(v);
                        setError('');
                      }}
                      accessibilityLabel="Name this payee, optional" autoCorrect={false}
                      returnKeyType="done"
                    />
                  </View>
                ) : null}
                {error ? (
                  <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text>
                ) : null}
              </Card>
            </FadeIn>

            <Text style={styles.section}>PICK A CATEGORY</Text>
            <View style={styles.gridRows}>
              {rows.map((row, ri) => (
                <View key={ri} style={styles.gridRows}>
                  <View style={styles.grid}>
                    {row.map((c) => (
                      <Tile
                        key={c.id} cat={c} width={tileW}
                        selected={selectedId === c.id || selected?.parent_id === c.id}
                        suggested={suggestedParent === c.id}
                        open={openParent === c.id}
                        onPress={() => tapParent(c)}
                      />
                    ))}
                  </View>
              {open && row.some((c) => c.id === open.id) ? (
                <View style={styles.subs}>
                  <Text style={styles.subTitle}>{open.name} · choose one</Text>
                  <View style={styles.subRow}>
                    <Pressable
                      style={[styles.sub, selectedId === open.id && styles.subOn]}
                      onPress={() => setSelectedId(selectedId === open.id ? null : open.id)}
                      accessibilityRole="button" accessibilityState={{ selected: selectedId === open.id }}
                      accessibilityLabel={`Just ${open.name}`}
                    >
                      {selectedId === open.id ? (
                        <Ionicons name="checkmark" size={16} color={C.link as string} />
                      ) : null}
                      <Text style={[styles.subText, selectedId === open.id && styles.subTextOn]}>
                        Just {open.name}
                      </Text>
                    </Pressable>
                    {subsOf(open.id).map((s) => (
                      <Pressable
                        key={s.id} style={[styles.sub, selectedId === s.id && styles.subOn]}
                        onPress={() => setSelectedId(selectedId === s.id ? null : s.id)}
                        accessibilityRole="button" accessibilityState={{ selected: selectedId === s.id }}
                        accessibilityLabel={`${s.name}${suggestedId === s.id ? ', suggested' : ''}`}
                      >
                        {selectedId === s.id ? (
                          <Ionicons name="checkmark" size={16} color={C.link as string} />
                        ) : null}
                        <Text style={[styles.subText, selectedId === s.id && styles.subTextOn]}>
                          {s.name}{suggestedId === s.id ? ' · Suggested' : ''}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                </View>
              ) : null}
                </View>
              ))}
            </View>

            {selectedId !== null ? (
              <PressableScale
                onPress={() => { animateLayout(); setSelectedId(null); }} label="Clear selection"
                style={styles.clearSel}
              >
                <Ionicons name="close-circle" size={18} color={C.red as string} />
                <Text style={styles.clearSelText}>
                  Clear selection{selected ? ` (${selected.name})` : ''}
                </Text>
              </PressableScale>
            ) : null}

            {current.merchant_key ? (
              <Card style={styles.switchCard}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.switchTitle}>Use for this payee from now on</Text>
                  <Text style={styles.meta}>
                    {!useDefault
                      ? 'Only this payment is filed'
                      : olderCount > 0
                        ? `Also files ${olderCount} older ${olderCount === 1 ? 'one' : 'ones'}`
                        : 'Future payments are filed automatically'}
                  </Text>
                </View>
                <Switch
                  value={useDefault} onValueChange={setUseDefault}
                  accessibilityLabel="Use this category for this payee from now on"
                />
              </Card>
            ) : null}
          </ScrollView>

          <View style={[styles.bar, { paddingBottom: insets.bottom + SPACE.md }]}>
            <Button
              title="Skip" variant="secondary" style={{ flex: 1 }} onPress={skip} disabled={saving}
            />
            <Button
              title="Save & next" style={{ flex: 2 }} onPress={save}
              disabled={selectedId === null || saving}
            />
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.md },
  headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, marginLeft: -SPACE.sm },
  backText: { fontSize: 17, color: C.link },
  count: { fontSize: 15, color: C.muted },
  clearSel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44 },
  clearSelText: { color: C.red, fontSize: 15 },
  countBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 44, justifyContent: 'center' },
  title: { fontSize: 34, fontWeight: '700', marginBottom: SPACE.md },
  content: { padding: SPACE.lg, paddingTop: SPACE.sm, gap: SPACE.sm },
  txnCard: { padding: SPACE.lg, gap: SPACE.md },
  txnTop: { flexDirection: 'row', alignItems: 'flex-start', gap: SPACE.md },
  payee: { fontSize: 20, fontWeight: '600' },
  meta: { fontSize: 13, color: C.muted, marginTop: 2 },
  amount: { fontSize: 24, fontWeight: '700' },
  sms: { backgroundColor: C.tint, borderRadius: RADIUS.md, padding: SPACE.md },
  smsText: { ...MONO, fontSize: 13, color: C.text2 },
  nameBox: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, backgroundColor: C.tint,
    borderRadius: RADIUS.md, paddingHorizontal: SPACE.md, minHeight: 44,
  },
  nameInput: { flex: 1, fontSize: 16, paddingVertical: SPACE.md },
  error: { fontSize: 13, color: C.red },
  section: { fontSize: 13, fontWeight: '600', color: C.muted, letterSpacing: 0.5, marginTop: SPACE.md, marginLeft: SPACE.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  gridRows: { gap: SPACE.sm },
  tile: {
    minHeight: 92, borderRadius: RADIUS.lg, backgroundColor: C.card, alignItems: 'center',
    justifyContent: 'center', padding: SPACE.sm, gap: SPACE.xs,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  tileOn: { borderWidth: 2, borderColor: C.link },
  tileOpen: { borderColor: C.muted },
  tileIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  tileName: { fontSize: 15, fontWeight: '600' },
  suggested: { fontSize: 12, fontWeight: '600', color: C.link },
  check: { position: 'absolute', top: 6, right: 6 },
  subs: { backgroundColor: C.card, borderRadius: RADIUS.lg, padding: SPACE.md, gap: SPACE.sm },
  subTitle: { fontSize: 13, fontWeight: '600', color: C.muted },
  subRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  sub: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.xs, minHeight: 44,
    paddingHorizontal: SPACE.lg, borderRadius: 22, backgroundColor: C.fill,
    borderWidth: 1, borderColor: 'transparent',
  },
  subOn: { backgroundColor: C.accentBg, borderColor: C.link },
  subText: { fontSize: 15 },
  subTextOn: { color: C.link, fontWeight: '600' },
  switchCard: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.lg,
    marginTop: SPACE.md,
  },
  switchTitle: { fontSize: 16 },
  bar: {
    flexDirection: 'row', gap: SPACE.sm, paddingHorizontal: SPACE.lg, paddingTop: SPACE.md,
    backgroundColor: C.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border,
  },
  clear: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.md, padding: SPACE.xl },
  clearTitle: { fontSize: 24, fontWeight: '700' },
  clearText: { fontSize: 15, color: C.muted, textAlign: 'center' },
});
