import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { bumpDataVersion } from './dataVersion';
import { getAutoSync, getInboxConfig, onAutoSyncChange, syncInbox } from './inbox';

// "Refresh now": collect anything waiting in the cloud inbox (when it is set up) and make
// every open screen reload. Used by the header button and by pull-to-refresh.
let syncing = false;
const listeners = new Set<() => void>();

function setSyncing(value: boolean): void {
  syncing = value;
  listeners.forEach((l) => l());
}

export function useSyncing(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => syncing,
  );
}

export interface RefreshResult {
  ok: boolean;
  message: string;
  added: number;
  debits: number;
  credits: number;
  debitTotal: number;
  creditTotal: number;
  // Set when nothing was actually checked: the inbox is off, or another check is running.
  skipped?: 'notConfigured' | 'busy';
}

const NONE = { added: 0, debits: 0, credits: 0, debitTotal: 0, creditTotal: 0 };

// When the inbox was last checked successfully. Settings shows it. Kept in the settings
// table so it survives a restart (it matters most when auto sync is off).
let lastSyncedAt: number | null = null;
const LAST_SYNCED_KEY = 'inbox_last_synced';

// `added` (how many new transactions the check found) is accepted for callers' convenience.
export function markSynced(db: SQLiteDatabase, _added = 0): void {
  lastSyncedAt = Date.now();
  listeners.forEach((l) => l());
  db.runAsync(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', LAST_SYNCED_KEY, String(lastSyncedAt),
  ).catch(() => {});
}

// Reads the saved time once at launch (AppSync calls it).
export async function loadLastSynced(db: SQLiteDatabase): Promise<void> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', LAST_SYNCED_KEY);
  const t = Number(r?.value);
  if (!t || (lastSyncedAt !== null && lastSyncedAt >= t)) return;
  lastSyncedAt = t;
  listeners.forEach((l) => l());
}

export function useLastSynced(): number | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => lastSyncedAt,
  );
}

// True when the inbox is on but auto sync is off: syncing is up to the user, so Home shows
// when it last happened.
export function useManualSync(): boolean {
  const db = useSQLiteContext();
  const [manual, setManual] = useState(false);
  useEffect(() => {
    let gone = false;
    const load = () => {
      Promise.all([getInboxConfig(db), getAutoSync(db)])
        .then(([cfg, auto]) => {
          if (!gone) setManual(cfg.enabled && !auto.on);
        })
        .catch(() => {});
    };
    load();
    const unlisten = onAutoSyncChange(load);
    return () => {
      gone = true;
      unlisten();
    };
  }, [db]);
  return manual;
}

export async function refreshNow(db: SQLiteDatabase): Promise<RefreshResult> {
  if (syncing) return { ok: true, skipped: 'busy', message: 'Already refreshing.', ...NONE };
  setSyncing(true);
  try {
    const cfg = await getInboxConfig(db);
    if (!cfg.enabled) {
      bumpDataVersion(); // nothing to collect: just reload what is on the phone
      return { ok: true, skipped: 'notConfigured', message: 'Inbox not set up.', ...NONE };
    }
    const r = await syncInbox(db, true);
    bumpDataVersion();
    if (!r) return { ok: true, skipped: 'busy', message: 'Already refreshing.', ...NONE };
    if (!r.ok) return { ok: false, message: r.error, ...NONE };
    markSynced(db, r.added);
    return { ...r, message: r.added > 0 ? `${r.added} new.` : 'Up to date.' };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e), ...NONE };
  } finally {
    setSyncing(false);
  }
}

const MIN_SPIN_MS = 700;

// For a list or scroll view: <PullRefresh refreshing={refreshing} onRefresh={onRefresh} />.
// A light tap when the pull starts a check, a success buzz when it brings in something new.
// `onResult` (optional) hears the outcome, e.g. to show the Home toast; the sync line on
// Home calls the same onRefresh, so both share one code path.
export function usePullRefresh(
  onResult?: (r: RefreshResult) => void,
): { refreshing: boolean; onRefresh: () => void; round: number; added: number } {
  const db = useSQLiteContext();
  const [refreshing, setRefreshing] = useState(false);
  // Counts finished refreshes. Screens key their content on it so the cards play their
  // entrance animation again, the way they do when the page first opens.
  const [round, setRound] = useState(0);
  const [added, setAdded] = useState(0); // new transactions from the last refresh
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    // Spin for at least MIN_SPIN_MS so a quick check doesn't flash the spinner.
    const minSpin = new Promise((resolve) => setTimeout(resolve, MIN_SPIN_MS));
    Promise.all([refreshNow(db), minSpin])
      .then(([r]) => {
        setAdded(r.added);
        // Screens with their own result handling (Home) give their own feedback.
        if (r.added > 0 && !onResult) {
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        }
        onResult?.(r);
      })
      .finally(() => {
        setRefreshing(false);
        setRound((n) => n + 1);
      });
  }, [db, onResult]);
  return { refreshing, onRefresh, round, added };
}
