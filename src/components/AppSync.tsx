import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import { bumpDataVersion } from '../dataVersion';
import { syncInbox } from '../inbox';
import { markSynced } from '../sync';

// Collects waiting Shortcut messages from the cloud inbox when the app opens, whenever it
// comes back to the foreground, and every 30 seconds while it stays open (so a payment that
// arrives while you are looking at the app shows up by itself). Silent unless something
// new arrives, then open screens reload.
const POLL_MS = 30000;

export function AppSync() {
  const db = useSQLiteContext();
  useEffect(() => {
    const run = () => {
      syncInbox(db)
        .then((r) => {
          if (!r || !r.ok) return;
          markSynced(r.added);
          if (r.added > 0) bumpDataVersion();
        })
        .catch(() => {});
    };
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      run();
      if (timer === null) timer = setInterval(run, POLL_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState === 'active') start();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => {
      stop();
      sub.remove();
    };
  }, [db]);
  return null;
}
