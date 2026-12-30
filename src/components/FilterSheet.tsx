import { ReactNode, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DateRange, Preset, rangeFor, toDateStr } from '../analytics';
import type { Category, MerchantSummary } from '../db/db';
import { boundsOf, presetOfBounds, rangeOptions } from '../dateRange';
import { EMPTY_FILTER, toLocalIso, TxnFilter } from '../filters';
import { C, Text, TextInput } from '../theme';
import { animateLayout, Button, Card, Chip, ListRow, PressableScale, SPACE } from '../ui';
import { DateRangeControl } from './DateRangeControl';

interface Props {
  visible: boolean;
  cats: Category[];
  merchants: MerchantSummary[];
  accounts: ReadonlyArray<readonly [string, string]>; // [accountKey, label]
  value: TxnFilter;
  onApply: (f: TxnFilter) => void;
  onClose: () => void;
}

type SectionId = 'date' | 'account' | 'category' | 'tag' | 'person';

function toggle<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

// A collapsed row with a one-line summary; tap to expand. Keeps the sheet short.
function Section(
  { title, summary, open, onToggle, children }: {
    title: string; summary: string; open: boolean; onToggle: () => void; children: ReactNode;
  },
) {
  return (
    <Card style={styles.section}>
      <PressableScale
        onPress={onToggle} label={`${title}, ${summary}`}
      >
        <View style={styles.sectionHead}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={[styles.sectionSummary, summary !== 'Any' && { color: C.link }]} numberOfLines={1}>
            {summary}
          </Text>
          <Ionicons
            name={open ? 'chevron-up' : 'chevron-down'} size={18} color={C.muted as string}
          />
        </View>
      </PressableScale>
      {open ? <View style={styles.sectionBody}>{children}</View> : null}
    </Card>
  );
}

function SearchBox({ value, onChange, placeholder }: {
  value: string; onChange: (s: string) => void; placeholder: string;
}) {
  return (
    <TextInput
      style={styles.input} placeholder={placeholder} value={value} onChangeText={onChange}
      autoCorrect={false} clearButtonMode="while-editing"
    />
  );
}

export function FilterSheet({ visible, cats, merchants, accounts, value, onApply, onClose }: Props) {
  const today = toDateStr(new Date());
  const [draft, setDraft] = useState<TxnFilter>(value);
  const [open, setOpen] = useState<SectionId | null>(null);
  const [datePreset, setDatePreset] = useState<Preset>('all');
  const [custom, setCustom] = useState<DateRange>({ from: '', to: '' });
  const [qAccount, setQAccount] = useState('');
  const [qCategory, setQCategory] = useState('');
  const [qPerson, setQPerson] = useState('');
  const [group, setGroup] = useState<'expense' | 'income' | null>(null);

  // Start from the applied filter every time the sheet opens.
  useEffect(() => {
    if (!visible) return;
    setDraft(value);
    setOpen(null);
    setQAccount(''); setQCategory(''); setQPerson(''); setGroup(null);
    setDatePreset(presetOfBounds(value.from, value.to, today));
    const now = toLocalIso(new Date());
    setCustom({ from: value.from ?? `${today}T00:00:00`, to: value.to ?? now });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, value]);

  function toggleSection(id: SectionId) {
    animateLayout();
    setOpen(open === id ? null : id);
  }

  function chooseDate(p: Preset) {
    setDatePreset(p);
    if (p === 'all') setDraft({ ...draft, from: null, to: null });
    else if (p === 'custom') setDraft({ ...draft, from: custom.from, to: custom.to });
    else {
      const b = boundsOf(rangeFor(p, today));
      setDraft({ ...draft, from: b.from, to: b.to });
    }
  }

  function changeCustom(r: DateRange) {
    setCustom(r);
    setDraft({ ...draft, from: r.from, to: r.to });
  }

  const options = rangeOptions(today);
  const dateSummary = !draft.from && !draft.to
    ? 'Any'
    : datePreset === 'custom' ? 'Custom' : (options.find(([k]) => k === datePreset)?.[1] ?? 'Custom');

  const qa = qAccount.trim().toLowerCase();
  const shownAccounts = accounts.filter(([, label]) => !qa || label.toLowerCase().includes(qa));
  const qc = qCategory.trim().toLowerCase();
  const qp = qPerson.trim().toLowerCase();
  const shownPeople = merchants.filter((m) => !qp || m.name.toLowerCase().includes(qp)).slice(0, 30);
  const selectedPeople = merchants.filter((m) => draft.merchantKeys.includes(m.key));

  const catCount = draft.categoryIds.length + (draft.uncategorised ? 1 : 0);
  const count = (n: number) => (n === 0 ? 'Any' : `${n} selected`);

  function toggleCategory(id: number) {
    setDraft({ ...draft, categoryIds: toggle(draft.categoryIds, id) });
  }

  function renderGroup(kind: 'expense' | 'income', title: string) {
    const parents = cats.filter((c) => {
      if ((c.kind !== kind && c.kind !== 'both') || c.parent_id !== null) return false;
      if (!qc) return true;
      const subs = cats.filter((s) => s.parent_id === c.id);
      return c.name.toLowerCase().includes(qc) || subs.some((s) => s.name.toLowerCase().includes(qc));
    });
    if (parents.length === 0) return null;
    // A parent counts with its sub-categories, so show how many are picked in this group.
    const ids = new Set(parents.flatMap((p) => [p.id, ...cats.filter((c) => c.parent_id === p.id).map((c) => c.id)]));
    const picked = draft.categoryIds.filter((id) => ids.has(id)).length;
    // While searching, show every matching group so results aren't hidden behind a closed row.
    const isOpen = qc ? true : group === kind;
    return (
      <View style={styles.accordion}>
        <PressableScale
          onPress={() => { animateLayout(); setGroup(group === kind ? null : kind); }}
          label={`${title}, ${picked === 0 ? 'none selected' : `${picked} selected`}`}
        >
          <View style={styles.accordionHead}>
            <Text style={styles.accordionTitle}>{title}</Text>
            <Text style={[styles.sectionSummary, picked > 0 && { color: C.link }]}>
              {picked === 0 ? `${parents.length}` : `${picked} selected`}
            </Text>
            <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={16} color={C.muted as string} />
          </View>
        </PressableScale>
        {isOpen ? (
          <View style={styles.accordionBody}>
            {parents.map((p) => {
              const subs = cats.filter((c) => c.parent_id === p.id);
              return (
                <View key={p.id} style={styles.chips}>
                  <Chip
                    label={`${p.name}${subs.length ? ' (all)' : ''}`}
                    selected={draft.categoryIds.includes(p.id)}
                    onPress={() => toggleCategory(p.id)}
                  />
                  {subs.map((c) => (
                    <Chip
                      key={c.id} label={c.name} selected={draft.categoryIds.includes(c.id)}
                      onPress={() => toggleCategory(c.id)}
                    />
                  ))}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>
    );
  }

  const check = (
    <Ionicons name="checkmark" size={20} color={C.link as string} style={{ marginRight: SPACE.sm }} />
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={styles.container}>
        <View style={styles.header}>
          <Text style={styles.title}>Filter</Text>
          <Pressable onPress={onClose} hitSlop={8}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
        </View>

        <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Section title="Date & time" summary={dateSummary} open={open === 'date'} onToggle={() => toggleSection('date')}>
            <DateRangeControl
              options={options} value={datePreset} onChange={chooseDate}
              range={draft.from && draft.to ? { from: draft.from, to: draft.to } : custom}
              onCustomChange={changeCustom} time
            />
          </Section>

          {accounts.length > 0 ? (
            <Section
              title="Account" summary={count(draft.accountKeys.length)}
              open={open === 'account'} onToggle={() => toggleSection('account')}
            >
              {accounts.length > 5 ? (
                <SearchBox value={qAccount} onChange={setQAccount} placeholder="Search accounts" />
              ) : null}
              {shownAccounts.length > 0 ? (
                <View style={styles.chips}>
                  {shownAccounts.map(([key, label]) => (
                    <Chip
                      key={key} label={label} selected={draft.accountKeys.includes(key)}
                      onPress={() => setDraft({ ...draft, accountKeys: toggle(draft.accountKeys, key) })}
                    />
                  ))}
                </View>
              ) : (
                <Text style={styles.empty}>No accounts match.</Text>
              )}
            </Section>
          ) : null}

          <Section
            title="Category" summary={count(catCount)}
            open={open === 'category'} onToggle={() => toggleSection('category')}
          >
            <SearchBox value={qCategory} onChange={setQCategory} placeholder="Search categories" />
            {!qc || 'uncategorized'.includes(qc) ? (
              <View style={styles.chips}>
                <Chip
                  label="Uncategorized" selected={draft.uncategorised}
                  onPress={() => setDraft({ ...draft, uncategorised: !draft.uncategorised })}
                />
              </View>
            ) : null}
            {renderGroup('expense', 'Spend')}
            {renderGroup('income', 'Income')}
          </Section>

          <Section
            title="Tag" summary={draft.lent ? 'Lent' : 'Any'}
            open={open === 'tag'} onToggle={() => toggleSection('tag')}
          >
            <View style={styles.chips}>
              <Chip label="Lent" selected={draft.lent} onPress={() => setDraft({ ...draft, lent: !draft.lent })} />
            </View>
          </Section>

          <Section
            title="Person" summary={count(draft.merchantKeys.length)}
            open={open === 'person'} onToggle={() => toggleSection('person')}
          >
            {selectedPeople.length > 0 ? (
              <View style={styles.chips}>
                {selectedPeople.map((m) => (
                  <Chip
                    key={m.key} label={`${m.name} ✕`} selected
                    onPress={() => setDraft({ ...draft, merchantKeys: toggle(draft.merchantKeys, m.key) })}
                  />
                ))}
              </View>
            ) : null}
            <SearchBox value={qPerson} onChange={setQPerson} placeholder="Search people" />
            {shownPeople.length > 0 ? (
              <View style={styles.list}>
                {shownPeople.map((m, i) => (
                  <ListRow
                    key={m.key} title={m.name} last={i === shownPeople.length - 1}
                    onPress={() => {
                      animateLayout();
                      setDraft({ ...draft, merchantKeys: toggle(draft.merchantKeys, m.key) });
                    }}
                    right={draft.merchantKeys.includes(m.key) ? check : undefined}
                  />
                ))}
              </View>
            ) : (
              <Text style={styles.empty}>No people match.</Text>
            )}
          </Section>
        </ScrollView>

        <View style={styles.footer}>
          <Button
            title="Clear all" variant="secondary"
            onPress={() => { setDraft(EMPTY_FILTER); setDatePreset('all'); }}
          />
          <Button
            title="Apply" style={{ flex: 1 }}
            onPress={() => {
              onApply(draft);
              onClose();
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    padding: SPACE.lg, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
  title: { fontSize: 17, fontWeight: '600' },
  link: { color: C.link, fontSize: 17 },
  body: { padding: SPACE.lg, gap: SPACE.md, paddingBottom: SPACE.xl },
  section: { padding: 0, overflow: 'hidden' },
  sectionHead: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 52,
    paddingHorizontal: SPACE.lg,
  },
  sectionTitle: { fontSize: 16, fontWeight: '600' },
  sectionSummary: { flex: 1, textAlign: 'right', fontSize: 15, color: C.muted },
  sectionBody: { padding: SPACE.lg, paddingTop: SPACE.xs, gap: SPACE.md },
  accordion: { borderRadius: 12, backgroundColor: C.fill, overflow: 'hidden' },
  accordionHead: {
    flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, minHeight: 44, paddingHorizontal: SPACE.md,
  },
  accordionTitle: { fontSize: 15, fontWeight: '600' },
  accordionBody: { padding: SPACE.md, paddingTop: SPACE.xs, gap: SPACE.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  list: { borderRadius: 12, overflow: 'hidden', backgroundColor: C.fill },
  input: { backgroundColor: C.fill, borderRadius: 12, padding: 12, fontSize: 16 },
  empty: { color: C.muted, fontSize: 15 },
  footer: {
    flexDirection: 'row', gap: SPACE.sm, padding: SPACE.lg,
    borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border,
  },
});
