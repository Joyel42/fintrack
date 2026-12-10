import { Linking } from 'react-native';
import { openDatabaseAsync } from 'expo-sqlite';
import { IngestResult, ingestSms, migrate } from './db/db';
import { bumpDataVersion } from './dataVersion';
import { notifyBudgetAlerts } from './notify';
import { smsTextFrom } from './smsLink';

// The same message is saved once. The root layout calls this as soon as a link arrives
// (before the intro, the lock screen or the Add screen exist), and the Add screen calls
// it again for the same text and gets the same result back.
const recent = new Map<string, { at: number; result: Promise<IngestResult> }>();
const WINDOW_MS = 15000;

export function captureSms(text: string): Promise<IngestResult> {
  const hit = recent.get(text);
  if (hit && Date.now() - hit.at < WINDOW_MS) return hit.result;
  const result = save(text);
  recent.set(text, { at: Date.now(), result });
  return result;
}

async function save(text: string): Promise<IngestResult> {
  const db = await openDatabaseAsync('fintrack.db');
  try {
    await migrate(db);
    const res = await ingestSms(db, text);
    if (res.status === 'added') {
      notifyBudgetAlerts(res.alerts);
      bumpDataVersion(); // screens that are already open reload
    }
    return res;
  } finally {
    await db.closeAsync();
  }
}

// Listens for links for the whole life of the app. Returns a cleanup function.
export function listenForSms(): () => void {
  const handle = (url: string | null | undefined) => {
    const text = smsTextFrom(url);
    if (text && text.trim()) captureSms(text).catch(() => {});
  };
  Linking.getInitialURL().then(handle).catch(() => {});
  const sub = Linking.addEventListener('url', (e) => handle(e.url));
  return () => sub.remove();
}
