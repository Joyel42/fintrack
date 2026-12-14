import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { bumpDataVersion } from '../dataVersion';
import { getAutoSync, onAutoSyncChange, syncInbox } from '../inbox';
import { loadLastSynced, markSynced } from '../sync';
import { NewTxns, NewTxnsBanner } from './NewTxnsBanner';

// Collects waiting Shortcut messages from the cloud inbox. It always checks once when the
// app launches. After that, auto sync (Settings → Cloud inbox, see getAutoSync) decides:
// on, it also checks whenever the app comes back to the foreground and on a timer while it
// stays open (so a payment that arrives while you are looking at the app shows up by
// itself); off, it waits for "Sync now" / pull-to-refresh. Silent unless
// something new arrives: then open screens reload and a banner drops in saying what came in.
// Render it after the navigator so the banner sits on top of the screens.

export function AppSync() {
  const db = useSQLiteContext();
  // What the banner shows; finds that land while it is still up are added together.
  const [found, setFound] = useState<NewTxns | null>(null);

  useEffect(() => {
    const run = () => {
      syncInbox(db)
        .then((r) => {
          if (!r || !r.ok) return;
          markSynced(db, r.added);
          if (r.added === 0) return;
          bumpDataVersion();
          setFound((prev) => ({
            added: (prev?.added ?? 0) + r.added,
            debits: (prev?.debits ?? 0) + r.debits,
            credits: (prev?.credits ?? 0) + r.credits,
            debitTotal: (prev?.debitTotal ?? 0) + r.debitTotal,
            creditTotal: (prev?.creditTotal ?? 0) + r.creditTotal,
          }));
        })
        .catch(() => {});
    };
    let timer: ReturnType<typeof setInterval> | null = null;
    let auto = { on: false, everySec: 30 };
    let gone = false;
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const start = (runNow = true) => {
      stop();
      if (!auto.on) return;
      if (runNow) run();
      timer = setInterval(run, auto.everySec * 1000);
    };
    // Read the setting, then (re)start if the app is in front. Used at launch and whenever
    // Settings changes it.
    const load = (runNow: boolean) => {
      getAutoSync(db)
        .then((a) => {
          if (gone) return;
          auto = a;
          if (AppState.currentState === 'active') start(runNow);
          else stop();
        })
        .catch(() => {});
    };
    loadLastSynced(db).catch(() => {});
    run(); // launch: always check once, whatever the auto sync setting
    load(false);
    const unlisten = onAutoSyncChange(() => load(true));
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => {
      gone = true;
      stop();
      unlisten();
      sub.remove();
    };
  }, [db]);

  return <NewTxnsBanner found={found} onHidden={() => setFound(null)} />;
}
