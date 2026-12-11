import * as Haptics from 'expo-haptics';
import { useCallback, useState, useSyncExternalStore } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import type { SQLiteDatabase } from 'expo-sqlite';
import { bumpDataVersion } from './dataVersion';
import { getInboxConfig, syncInbox } from './inbox';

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

// When the inbox was last checked successfully, and when a check last brought something new
// (this app session only). Pass how many new transactions the check found.
let lastSyncedAt: number | null = null;
let lastNewAt: number | null = null;

export function markSynced(added = 0): void {
  lastSyncedAt = Date.now();
  if (added > 0) lastNewAt = lastSyncedAt;
  listeners.forEach((l) => l());
}

export function useLastNew(): number | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => lastNewAt,
  );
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
    markSynced(r.added);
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
