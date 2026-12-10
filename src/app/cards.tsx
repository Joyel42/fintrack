import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { CardRow, ignoreClosed, listCards, setCardLimit } from '../db/db';
import { toDateStr } from '../analytics';
import { formatWhen, inr } from '../format';
import { C, Text, TextInput } from '../theme';
import { AnimatedNumber, Button, Card, FadeIn, ProgressBar, SectionTitle } from '../ui';

const INK = C.text;
const INK_2 = C.muted;
const BANKS: Record<string, string> = { HDFC: 'HDFC', FEDERAL: 'Federal', AXIS: 'Axis', SLICE: 'Slice' };

function CreditCard({ card, onSaved }: { card: CardRow; onSaved: () => void }) {
  const db = useSQLiteContext();
  const [limit, setLimit] = useState(card.credit_limit ? String(card.credit_limit) : '');
  const [editing, setEditing] = useState(false);

  const used = card.credit_limit !== null && card.available !== null
    ? Math.max(0, card.credit_limit - card.available)
    : null;
  const pct = used !== null && card.credit_limit ? used / card.credit_limit : null;
  const high = pct !== null && pct >= 0.8;

  return (
    <Card style={styles.card}>
      <SectionTitle>{BANKS[card.bank] ?? card.bank} Card ••{card.last4}</SectionTitle>

      {card.available !== null ? (
        <AnimatedNumber value={card.available} format={inr} style={styles.big} />
      ) : (
        <Text style={styles.big}>—</Text>
      )}
      <Text style={styles.small}>
        {card.available !== null
          ? `available limit, as of ${formatWhen(card.available_at ?? '', false)}`
          : 'available limit: not seen yet. It appears after the next card spend SMS.'}
      </Text>

      {pct !== null && used !== null && card.credit_limit ? (
        <View style={{ gap: 4, marginTop: 6 }}>
          <ProgressBar pct={pct} color={high ? C.amber : C.spend} />
          <Text style={[styles.small, high && { color: C.amber, fontWeight: '600' }]}>
            {high ? '⚠ ' : ''}{Math.round(pct * 100)}% used · {inr(used)} of {inr(card.credit_limit)}
          </Text>
        </View>
      ) : null}

      <View style={styles.facts}>
        <View style={styles.fact}>
          <Text style={styles.small}>Spent this month</Text>
          <Text style={styles.value}>{inr(card.month_spend)}</Text>
        </View>
        <View style={styles.fact}>
          <Text style={styles.small}>Last bill payment</Text>
          <Text style={styles.value}>
            {card.last_payment !== null ? inr(card.last_payment) : '—'}
          </Text>
          {card.last_payment_at ? (
            <Text style={styles.small}>{formatWhen(card.last_payment_at, false)}</Text>
          ) : null}
        </View>
      </View>

      {editing ? (
        <View style={styles.row}>
          <TextInput
            style={styles.input} keyboardType="decimal-pad" placeholder="Total credit limit ₹"
            value={limit} onChangeText={setLimit}
          />
          <Button
            title="Save"
            onPress={async () => {
              await setCardLimit(db, card.bank, card.last4, Number(limit) || null);
              setEditing(false);
              onSaved();
            }}
          />
        </View>
      ) : (
        <Pressable onPress={() => setEditing(true)}>
          <Text style={styles.link}>
            {card.credit_limit ? 'Change total limit' : 'Set total limit to see % used'}
          </Text>
        </Pressable>
      )}
    </Card>
  );
}

export default function Cards() {
  const db = useSQLiteContext();
  const [cards, setCards] = useState<CardRow[] | null>(null);

  const load = useCallback(async () => {
    setCards(await listCards(db, toDateStr(new Date()).slice(0, 7)));
  }, [db]);

  useFocusEffect(
    useCallback(() => {
      load().catch(ignoreClosed);
    }, [load]),
  );

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      {cards && cards.length === 0 ? (
        <Text style={styles.empty}>
          No credit cards yet. A card appears after its first spend SMS or statement import.
        </Text>
      ) : null}
      {(cards ?? []).map((c, i) => (
        <FadeIn key={`${c.bank}${c.last4}${c.credit_limit}${c.available}`} index={i}>
          <CreditCard card={c} onSaved={load} />
        </FadeIn>
      ))}
      <Text style={styles.note}>
        The available limit comes from your card SMS. Statement dates aren't in the messages, so
        spending is shown per calendar month.
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: 16, paddingBottom: 40 },
  card: { paddingHorizontal: 16, paddingBottom: 16, gap: 4 },
  big: { fontSize: 34, fontWeight: '700', color: INK },
  small: { fontSize: 13, color: INK_2 },
  value: { fontSize: 17, fontWeight: '600', color: INK },
  facts: { flexDirection: 'row', gap: 12, marginTop: 10 },
  fact: { flex: 1, backgroundColor: C.tint, borderRadius: 12, padding: 12 },
  row: { flexDirection: 'row', gap: 8, marginTop: 8 },
  input: { flex: 1, backgroundColor: C.tint, borderRadius: 12, padding: 12, fontSize: 16 },
  link: { color: C.link, fontSize: 17, marginTop: 8 },
  empty: { textAlign: 'center', color: INK_2, marginTop: 40 },
  note: { color: INK_2, fontSize: 13, marginTop: 16, marginLeft: 16 },
});
