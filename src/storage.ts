import type { SQLiteDatabase } from 'expo-sqlite';

export interface StorageRow {
  key: string;
  label: string;
  rows: number;
  bytes: number | null; // null when SQLite can't report per-table sizes
}

export interface StorageInfo {
  totalBytes: number; // the whole database file
  freeBytes: number; // pages SQLite has reserved but not used
  smsBytes: number; // the original SMS text, which sits inside the transactions table
  rows: StorageRow[];
}

const LABELS: Record<string, string> = {
  transactions: 'Transactions',
  merchants: 'People',
  categories: 'Categories',
  loans: 'Lend & borrow',
  loan_payments: 'Lend & borrow',
  card_info: 'Credit cards',
  settings: 'Settings',
};

// How much of the app's database each kind of data uses. Sizes come from SQLite's
// own page accounting, so they are exact for the database, not an estimate.
export async function storageInfo(db: SQLiteDatabase): Promise<StorageInfo> {
  const one = async (sql: string) => (await db.getFirstAsync<{ v: number }>(sql))?.v ?? 0;
  const pageSize = await one('SELECT page_size AS v FROM pragma_page_size');
  const pageCount = await one('SELECT page_count AS v FROM pragma_page_count');
  const freePages = await one('SELECT freelist_count AS v FROM pragma_freelist_count');

  const objects = await db.getAllAsync<{ name: string; tbl_name: string; type: string }>(
    "SELECT name, tbl_name, type FROM sqlite_master WHERE type IN ('table','index') AND name NOT LIKE 'sqlite_%'",
  );
  const tables = objects.filter((o) => o.type === 'table').map((o) => o.name);
  const ownerOf = new Map(objects.map((o) => [o.name, o.tbl_name]));

  // Per-table bytes (indexes counted with their table). dbstat isn't in every SQLite build.
  const bytesByTable = new Map<string, number>();
  try {
    const stats = await db.getAllAsync<{ name: string; bytes: number }>(
      'SELECT name, SUM(pgsize) AS bytes FROM dbstat GROUP BY name',
    );
    for (const s of stats) {
      const table = ownerOf.get(s.name);
      if (table) bytesByTable.set(table, (bytesByTable.get(table) ?? 0) + s.bytes);
    }
  } catch {
    bytesByTable.clear();
  }

  const grouped = new Map<string, StorageRow>();
  for (const table of tables) {
    const rows = await one(`SELECT COUNT(*) AS v FROM "${table}"`);
    const label = LABELS[table] ?? table;
    const bytes = bytesByTable.has(table) ? bytesByTable.get(table)! : null;
    const prev = grouped.get(label);
    grouped.set(label, {
      key: label, label,
      rows: (prev?.rows ?? 0) + rows,
      bytes: bytes === null && prev?.bytes == null ? null : (prev?.bytes ?? 0) + (bytes ?? 0),
    });
  }

  const smsBytes = await one('SELECT COALESCE(SUM(LENGTH(raw_text)), 0) AS v FROM transactions');
  const rows = Array.from(grouped.values()).sort(
    (a, b) => (b.bytes ?? b.rows) - (a.bytes ?? a.rows),
  );
  return { totalBytes: pageSize * pageCount, freeBytes: pageSize * freePages, smsBytes, rows };
}
