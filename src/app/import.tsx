import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import * as DocumentPicker from 'expo-document-picker';
import { File, FileMode } from 'expo-file-system';
import { importStatement, ImportResult } from '../db/db';
import {
  detectHeader, guessMapping, ImportRow, Mapping, parseCsv, rowsToImport,
} from '../csvImport';
import { xlsxToRows } from '../xlsxImport';
import { formatWhen, inr } from '../format';
import { C, Text, TextInput } from '../theme';
import {
  animateLayout, Button, Card, Chip, FadeIn, ListRow, RADIUS, SectionTitle, SPACE,
} from '../ui';

// Whole file as bytes, read in chunks.
async function readBytes(uri: string): Promise<Uint8Array> {
  const handle = new File(uri).open(FileMode.ReadOnly);
  try {
    const total = handle.size ?? 0;
    const out = new Uint8Array(total);
    let pos = 0;
    while (pos < total) {
      const chunk = await handle.readBytes(Math.min(4 * 1024 * 1024, total - pos));
      if (chunk.length === 0) break;
      out.set(chunk, pos);
      pos += chunk.length;
    }
    return out;
  } finally {
    handle.close();
  }
}

const isExcel = (name: string): boolean => /.xlsx?$|.xlsm$/i.test(name);
const BANKS: Array<[string, string]> = [
  ['HDFC', 'HDFC'], ['FEDERAL', 'Federal'], ['AXIS', 'Axis'], ['SLICE', 'Slice'],
];
const FIELDS: Array<[keyof Mapping, string]> = [
  ['date', 'Date'],
  ['description', 'Description'],
  ['debit', 'Debit / Withdrawal'],
  ['credit', 'Credit / Deposit'],
  ['amount', 'Single amount column'],
  ['ref', 'Reference no.'],
];

function Chips<T extends string | number>(
  { options, value, onChange }: {
    options: Array<[T, string]>; value: T | null; onChange: (v: T) => void;
  },
) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
      {options.map(([v, label]) => (
        <Chip key={String(v)} label={label} selected={value === v} onPress={() => onChange(v)} />
      ))}
    </ScrollView>
  );
}

export default function ImportScreen() {
  const db = useSQLiteContext();
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<string[][]>([]);
  const [headerIdx, setHeaderIdx] = useState(-1);
  const [mapping, setMapping] = useState<Mapping | null>(null);
  const [bank, setBank] = useState('HDFC');
  const [kind, setKind] = useState<'account' | 'card'>('account');
  const [last4, setLast4] = useState('');
  const [positiveIsDebit, setPositiveIsDebit] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  async function pick() {
    setError('');
    setResult(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: [
          'text/csv', 'text/comma-separated-values', 'text/plain',
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel', '*/*',
        ],
        copyToCacheDirectory: true,
      });
      if (res.canceled || res.assets.length === 0) return;
      const asset = res.assets[0];
      const parsed = isExcel(asset.name)
        ? xlsxToRows(await readBytes(asset.uri))
        : parseCsv(await new File(asset.uri).text());
      const h = detectHeader(parsed);
      if (h < 0) {
        setError(
          'Could not find a header row with a Date column. This importer reads Excel (.xlsx) ' +
            'and CSV files. For a PDF statement, ask the bank for an Excel or CSV download.',
        );
        return;
      }
      animateLayout();
      setFileName(asset.name);
      setRows(parsed);
      setHeaderIdx(h);
      setMapping(guessMapping(parsed[h]));
    } catch (e) {
      setError(`Could not read the file: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  const headers = headerIdx >= 0 ? rows[headerIdx].map((h) => h.trim()) : [];
  const parsedRows: ImportRow[] = useMemo(
    () => (mapping && headerIdx >= 0 ? rowsToImport(rows, headerIdx, mapping, positiveIsDebit) : []),
    [rows, headerIdx, mapping, positiveIsDebit],
  );
  const ready = parsedRows.length > 0 && mapping?.date !== null;

  async function doImport() {
    setBusy(true);
    try {
      const digits = last4.replace(/\D/g, '').slice(-4);
      const res = await importStatement(db, parsedRows, { bank, kind, last4: digits || null });
      animateLayout();
      setResult(res);
    } catch (e) {
      setError(`Import failed: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  const preview = parsedRows.slice(0, 5);

  return (
    <ScrollView
      style={styles.container} contentContainerStyle={styles.content}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets
    >
      <FadeIn>
        <Card style={styles.pad}>
          <Text style={styles.note}>
            Import a bank or card statement as an Excel (.xlsx) or CSV file. Anything already saved from an SMS
            is skipped, and importing the same file twice adds nothing new.
          </Text>
          <Button title={fileName ? 'Choose another file' : 'Choose Excel or CSV file'} onPress={pick} />
          {fileName ? <Text style={styles.small}>{fileName} · {rows.length} lines</Text> : null}
          {error ? <Text style={styles.error}>✕ {error}</Text> : null}
        </Card>
      </FadeIn>

      {mapping ? (
        <>
          <FadeIn index={1}>
            <SectionTitle>Which account is this?</SectionTitle>
            <Card style={styles.pad}>
              <Chips options={BANKS} value={bank} onChange={setBank} />
              <Chips
                options={[['account', 'Bank account'], ['card', 'Credit card']]}
                value={kind} onChange={(v) => setKind(v as 'account' | 'card')}
              />
              <TextInput
                style={styles.input} placeholder="Last 4 digits (optional)" keyboardType="number-pad"
                maxLength={4} value={last4} onChangeText={setLast4}
              />
            </Card>
          </FadeIn>

          <FadeIn index={2}>
            <SectionTitle>Columns</SectionTitle>
            <Card style={styles.pad}>
              <Text style={styles.small}>Check these were detected correctly.</Text>
              {FIELDS.map(([field, label]) => (
                <View key={field} style={{ gap: SPACE.xs }}>
                  <Text style={styles.fieldLabel}>{label}</Text>
                  <Chips
                    options={[[-1, 'none'], ...headers.map((h, i) => [i, h || `Column ${i + 1}`] as [number, string])]}
                    value={mapping[field] ?? -1}
                    onChange={(i) => setMapping({ ...mapping, [field]: i < 0 ? null : i })}
                  />
                </View>
              ))}
              {mapping.debit === null && mapping.credit === null ? (
                <Pressable
                  onPress={() => {
                    animateLayout();
                    setPositiveIsDebit(!positiveIsDebit);
                  }}
                >
                  <Text style={styles.link}>
                    {positiveIsDebit ? '✓ ' : ''}Positive amounts are spends (typical for card statements)
                  </Text>
                </Pressable>
              ) : null}
            </Card>
          </FadeIn>

          <FadeIn index={3}>
            <SectionTitle>Preview</SectionTitle>
            {parsedRows.length === 0 ? (
              <Text style={styles.error}>✕ No transactions found with these columns.</Text>
            ) : (
              <>
                <Text style={styles.summary}>
                  {parsedRows.length} transactions · {parsedRows.filter((r) => r.type === 'debit').length} debits,{' '}
                  {parsedRows.filter((r) => r.type === 'credit').length} credits
                </Text>
                <Card>
                  {preview.map((r, i) => (
                    <ListRow
                      key={i}
                      title={r.merchant || '—'}
                      subtitle={formatWhen(`${r.date}T00:00:00`)}
                      last={i === preview.length - 1}
                      right={(
                        <Text style={[styles.amount, { color: r.type === 'credit' ? C.green : C.text }]}>
                          {r.type === 'credit' ? '+' : '-'}{inr(r.amount)}
                        </Text>
                      )}
                    />
                  ))}
                </Card>
              </>
            )}
          </FadeIn>

          {result ? (
            <FadeIn style={{ marginTop: SPACE.lg }}>
              <Card style={[styles.result, { backgroundColor: C.greenBg }]}>
                <Text style={styles.resultTitle}>✓ Imported {result.added}</Text>
                <Text style={styles.small}>
                  {result.duplicates} skipped as already saved. New spends without a category are in
                  Manage → To review.
                </Text>
              </Card>
            </FadeIn>
          ) : (
            <Button
              style={{ marginTop: SPACE.lg }}
              disabled={!ready || busy}
              onPress={doImport}
              title={busy ? 'Importing…' : `Import ${parsedRows.length} transactions`}
            />
          )}
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { padding: SPACE.lg, paddingBottom: 48 },
  pad: { padding: SPACE.lg, gap: SPACE.md },
  note: { color: C.muted, fontSize: 14 },
  fieldLabel: { fontSize: 15, fontWeight: '600', color: C.text },
  small: { fontSize: 13, color: C.muted },
  summary: { fontSize: 13, color: C.muted, marginLeft: SPACE.lg, marginBottom: SPACE.sm },
  error: { color: C.red, fontSize: 14 },
  chipRow: { gap: SPACE.sm, paddingVertical: 2 },
  input: { backgroundColor: C.tint, borderRadius: RADIUS.md, padding: SPACE.md, fontSize: 16 },
  link: { color: C.link, fontSize: 15 },
  amount: { fontSize: 15, fontWeight: '600', marginLeft: SPACE.sm },
  result: { padding: SPACE.lg, gap: SPACE.xs },
  resultTitle: { color: C.green, fontWeight: '700', fontSize: 17 },
});
