import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { Alert, Image, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSQLiteContext } from 'expo-sqlite';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Appearance, eraseAllData, exportBackup, getAppearance, restoreBackup, setAppearance,
} from '../db/db';
import { bumpDataVersion } from '../dataVersion';
import { timeAgo } from '../format';
import { loadSampleData, removeSampleData } from '../sampleData';
import {
  AutoSyncEvery, clearInbox, getAutoSync, getInboxConfig, saveAutoSync, saveInboxConfig, syncInbox,
} from '../inbox';
import { applyAppearance, C, PREVIEW, Text, TextInput } from '../theme';
import Constants from 'expo-constants';
import { markSynced, useLastSynced } from '../sync';
import { StorageCard } from './StorageCard';
import { Button, Card, animateLayout, FadeIn, PressableScale, SectionTitle, Segmented } from '../ui';

const EVERY: ReadonlyArray<readonly [string, string]> = [
  ['30', '30 sec'], ['60', '1 min'], ['300', '5 min'], ['900', '15 min'],
];

// The Settings tab: look of the app, and backup / restore / erase.
export function SettingsList() {
  const db = useSQLiteContext();
  const router = useRouter();
  const [inboxUrl, setInboxUrl] = useState('');
  const [inboxToken, setInboxToken] = useState('');
  const [inboxOn, setInboxOn] = useState(false);
  const [inboxMsg, setInboxMsg] = useState('');
  const [inboxGood, setInboxGood] = useState(false);
  const [showSecret, setShowSecret] = useState(false);
  const [checking, setChecking] = useState(false);
  const [showConn, setShowConn] = useState(false);
  const [autoOn, setAutoOn] = useState(true);
  const [autoEvery, setAutoEvery] = useState<AutoSyncEvery>(30);
  const lastSynced = useLastSynced();
  const insets = useSafeAreaInsets();
  const [status, setStatus] = useState('');
  const [appearance, setLook] = useState<Appearance>('system');

  useEffect(() => {
    getAppearance(db).then(setLook).catch(() => {});
    getInboxConfig(db).then((c) => {
      setInboxUrl(c.url);
      setInboxToken(c.token);
      setInboxOn(c.enabled);
    }).catch(() => {});
    getAutoSync(db).then((a) => {
      setAutoOn(a.on);
      setAutoEvery(a.everySec);
    }).catch(() => {});
  }, [db]);

  // Let the status line fall back to its default text after a few seconds.
  useEffect(() => {
    if (!inboxMsg || checking) return;
    const timer = setTimeout(() => setInboxMsg(''), 6000);
    return () => clearTimeout(timer);
  }, [inboxMsg, checking]);

  async function chooseAppearance(value: Appearance) {
    setLook(value);
    applyAppearance(value);
    await setAppearance(db, value);
  }

  function say(text: string, good: boolean) {
    setInboxMsg(text);
    setInboxGood(good);
  }

  async function saveInbox(on: boolean) {
    const err = await saveInboxConfig(db, { url: inboxUrl, token: inboxToken, enabled: on });
    if (err) {
      say(err, false);
      // The URL / secret fields live in the Connection panel, so show them.
      if (!showConn) {
        animateLayout();
        setShowConn(true);
      }
      return false;
    }
    setInboxOn(on);
    return true;
  }

  async function toggleInbox(on: boolean) {
    if (await saveInbox(on)) {
      say(on
        ? (autoOn ? 'On. New messages are collected automatically.' : 'On. Use Check now or pull down on Home to collect.')
        : 'Off. Nothing is collected.', on);
    }
  }

  function changeAuto(on: boolean, every: AutoSyncEvery) {
    animateLayout();
    setAutoOn(on);
    setAutoEvery(every);
    saveAutoSync(db, { on, everySec: every }).catch(() => {});
  }

  async function syncNow() {
    if (checking) return;
    if (!(await saveInbox(inboxOn))) return;
    setChecking(true);
    say('Checking the inbox...', false);
    const r = await syncInbox(db, true);
    setChecking(false);
    if (!r) say('A check is already running.', false);
    else if (!r.ok) say(r.error, false);
    else {
      if (r.added > 0) bumpDataVersion();
      const bits = [`${r.added} added`];
      if (r.duplicate > 0) bits.push(`${r.duplicate} already saved`);
      if (r.unparsed > 0) bits.push(`${r.unparsed} not recognised`);
      markSynced(db, r.added);
      say(`Connected. ${bits.join(', ')}.`, true);
    }
  }

  async function backup() {
    setStatus('');
    try {
      const json = await exportBackup(db);
      const name = `fintrack-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const file = new File(Paths.cache, name);
      if (file.exists) file.delete();
      file.create();
      await file.write(json);
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save backup' });
        setStatus('Backup created. Keep the file somewhere private: it contains all your data.');
      } else {
        setStatus('Sharing is not available on this device.');
      }
    } catch (e) {
      setStatus(`Backup failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  function restore() {
    Alert.alert(
      'Restore from backup?',
      'This replaces ALL data in the app with the backup file. This can\'t be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Choose file',
          style: 'destructive',
          onPress: async () => {
            setStatus('');
            try {
              const res = await DocumentPicker.getDocumentAsync({
                type: ['application/json', 'text/plain', '*/*'],
                copyToCacheDirectory: true,
              });
              if (res.canceled || res.assets.length === 0) return;
              const n = await restoreBackup(db, await new File(res.assets[0].uri).text());
              setStatus(`Restored ${n} transactions.`);
            } catch (e) {
              setStatus(`Restore failed: ${e instanceof Error ? e.message : String(e)}`);
            }
          },
        },
      ],
    );
  }

  function loadSample() {
    Alert.alert(
      'Load sample data?',
      'Adds about 90 made-up payments, 4 to review, 2 loans, and budgets (only where you have none) ' +
        'next to your real data. Remove sample takes back only these.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Load',
          onPress: async () => {
            try {
              const n = await loadSampleData(db);
              bumpDataVersion();
              setStatus(n === 0 ? 'Sample data is already loaded.' : `Added ${n} sample transactions.`);
            } catch (e) {
              setStatus(`Could not load sample data: ${e instanceof Error ? e.message : String(e)}`);
            }
          },
        },
      ],
    );
  }

  function removeSample() {
    Alert.alert('Remove sample data?', 'Deletes only the sample payments, people, loans and budgets. Your own data stays.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            const n = await removeSampleData(db);
            bumpDataVersion();
            setStatus(n === 0 ? 'No sample data to remove.' : `Removed ${n} sample transactions.`);
          } catch (e) {
            setStatus(`Could not remove sample data: ${e instanceof Error ? e.message : String(e)}`);
          }
        },
      },
    ]);
  }

  function erase() {
    Alert.alert(
      'Erase all data?',
      'This deletes every transaction, person, name, loan, card and budget in the app, ' +
        'and any messages still waiting in your cloud inbox. Use Back up data first if you may want it back.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () =>
            Alert.alert('Are you sure?', 'This cannot be undone.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Erase everything',
                style: 'destructive',
                onPress: async () => {
                  try {
                    await eraseAllData(db);
                    let note = '';
                    try {
                      const n = await clearInbox(db);
                      if (n !== null) note = ` Cloud inbox cleared (${n} waiting).`;
                    } catch (e) {
                      note = ' The cloud inbox could not be reached, so messages waiting there were kept.';
                    }
                    bumpDataVersion();
                    setStatus(`All data erased.${note}`);
                  } catch (e) {
                    setStatus(`Erase failed: ${e instanceof Error ? e.message : String(e)}`);
                  }
                },
              },
            ]),
        },
      ],
    );
  }

  const statusText = inboxMsg
    ? inboxMsg
    : !inboxOn ? 'Off' : inboxUrl ? 'Connected' : 'Not set up';
  const statusGood = inboxMsg ? inboxGood : inboxOn && !!inboxUrl;
  const statusBad = !!inboxMsg && !inboxGood && !checking && inboxMsg !== 'Checking the inbox...';
  const statusColor = statusBad ? C.red : statusGood ? C.green : C.muted;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={{ paddingBottom: 40 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <View style={styles.band} pointerEvents="none">
        <View style={[styles.circle, { width: 260, height: 260, right: -80, top: -60 }]} />
        <View style={[styles.circle, { width: 120, height: 120, left: -40, top: 90 }]} />
      </View>
      <Text style={[styles.title, { marginTop: insets.top + 56 }]} accessibilityRole="header">
        Settings
      </Text>

      <View style={styles.pad}>
        <FadeIn>
          <Card style={styles.inbox}>
            <View style={styles.switchRow}>
              <View style={styles.cloud}>
                <Ionicons name="cloud-outline" size={24} color={C.green as string} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>Cloud inbox</Text>
                <View style={styles.statusRow}>
                  <Ionicons
                    name={checking ? 'sync' : statusBad ? 'alert-circle' : statusGood ? 'checkmark' : 'remove-circle-outline'}
                    size={15} color={statusColor as string}
                  />
                  <Text style={[styles.status, { color: statusColor }]} numberOfLines={3}>
                    {statusText}{!inboxMsg && statusGood && lastSynced ? ` · ${timeAgo(lastSynced)}` : ''}
                  </Text>
                </View>
              </View>
              <Switch
                value={inboxOn} onValueChange={(v) => { toggleInbox(v); }}
                accessibilityLabel="Collect Shortcut messages"
              />
            </View>
            <View style={styles.buttons}>
              <Button
                title={checking ? 'Checking...' : 'Check now'} style={{ flex: 1 }} onPress={syncNow}
              />
              <Button
                title={showConn ? 'Manage ▴' : 'Manage ▾'} variant="secondary" style={{ flex: 1 }}
                onPress={() => { animateLayout(); setShowConn((v) => !v); }}
              />
            </View>
            {showConn ? (
              <View style={styles.panel}>
                <View style={styles.section}>
                  <PanelHeading icon="link-outline" title="Connection" />
                  <Text style={styles.label}>Inbox URL</Text>
                  <TextInput
                    style={styles.field} value={inboxUrl} onChangeText={setInboxUrl}
                    placeholder="https://fintrack-inbox.you.workers.dev"
                    autoCapitalize="none" autoCorrect={false} keyboardType="url"
                  />
                  <Text style={styles.label}>Secret</Text>
                  <View style={styles.secretRow}>
                    <TextInput
                      style={[styles.field, { flex: 1 }]} value={inboxToken} onChangeText={setInboxToken}
                      placeholder="Secret only, without the word Bearer" secureTextEntry={!showSecret}
                      autoCapitalize="none" autoCorrect={false}
                    />
                    <PressableScale
                      label={showSecret ? 'Hide secret' : 'Show secret'}
                      onPress={() => setShowSecret((v) => !v)}
                    >
                      <View style={styles.eye}>
                        <Ionicons name={showSecret ? 'eye-off' : 'eye'} size={20} color={C.muted as string} />
                      </View>
                    </PressableScale>
                  </View>
                  <Button title="Save & check" onPress={syncNow} />
                  <Text style={styles.hint}>
                    The secret is kept in the iPhone keychain and is not part of backups. Once a
                    message is saved in the app it is deleted from the inbox.
                  </Text>
                </View>
                {inboxOn ? (
                  <View style={[styles.section, styles.divided]}>
                    <PanelHeading icon="timer-outline" title="Auto sync" />
                    <View style={styles.switchRow}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.autoTitle}>Sync automatically</Text>
                        <Text style={styles.hint}>
                          {autoOn
                            ? 'Checks when the app opens, when you come back to it, and while it stays open.'
                            : 'Checks once when the app opens. After that, only when you tap Sync now or pull down on Home.'}
                        </Text>
                      </View>
                      <Switch
                        value={autoOn} onValueChange={(v) => changeAuto(v, autoEvery)}
                        accessibilityLabel="Sync automatically"
                      />
                    </View>
                    {autoOn ? (
                      <View style={{ gap: 6 }}>
                        <Text style={styles.label}>Check every</Text>
                        <Segmented
                          options={EVERY} value={String(autoEvery)}
                          onChange={(v) => changeAuto(true, Number(v) as AutoSyncEvery)}
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </Card>
        </FadeIn>

        <SectionTitle>Appearance</SectionTitle>
        <View style={styles.tiles}>
          {LOOKS.map(([key, label]) => (
            <LookTile
              key={key} look={key} label={label} selected={appearance === key}
              onPress={() => chooseAppearance(key)}
            />
          ))}
        </View>

        <SectionTitle>Layout</SectionTitle>
        <View style={styles.tiles}>
          <Tile
            icon="home" title="Home cards" sub="Reorder or hide"
            onPress={() => router.push({ pathname: '/customize', params: { page: 'home' } })}
          />
          <Tile
            icon="stats-chart" title="Insights cards" sub="Reorder or hide"
            onPress={() => router.push({ pathname: '/customize', params: { page: 'insights' } })}
          />
        </View>

        <SectionTitle>Your data</SectionTitle>
        <View style={styles.tiles}>
          <Tile icon="cloud-upload-outline" title="Back up" sub="Save to a file" onPress={backup} />
          <Tile icon="refresh" title="Restore" sub="From a backup file" onPress={restore} />
        </View>
        <View style={[styles.tiles, { marginTop: 10 }]}>
          <Tile
            icon="trash" title="Erase all data" sub="You'll be asked twice" danger onPress={erase}
          />
        </View>
        {status ? <Text style={styles.statusNote}>{status}</Text> : null}

        <SectionTitle>Storage</SectionTitle>
        <StorageCard />

        <SectionTitle>Sample data</SectionTitle>
        <View style={styles.tiles}>
          <Tile icon="flask-outline" title="Load sample" sub="3 months, to try the app" onPress={loadSample} />
          <Tile icon="trash-outline" title="Remove sample" sub="Keeps your real data" onPress={removeSample} />
        </View>

        <View style={styles.footer}>
          <Image source={require('../../assets/icon.png')} style={styles.logo} />
          <Text style={styles.cardTitle}>Fintrack</Text>
          <Text style={styles.hint}>Version {Constants.expoConfig?.version ?? '1.0.0'}</Text>
          <Text style={styles.creator}>CREATED BY JOYEL GEORGE</Text>
          <View style={styles.statusRow}>
            <Ionicons name="shield-checkmark-outline" size={15} color={C.muted as string} />
            <Text style={styles.hint}>Stored only on this iPhone</Text>
          </View>
        </View>
      </View>
    </ScrollView>
  );
}

// Small icon + title at the top of each section in the Manage panel.
function PanelHeading({ icon, title }: { icon: keyof typeof Ionicons.glyphMap; title: string }) {
  return (
    <View style={styles.panelHeading}>
      <Ionicons name={icon} size={16} color={C.link as string} />
      <Text style={styles.panelTitle} accessibilityRole="header">{title}</Text>
    </View>
  );
}


const LOOKS = [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']] as const;

// A small drawn phone: light, dark, or half and half for System.
function MiniPhone({ look }: { look: Appearance }) {
  const halves = look === 'system' ? (['light', 'dark'] as const) : ([look, look] as const);
  return (
    <View style={styles.phone}>
      {halves.map((h, i) => {
        const dark = h === 'dark';
        return (
          <View key={i} style={[styles.phoneHalf, { backgroundColor: dark ? '#000000' : '#f2f2f7' }]}>
            <View style={[styles.pBar, { backgroundColor: dark ? '#4c9aff' : '#0a58ca' }]} />
            <View style={[styles.pRow, { backgroundColor: dark ? '#1c1c1e' : '#ffffff' }]} />
            <View style={[styles.pRow, { backgroundColor: dark ? '#1c1c1e' : '#ffffff' }]} />
          </View>
        );
      })}
    </View>
  );
}

function LookTile(
  { look, label, selected, onPress }: {
    look: Appearance; label: string; selected: boolean; onPress: () => void;
  },
) {
  return (
    <Pressable
      style={[styles.tile, styles.lookTile, selected && styles.tileOn]}
      onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }}
      accessibilityLabel={`${label} appearance`}
    >
      <MiniPhone look={look} />
      <Text style={styles.lookLabel}>{label}</Text>
      <View style={[styles.radio, selected && styles.radioOn]}>
        {selected ? <View style={styles.radioDot} /> : null}
      </View>
    </Pressable>
  );
}

// A card tile: icon, title and a short line. Tiles in a row share the width equally.
function Tile(
  { icon, title, sub, onPress, danger }: {
    icon: keyof typeof Ionicons.glyphMap; title: string; sub: string; onPress: () => void;
    danger?: boolean;
  },
) {
  return (
    <PressableScale onPress={onPress} style={[styles.tile, { flex: 1 }]} label={`${title}, ${sub}`}>
      <View style={[styles.tileIcon, danger && { backgroundColor: C.redBg }]}>
        <Ionicons name={icon} size={22} color={(danger ? C.red : C.link) as string} />
      </View>
      <Text style={[styles.tileTitle, danger && { color: C.red }]}>{title}</Text>
      <Text style={styles.hint}>{sub}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  band: { position: 'absolute', top: 0, left: 0, right: 0, height: 330, backgroundColor: C.band, overflow: 'hidden' },
  circle: { position: 'absolute', borderRadius: 999, backgroundColor: C.bandCircle },
  title: { fontSize: 34, fontWeight: '700', marginHorizontal: 20, marginBottom: 14 },
  pad: { paddingHorizontal: 16 },
  inbox: { padding: 16, gap: 14 },
  cloud: { width: 48, height: 48, borderRadius: 24, backgroundColor: C.greenBg, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 18, fontWeight: '700' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  status: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  buttons: { flexDirection: 'row', gap: 10 },
  panel: { gap: 18, paddingTop: 4 },
  section: { gap: 8 },
  divided: { paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.border },
  panelHeading: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 2 },
  panelTitle: { fontSize: 13, fontWeight: '700', color: C.link, textTransform: 'uppercase', letterSpacing: 0.6 },
  autoTitle: { fontSize: 15, fontWeight: '600' },
  field: { backgroundColor: C.fill, borderRadius: 12, padding: 12, fontSize: 16, minHeight: 44 },
  hint: { fontSize: 13, color: C.muted },
  label: { fontSize: 13, fontWeight: '600', color: C.muted },
  secretRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  eye: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.fill, alignItems: 'center', justifyContent: 'center' },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: {
    backgroundColor: C.card, borderRadius: 16, padding: 14, gap: 2,
    borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, minHeight: 44,
  },
  lookTile: { flex: 1, alignItems: 'center', gap: 6, borderWidth: 2, borderColor: C.border },
  tileOn: { borderColor: C.btn },
  lookLabel: { fontSize: 15, fontWeight: '600' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: C.faint, alignItems: 'center', justifyContent: 'center' },
  radioOn: { borderColor: C.btn },
  radioDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.btn },
  phone: { width: 54, height: 90, borderRadius: 12, overflow: 'hidden', flexDirection: 'row', borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  phoneHalf: { flex: 1, padding: 5, gap: 5, paddingTop: 10 },
  pBar: { height: 8, borderRadius: 3, width: 24 },
  pRow: { height: 10, borderRadius: 3, width: 40 },
  tileIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.accentBg, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  tileTitle: { fontSize: 17, fontWeight: '600' },
  statusNote: { marginTop: 10, marginHorizontal: 4, fontSize: 13, color: C.muted },
  danger: { marginTop: 22, padding: 16, gap: 14, borderColor: C.red, borderWidth: 1 },
  dangerHead: { flexDirection: 'row', gap: 10 },
  creator: { fontSize: 12, fontWeight: '700', letterSpacing: 1, color: C.muted, marginTop: 6 },
  footer: { alignItems: 'center', gap: 4, marginTop: 28 },
  logo: { width: 44, height: 44, borderRadius: 12, marginBottom: 4 },
});
