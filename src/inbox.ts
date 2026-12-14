import * as SecureStore from 'expo-secure-store';
import type { SQLiteDatabase } from 'expo-sqlite';
import { ingestSms } from './db/db';
import { notifyBudgetAlerts } from './notify';
import { normalizeInboxUrl } from './inboxUrl';

// Cloud inbox: the Shortcut posts each bank message to a small private Worker (see
// inbox-worker/), and the app collects what is waiting whenever it opens.
// The URL and on/off flag live in the settings table; the secret lives in the iOS
// keychain (SecureStore) so it is never part of a backup file.
const TOKEN_KEY = 'fintrack_inbox_token';

export interface InboxConfig {
  url: string;
  token: string;
  enabled: boolean;
}

export type SyncResult =
  | {
      ok: true; added: number; duplicate: number; unparsed: number;
      debits: number; credits: number; debitTotal: number; creditTotal: number;
    }
  | { ok: false; error: string };

async function setting(db: SQLiteDatabase, key: string): Promise<string | null> {
  const r = await db.getFirstAsync<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
  return r ? r.value : null;
}

async function putSetting(db: SQLiteDatabase, key: string, value: string): Promise<void> {
  await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, value);
}

export async function getInboxConfig(db: SQLiteDatabase): Promise<InboxConfig> {
  return {
    url: (await setting(db, 'inbox_url')) ?? '',
    enabled: (await setting(db, 'inbox_enabled')) === 'on',
    token: (await SecureStore.getItemAsync(TOKEN_KEY)) ?? '',
  };
}

// Returns an error message, or null when saved.
export async function saveInboxConfig(db: SQLiteDatabase, cfg: InboxConfig): Promise<string | null> {
  const url = normalizeInboxUrl(cfg.url);
  if (cfg.url.trim() && url === null) return 'The URL must start with https://';
  if (cfg.enabled && (!url || !cfg.token.trim())) return 'Enter the URL and the secret first.';
  await putSetting(db, 'inbox_url', url ?? '');
  await putSetting(db, 'inbox_enabled', cfg.enabled ? 'on' : 'off');
  if (cfg.token.trim()) await SecureStore.setItemAsync(TOKEN_KEY, cfg.token.trim());
  else await SecureStore.deleteItemAsync(TOKEN_KEY);
  autoSyncListeners.forEach((l) => l()); // Home shows "Last synced" only while the inbox is on
  return null;
}

// Auto sync: whether the app checks the inbox by itself (when it opens, comes back to the
// foreground, and every `everySec` while open), or only on "Check now" / pull-to-refresh.
// On, every 30 seconds, unless the user changed it.
export const AUTO_SYNC_CHOICES = [30, 60, 300, 900] as const;
export type AutoSyncEvery = (typeof AUTO_SYNC_CHOICES)[number];

export interface AutoSync {
  on: boolean;
  everySec: AutoSyncEvery;
}

const autoSyncListeners = new Set<() => void>();

// AppSync and Home listen so a change in Settings (auto sync, or the inbox on / off)
// applies straight away.
export function onAutoSyncChange(cb: () => void): () => void {
  autoSyncListeners.add(cb);
  return () => {
    autoSyncListeners.delete(cb);
  };
}

export async function getAutoSync(db: SQLiteDatabase): Promise<AutoSync> {
  const every = Number(await setting(db, 'inbox_auto_every'));
  return {
    on: (await setting(db, 'inbox_auto')) !== 'off',
    everySec: (AUTO_SYNC_CHOICES as readonly number[]).includes(every) ? (every as AutoSyncEvery) : 30,
  };
}

export async function saveAutoSync(db: SQLiteDatabase, auto: AutoSync): Promise<void> {
  await putSetting(db, 'inbox_auto', auto.on ? 'on' : 'off');
  await putSetting(db, 'inbox_auto_every', String(auto.everySec));
  autoSyncListeners.forEach((l) => l());
}

async function call(
  url: string, token: string, method: 'GET' | 'POST', path: string, body?: unknown,
): Promise<{ status: number; data: any }> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(`${url}${path}`, {
      method,
      signal: ctl.signal,
      headers: {
        authorization: `Bearer ${token}`,
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    let data: any = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

let running = false;

// Saves everything waiting in the inbox, then tells the inbox to delete what was
// saved. Nothing is deleted unless it was saved first, so a failure loses nothing.
// Messages already saved are skipped by the normal duplicate check.
export async function syncInbox(db: SQLiteDatabase, force = false): Promise<SyncResult | null> {
  if (running) return null;
  const cfg = await getInboxConfig(db);
  if (!force && !cfg.enabled) return null;
  const url = normalizeInboxUrl(cfg.url);
  if (!url || !cfg.token) return { ok: false, error: 'Set the URL and the secret in Settings.' };
  running = true;
  try {
    const pending = await call(url, cfg.token, 'GET', '/pending');
    if (pending.status === 401) return { ok: false, error: 'The secret was rejected.' };
    if (pending.status !== 200 || !Array.isArray(pending.data?.messages)) {
      return { ok: false, error: `The inbox answered with an error (${pending.status}).` };
    }
    const out = {
      ok: true as const, added: 0, duplicate: 0, unparsed: 0,
      debits: 0, credits: 0, debitTotal: 0, creditTotal: 0,
    };
    const done: string[] = [];
    for (const m of pending.data.messages as Array<{ id: string; text: string }>) {
      const res = await ingestSms(db, m.text);
      if (res.status === 'added') {
        out.added += 1;
        if (res.parsed.type === 'credit') {
          out.credits += 1;
          out.creditTotal += res.parsed.amount;
        } else {
          out.debits += 1;
          out.debitTotal += res.parsed.amount;
        }
        notifyBudgetAlerts(res.alerts);
      } else if (res.status === 'duplicate') out.duplicate += 1;
      else out.unparsed += 1;
      done.push(m.id);
    }
    if (done.length > 0) await call(url, cfg.token, 'POST', '/ack', { ids: done });
    return out;
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    running = false;
  }
}

// Deletes every message still waiting in the cloud inbox without saving it (used by
// "Erase all data", so erased messages cannot come back). Returns how many were cleared,
// or null when the inbox is not set up. Throws when it cannot be reached.
export async function clearInbox(db: SQLiteDatabase): Promise<number | null> {
  const cfg = await getInboxConfig(db);
  const url = normalizeInboxUrl(cfg.url);
  if (!url || !cfg.token) return null;
  let cleared = 0;
  for (let round = 0; round < 10; round += 1) {
    const pending = await call(url, cfg.token, 'GET', '/pending');
    if (pending.status !== 200 || !Array.isArray(pending.data?.messages)) {
      throw new Error(`The inbox answered with an error (${pending.status}).`);
    }
    const ids = (pending.data.messages as Array<{ id: string }>).map((m) => m.id);
    if (ids.length === 0) break;
    await call(url, cfg.token, 'POST', '/ack', { ids });
    cleared += ids.length;
  }
  return cleared;
}
