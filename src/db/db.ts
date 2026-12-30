import type { SQLiteDatabase } from 'expo-sqlite';
import { parseSms, ParsedSms } from '../parser/smsParser';
import { normalizeMerchant, displayMerchant, rawMerchantName } from '../parser/merchant';
import { crossed } from '../budgets';
import type { ImportRow } from '../csvImport';
import { REPAID_CATEGORY, SplitPerson, splitProblem } from '../split';
import { LAYOUT_VERSION, LayoutPage, parseLayout, SavedLayout } from '../layout';
import {
  DEFAULT_ICON_BY_NAME, isIconChoice, pickUnusedIcon, setCategoryColorMap, setCategoryIconMap,
} from '../categoryIcons';

// The database closes when the app reloads; a query still in flight then rejects
// with "Access to closed resource". Use as `.catch(ignoreClosed)` on screen
// loaders to ignore exactly that error and rethrow anything else.
export function ignoreClosed(e: unknown): void {
  if (!(e instanceof Error && /closed resource/i.test(e.message))) throw e;
}

// 'expense' is for payments (debits), 'income' for money received (credits), and
// 'both' can be used for either.
export type CategoryKind = 'expense' | 'income' | 'both';

export interface Category {
  id: number;
  name: string;
  monthly_limit: number | null;
  kind: CategoryKind;
  parent_id: number | null;
  icon: string | null; // top-level categories only; sub-categories show their parent's
  color?: string | null; // top-level categories only; picked in the Edit category sheet
}

export interface Txn {
  id: number;
  amount: number;
  type: 'debit' | 'credit';
  occurred_at: string;
  time_assumed: number;
  merchant_key: string | null;
  // Label if you set one, otherwise the name as written in the SMS.
  merchant_name: string | null;
  label: string | null; // the label you set on the merchant, if any
  sms_name: string | null; // the name as written in this transaction's message
  category_id: number | null;
  category_name: string | null; // "Parent › Sub" for sub-categories
  last4: string | null;
  bank: string | null;
  channel: string | null;
  is_transfer: number;
  needs_review: number;
  loan_id: number | null; // the Lend & borrow entry this payment created or repaid
  loan_payment_id: number | null; // set when it is a repayment
  loan_person: string | null;
  loan_direction: 'lent' | 'borrowed' | null;
  split_share?: number | null; // your part of a split payment (0 = none); null when not split
  raw_text: string | null; // the SMS as received (null for manual entries)
  note: string | null; // free text typed when adding a payment by hand
}

// Parent -> sub-categories. Sub-category names must be unique across all
// categories (the name column is UNIQUE).
const EXPENSE_SEED: Record<string, string[]> = {
  Food: ['Restaurants', 'Food Delivery', 'Tea & Snacks'],
  Groceries: ['Supermarket', 'Vegetables & Fruits'],
  Transport: ['Fuel', 'Cab & Auto', 'Public Transport'],
  Shopping: ['Clothing', 'Electronics', 'Online Shopping'],
  Bills: ['Electricity', 'Mobile & Internet', 'Subscriptions'],
  Investments: ['Mutual Funds', 'Stocks'],
  Health: ['Medical', 'Pharmacy'],
  Entertainment: ['Movies & Events', 'Games'],
  Rent: [],
  Other: [],
};
const INCOME_SEED: Record<string, string[]> = {
  Salary: [],
  Refund: [],
  Interest: [],
  'Gift Received': [],
  [REPAID_CATEGORY]: [],
  'Other Income': [],
};

// Credits and debits share merchant names (e.g. a friend), but need different
// category sets, so credit merchants get their own key.
// One merchant per name, for money paid and money received alike.
export function merchantKeyFor(counterparty: string | undefined): string {
  const base = counterparty ? normalizeMerchant(counterparty) : '';
  return base || 'unspecified';
}

// A merchant has one default category per direction: `category_id` is used for
// payments you make, `credit_category_id` for money you receive.
type Direction = 'debit' | 'credit';
function defaultColumn(type: Direction): 'category_id' | 'credit_category_id' {
  return type === 'credit' ? 'credit_category_id' : 'category_id';
}

async function hasColumn(db: SQLiteDatabase, table: string, column: string): Promise<boolean> {
  const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return cols.some((c) => c.name === column);
}

// SQL twin of isCounted (split.ts), for rows that are not transfers: borrowed money and
// paying it back need no category, money lent and its repayments do.
const NEEDS_CATEGORY = "(loan_id IS NULL OR (type = 'debit') = (loan_payment_id IS NULL))";

async function seedCategories(db: SQLiteDatabase): Promise<void> {
  const groups: Array<[CategoryKind, Record<string, string[]>]> = [
    ['expense', EXPENSE_SEED],
    ['income', INCOME_SEED],
  ];
  for (const [kind, seed] of groups) {
    for (const [parent, subs] of Object.entries(seed)) {
      await db.runAsync(
        'INSERT OR IGNORE INTO categories (name, kind) VALUES (?, ?)', parent, kind,
      );
      const p = await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM categories WHERE name = ?', parent,
      );
      if (!p) continue;
      for (const sub of subs) {
        await db.runAsync(
          'INSERT OR IGNORE INTO categories (name, kind, parent_id) VALUES (?, ?, ?)',
          sub, kind, p.id,
        );
      }
    }
  }
}

// Gives every top-level category without an icon one nobody else has: the built-in default
// for its name when that is free, otherwise the next unused icon.
async function assignMissingIcons(db: SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<{ id: number; name: string; icon: string | null }>(
    'SELECT id, name, icon FROM categories WHERE parent_id IS NULL ORDER BY id',
  );
  const used = new Set(rows.map((r) => r.icon).filter((i): i is string => i !== null));
  const missing = rows.filter((r) => r.icon === null);
  const give = async (id: number, icon: string) => {
    await db.runAsync('UPDATE categories SET icon = ? WHERE id = ?', icon, id);
    used.add(icon);
  };
  const stillMissing: typeof missing = [];
  for (const r of missing) {
    const d = DEFAULT_ICON_BY_NAME[r.name.trim().toLowerCase()];
    if (d && !used.has(d)) await give(r.id, d);
    else stillMissing.push(r);
  }
  for (const r of stillMissing) {
    const pick = pickUnusedIcon(used);
    if (pick) await give(r.id, pick);
  }
  // Repair: "Gift" was once handed a beer mug (the gift icon belongs to "Gift received").
  const gift = rows.find((r) => r.name.trim().toLowerCase() === 'gift');
  if (gift?.icon === 'beer' && !used.has('heart')) {
    await db.runAsync("UPDATE categories SET icon = 'heart' WHERE id = ? AND icon = 'beer'", gift.id);
  }
}

// Tells the UI which icon each top-level category has (it looks icons up by name).
export async function refreshCategoryIcons(db: SQLiteDatabase): Promise<void> {
  const rows = await db.getAllAsync<{ name: string; icon: string; color: string | null }>(
    'SELECT name, icon, color FROM categories WHERE parent_id IS NULL AND icon IS NOT NULL',
  );
  setCategoryIconMap(new Map(rows.map((r) => [r.name.trim().toLowerCase(), r.icon])));
  setCategoryColorMap(new Map(
    rows.filter((r) => r.color).map((r) => [r.name.trim().toLowerCase(), r.color as string]),
  ));
}

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      monthly_limit REAL
    );
    CREATE TABLE IF NOT EXISTS merchants (
      key TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category_id INTEGER REFERENCES categories(id)
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      amount REAL NOT NULL,
      type TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      merchant_key TEXT REFERENCES merchants(key),
      category_id INTEGER REFERENCES categories(id),
      last4 TEXT,
      bank TEXT,
      channel TEXT,
      ref TEXT,
      source TEXT NOT NULL,
      raw_text TEXT,
      is_transfer INTEGER NOT NULL DEFAULT 0,
      needs_review INTEGER NOT NULL DEFAULT 0,
      dedupe_key TEXT UNIQUE
    );
    CREATE INDEX IF NOT EXISTS idx_txn_date ON transactions(occurred_at);
  `);

  // v2: income categories and sub-categories.
  if (!(await hasColumn(db, 'categories', 'kind'))) {
    await db.execAsync("ALTER TABLE categories ADD COLUMN kind TEXT NOT NULL DEFAULT 'expense'");
  }
  if (!(await hasColumn(db, 'categories', 'parent_id'))) {
    await db.execAsync('ALTER TABLE categories ADD COLUMN parent_id INTEGER REFERENCES categories(id)');
  }
  // v3: merchant aliases (a merged merchant points at the one it was merged into).
  if (!(await hasColumn(db, 'merchants', 'alias_of'))) {
    await db.execAsync('ALTER TABLE merchants ADD COLUMN alias_of TEXT');
  }

  // v4: merchants keep the name as seen in SMS (`name`) plus an optional
  // user-set `label`. Earlier versions overwrote `name` when renaming, so move
  // any renamed value into `label` and restore the default name from the key.
  if (!(await hasColumn(db, 'merchants', 'label'))) {
    await db.execAsync('ALTER TABLE merchants ADD COLUMN label TEXT');
    const rows = await db.getAllAsync<{ key: string; name: string }>(
      'SELECT key, name FROM merchants',
    );
    for (const r of rows) {
      const base = r.key.replace(/\|in$/, '');
      if (base === 'unspecified') continue;
      const original = displayMerchant(base);
      if (r.name !== original) {
        await db.runAsync(
          'UPDATE merchants SET label = ?, name = ? WHERE key = ?', r.name, original, r.key,
        );
      }
    }
  }
  if (!(await hasColumn(db, 'transactions', 'note'))) {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN note TEXT');
  }
  // Every transaction remembers the name used in its own SMS.
  if (!(await hasColumn(db, 'transactions', 'counterparty'))) {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN counterparty TEXT');
    const withText = await db.getAllAsync<{ id: number; raw_text: string }>(
      'SELECT id, raw_text FROM transactions WHERE raw_text IS NOT NULL',
    );
    for (const t of withText) {
      const cp = parseSms(t.raw_text)?.counterparty;
      if (cp) {
        await db.runAsync(
          'UPDATE transactions SET counterparty = ? WHERE id = ?', rawMerchantName(cp), t.id,
        );
      }
    }
    await db.execAsync(`
      UPDATE transactions SET counterparty =
        (SELECT name FROM merchants m WHERE m.key = transactions.merchant_key)
      WHERE counterparty IS NULL AND merchant_key IS NOT NULL;
    `);
  }
  // HDFC SMS carry no time, so any time stored for them was the time the
  // message reached the app: an assumption.
  if (!(await hasColumn(db, 'transactions', 'time_assumed'))) {
    await db.execAsync(`
      ALTER TABLE transactions ADD COLUMN time_assumed INTEGER NOT NULL DEFAULT 0;
      UPDATE transactions SET time_assumed = 1
        WHERE bank = 'HDFC' AND source = 'sms' AND occurred_at NOT LIKE '%T00:00:00';
    `);
  }

  // v5: budgets (categories.monthly_limit + settings), lend/borrow ledger, cards.
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS loans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      person TEXT NOT NULL,
      direction TEXT NOT NULL,
      amount REAL NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS loan_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      loan_id INTEGER NOT NULL,
      amount REAL NOT NULL,
      paid_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS card_info (
      bank TEXT NOT NULL,
      last4 TEXT NOT NULL,
      available REAL,
      available_at TEXT,
      credit_limit REAL,
      PRIMARY KEY (bank, last4)
    );
  `);

  await seedCategories(db);

  if (!(await hasColumn(db, 'categories', 'icon'))) {
    await db.execAsync('ALTER TABLE categories ADD COLUMN icon TEXT');
  }
  if (!(await hasColumn(db, 'categories', 'color'))) {
    await db.execAsync('ALTER TABLE categories ADD COLUMN color TEXT');
  }
  if (!(await hasColumn(db, 'categories', 'sort_order'))) {
    await db.execAsync('ALTER TABLE categories ADD COLUMN sort_order INTEGER');
  }
  await assignMissingIcons(db);
  // No two categories may share an icon (sub-categories keep icon NULL).
  await db.execAsync(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_categories_icon ON categories(icon) WHERE icon IS NOT NULL',
  );
  await refreshCategoryIcons(db);

  if (!(await hasColumn(db, 'loans', 'due_date'))) {
    await db.execAsync('ALTER TABLE loans ADD COLUMN due_date TEXT');
  }
  if (!(await hasColumn(db, 'transactions', 'loan_id'))) {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN loan_id INTEGER');
  }
  if (!(await hasColumn(db, 'transactions', 'loan_payment_id'))) {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN loan_payment_id INTEGER');
  }
  if (!(await hasColumn(db, 'transactions', 'split_share'))) {
    await db.execAsync('ALTER TABLE transactions ADD COLUMN split_share REAL');
  }
  if (!(await hasColumn(db, 'loans', 'split_txn_id'))) {
    await db.execAsync('ALTER TABLE loans ADD COLUMN split_txn_id INTEGER');
  }

  if (!(await hasColumn(db, 'merchants', 'credit_category_id'))) {
    await db.execAsync('ALTER TABLE merchants ADD COLUMN credit_category_id INTEGER');
  }

  // Legacy (before merchants were unified): move credits onto their own "|in"
  // merchants and clear any expense category they inherited. Runs only on
  // databases that have not been unified yet.
  const unified = await db.getFirstAsync(
    "SELECT 1 FROM settings WHERE key = 'merchants_unified_v1'",
  );
  if (!unified) await db.execAsync(`
    INSERT OR IGNORE INTO merchants (key, name) VALUES ('unspecified', 'Unspecified');
    INSERT OR IGNORE INTO merchants (key, name) VALUES ('unspecified|in', 'Unspecified');
    UPDATE transactions SET merchant_key = 'unspecified'
      WHERE merchant_key IS NULL AND type = 'debit' AND is_transfer = 0;
    UPDATE transactions SET merchant_key = 'unspecified|in'
      WHERE merchant_key IS NULL AND type = 'credit' AND is_transfer = 0;
    INSERT OR IGNORE INTO merchants (key, name)
      SELECT m.key || '|in', m.name FROM merchants m
      JOIN transactions t ON t.merchant_key = m.key
      WHERE t.type = 'credit' AND m.key NOT LIKE '%|in';
    UPDATE transactions SET merchant_key = merchant_key || '|in'
      WHERE type = 'credit' AND merchant_key IS NOT NULL AND merchant_key NOT LIKE '%|in';
    UPDATE transactions SET category_id = NULL
      WHERE type = 'credit'
        AND category_id IN (SELECT id FROM categories WHERE kind = 'expense');
  `);

  await unifyMerchants(db);
  await repairUnspecifiedMerges(db);

  // Repayments you received are income: file those without a category.
  await db.runAsync(
    `UPDATE transactions SET needs_review = 0,
       category_id = (SELECT id FROM categories WHERE name = ?)
     WHERE category_id IS NULL AND type = 'credit' AND loan_payment_id IS NOT NULL`,
    REPAID_CATEGORY,
  );

  // Anything without a category is waiting for review.
  await db.execAsync(`
    UPDATE transactions SET needs_review = 1
      WHERE is_transfer = 0 AND category_id IS NULL AND ${NEEDS_CATEGORY};
  `);
}

// Money paid and money received used to be separate merchants ("x" and "x|in").
// Fold each "x|in" into "x": its transactions, aliases, label and default
// category (now the "receive" default) move over. Safe to run repeatedly.
async function unifyMerchants(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    const rows = await db.getAllAsync<{
      key: string; name: string; category_id: number | null; label: string | null;
      alias_of: string | null;
    }>("SELECT key, name, category_id, label, alias_of FROM merchants WHERE key LIKE '%|in'");
    for (const m of rows) {
      const base = m.key.slice(0, -3);
      const existing = await db.getFirstAsync('SELECT 1 FROM merchants WHERE key = ?', base);
      if (existing) {
        await db.runAsync(
          `UPDATE merchants SET credit_category_id = COALESCE(credit_category_id, ?),
             label = COALESCE(label, ?) WHERE key = ?`,
          m.category_id, m.label, base,
        );
      } else {
        await db.runAsync(
          `INSERT INTO merchants (key, name, credit_category_id, label, alias_of)
           VALUES (?, ?, ?, ?, ?)`,
          base, m.name, m.category_id, m.label, m.alias_of,
        );
      }
      await db.runAsync('UPDATE transactions SET merchant_key = ? WHERE merchant_key = ?', base, m.key);
      await db.runAsync('UPDATE merchants SET alias_of = ? WHERE alias_of = ?', base, m.key);
      await db.runAsync('DELETE FROM merchants WHERE key = ?', m.key);
    }
    await db.runAsync(
      "UPDATE merchants SET alias_of = SUBSTR(alias_of, 1, LENGTH(alias_of) - 3) WHERE alias_of LIKE '%|in'",
    );
    await db.runAsync("UPDATE merchants SET alias_of = NULL WHERE alias_of = key");
    await db.runAsync(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('merchants_unified_v1', '1')",
    );
  });
}

function dedupeKey(p: ParsedSms): string {
  // The bank reference number is the best identifier; fall back to a
  // composite of account, amount and day for messages without one.
  if (p.ref) return `ref:${p.ref}`;
  return `${p.last4 ?? ''}|${p.type}|${p.amount}|${p.occurredAt.slice(0, 16)}`;
}

function nowLocal(): string {
  const now = new Date();
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

export type IngestResult =
  | {
      status: 'added'; parsed: ParsedSms; needsReview: boolean; merchantName?: string;
      occurredAt: string; timeAssumed: boolean; alerts: BudgetAlert[];
    }
  | { status: 'duplicate' }
  | { status: 'unparsed' };

export async function ingestSms(db: SQLiteDatabase, text: string): Promise<IngestResult> {
  const p = parseSms(text);
  if (!p) return { status: 'unparsed' };

  const counterparty = p.counterparty ? rawMerchantName(p.counterparty) : null;
  let key: string | null = null;
  let categoryId: number | null = null;
  let label: string | null = null;
  if (!p.isTransfer) {
    key = merchantKeyFor(p.counterparty);
    const sel = 'SELECT category_id, credit_category_id, alias_of, label FROM merchants WHERE key = ?';
    type MRow = {
      category_id: number | null; credit_category_id: number | null;
      alias_of: string | null; label: string | null;
    };
    let m = await db.getFirstAsync<MRow>(sel, key);
    if (m?.alias_of) {
      // This name was merged into another merchant: use that one.
      key = m.alias_of;
      m = await db.getFirstAsync<MRow>(sel, key);
    }
    if (!m) {
      await db.runAsync(
        'INSERT INTO merchants (key, name) VALUES (?, ?)', key, counterparty ?? 'Unspecified',
      );
    } else {
      categoryId = p.type === 'credit' ? m.credit_category_id : m.category_id;
      label = m.label;
    }
  }
  const needsReview = !p.isTransfer && categoryId === null ? 1 : 0;

  // Some banks (HDFC) send a date but no time. If that date is today, use the
  // time the message reached the app, and flag it as an assumption.
  let occurredAt = p.occurredAt;
  let timeAssumed = 0;
  const now = nowLocal();
  if (occurredAt.endsWith('T00:00:00') && occurredAt.slice(0, 10) === now.slice(0, 10)) {
    occurredAt = now;
    timeAssumed = 1;
  }

  const res = await db.runAsync(
    `INSERT OR IGNORE INTO transactions
     (amount, type, occurred_at, time_assumed, merchant_key, category_id, last4, bank, channel,
      ref, source, raw_text, is_transfer, needs_review, dedupe_key, counterparty)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sms', ?, ?, ?, ?, ?)`,
    p.amount, p.type, occurredAt, timeAssumed, key, categoryId, p.last4 ?? null, p.bank,
    p.channel, p.ref ?? null, text, p.isTransfer ? 1 : 0, needsReview, dedupeKey(p), counterparty,
  );
  if (res.changes === 0) return { status: 'duplicate' };

  // Credit card SMS report the remaining limit: keep the latest per card.
  if (p.availableLimit !== undefined && p.last4 && p.bank !== 'UNKNOWN') {
    await db.runAsync(
      `INSERT INTO card_info (bank, last4, available, available_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(bank, last4) DO UPDATE SET
         available = excluded.available, available_at = excluded.available_at
       WHERE excluded.available_at >= COALESCE(card_info.available_at, '')`,
      p.bank, p.last4, p.availableLimit, p.occurredAt,
    );
  }

  const merchantName = key ? (label ?? counterparty ?? 'Unspecified') : undefined;
  const alerts = await checkBudgets(db, res.lastInsertRowId);
  return {
    status: 'added', parsed: p, needsReview: needsReview === 1, merchantName,
    occurredAt, timeAssumed: timeAssumed === 1, alerts,
  };
}

// Returns the new transaction's id.
// A hand-entered transaction: paid ('debit') or received ('credit'). It takes the
// merchant's default category for that direction, or goes to To review.
export async function addManual(
  db: SQLiteDatabase, amount: number, merchant: string, categoryId: number | null,
  type: Direction = 'debit', occurredAt: string = nowLocal(), note: string | null = null,
): Promise<number> {
  const typed = merchant.trim();
  let key = merchantKeyFor(typed);
  const alias = await db.getFirstAsync<{ alias_of: string | null }>(
    'SELECT alias_of FROM merchants WHERE key = ?', key,
  );
  if (alias?.alias_of) key = alias.alias_of;
  await db.runAsync(
    'INSERT OR IGNORE INTO merchants (key, name) VALUES (?, ?)', key, typed || 'Unspecified',
  );
  const col = defaultColumn(type);
  const m = await db.getFirstAsync<{ category_id: number | null }>(
    `SELECT ${col} AS category_id FROM merchants WHERE key = ?`, key,
  );
  const finalCategory = categoryId ?? m?.category_id ?? null;
  const res = await db.runAsync(
    `INSERT INTO transactions
     (amount, type, occurred_at, merchant_key, category_id, source, needs_review, counterparty, note)
     VALUES (?, ?, ?, ?, ?, 'manual', ?, ?, ?)`,
    amount, type, occurredAt, key, finalCategory, finalCategory === null ? 1 : 0, typed || null,
    note?.trim() || null,
  );
  return res.lastInsertRowId;
}

const TXN_SELECT = `SELECT t.id, t.amount, t.type, t.occurred_at, t.time_assumed, t.merchant_key,
            COALESCE(m.label, t.counterparty, m.name) AS merchant_name,
            m.label AS label, COALESCE(t.counterparty, m.name) AS sms_name,
            t.category_id,
            CASE WHEN p.name IS NOT NULL THEN p.name || ' › ' || c.name ELSE c.name END
              AS category_name,
            t.last4, t.bank, t.channel, t.is_transfer, t.needs_review,
            t.loan_id, t.loan_payment_id, ln.person AS loan_person, ln.direction AS loan_direction,
            t.split_share, t.raw_text, t.note
     FROM transactions t
     LEFT JOIN loans ln ON ln.id = t.loan_id
     LEFT JOIN merchants m ON m.key = t.merchant_key
     LEFT JOIN categories c ON c.id = t.category_id
     LEFT JOIN categories p ON p.id = c.parent_id`;

export async function listTransactions(
  db: SQLiteDatabase, reviewOnly = false, limit = 500,
): Promise<Txn[]> {
  return db.getAllAsync<Txn>(
    `${TXN_SELECT}
     ${reviewOnly ? `WHERE t.needs_review = 1 AND ${NEEDS_CATEGORY}` : ''}
     ORDER BY t.occurred_at DESC LIMIT ${Math.max(1, Math.floor(limit))}`,
  );
}

// Transactions whose day (YYYY-MM-DD) falls within [from, to], newest first.
export async function listTransactionsBetween(
  db: SQLiteDatabase, from: string, to: string,
): Promise<Txn[]> {
  return db.getAllAsync<Txn>(
    `${TXN_SELECT}
     WHERE substr(t.occurred_at, 1, 10) BETWEEN ? AND ?
     ORDER BY t.occurred_at DESC`,
    from, to,
  );
}

export async function getTransaction(db: SQLiteDatabase, id: number): Promise<Txn | null> {
  return db.getFirstAsync<Txn>(`${TXN_SELECT} WHERE t.id = ?`, id);
}

export async function listCategories(db: SQLiteDatabase): Promise<Category[]> {
  return db.getAllAsync<Category>(
    `SELECT id, name, monthly_limit, kind, parent_id, icon, color FROM categories
     ORDER BY CASE WHEN sort_order IS NULL THEN 1 ELSE 0 END, sort_order,
              CASE WHEN lower(name) = 'other' THEN 1 ELSE 0 END, name`,
  );
}

// Saves the order of the top-level categories you can see for one side (expense or income).
// `shownIds` is the new order of just those; the others keep their places, so "Both"
// categories stay consistent on the other side.
export async function setCategoryOrder(db: SQLiteDatabase, shownIds: number[]): Promise<void> {
  const all = (await listCategories(db)).filter((c) => c.parent_id === null).map((c) => c.id);
  const shown = new Set(shownIds);
  let next = 0;
  const merged = all.map((id) => (shown.has(id) ? shownIds[next++] : id));
  await db.withTransactionAsync(async () => {
    for (let i = 0; i < merged.length; i++) {
      await db.runAsync('UPDATE categories SET sort_order = ? WHERE id = ?', i, merged[i]);
    }
  });
}

// Creates a category (or a sub-category when `parentId` is given; it then takes the
// parent's kind). Names are unique, ignoring case. Returns why it failed, or 'ok'.
// A top-level category gets `icon` (or the next unused one); 'taken' means another category
// already has that icon.
export async function createCategory(
  db: SQLiteDatabase, name: string, kind: CategoryKind, parentId: number | null,
  icon?: string | null, color?: string | null,
): Promise<'ok' | 'empty' | 'exists' | 'taken'> {
  const n = name.trim();
  if (!n) return 'empty';
  const taken = await db.getFirstAsync(
    'SELECT 1 FROM categories WHERE LOWER(name) = LOWER(?)', n,
  );
  if (taken) return 'exists';
  let finalKind = kind;
  if (parentId !== null) {
    const p = await db.getFirstAsync<{ kind: CategoryKind }>(
      'SELECT kind FROM categories WHERE id = ?', parentId,
    );
    if (p) finalKind = p.kind;
  }
  let finalIcon: string | null = null;
  if (parentId === null) {
    if (icon) {
      if (!isIconChoice(icon)) return 'taken';
      const used = await db.getFirstAsync('SELECT 1 FROM categories WHERE icon = ?', icon);
      if (used) return 'taken';
      finalIcon = icon;
    } else {
      const rows = await db.getAllAsync<{ icon: string }>(
        'SELECT icon FROM categories WHERE icon IS NOT NULL',
      );
      finalIcon = pickUnusedIcon(new Set(rows.map((r) => r.icon)));
    }
  }
  await db.runAsync(
    'INSERT INTO categories (name, kind, parent_id, icon, color) VALUES (?, ?, ?, ?, ?)',
    n, finalKind, parentId, finalIcon, parentId === null ? color ?? null : null,
  );
  await refreshCategoryIcons(db);
  return 'ok';
}

// Rename a category. Names stay unique (case-insensitive) across all categories.
export async function renameCategory(
  db: SQLiteDatabase, id: number, name: string,
): Promise<'ok' | 'empty' | 'exists'> {
  const n = name.trim();
  if (!n) return 'empty';
  const taken = await db.getFirstAsync(
    'SELECT 1 FROM categories WHERE LOWER(name) = LOWER(?) AND id <> ?', n, id,
  );
  if (taken) return 'exists';
  await db.runAsync('UPDATE categories SET name = ? WHERE id = ?', n, id);
  await refreshCategoryIcons(db);
  return 'ok';
}

// Changes a top-level category's icon. 'taken' = another category has it.
export async function setCategoryIcon(
  db: SQLiteDatabase, id: number, icon: string,
): Promise<'ok' | 'taken' | 'invalid'> {
  if (!isIconChoice(icon)) return 'invalid';
  const taken = await db.getFirstAsync('SELECT 1 FROM categories WHERE icon = ? AND id <> ?', icon, id);
  if (taken) return 'taken';
  await db.runAsync('UPDATE categories SET icon = ? WHERE id = ? AND parent_id IS NULL', icon, id);
  await refreshCategoryIcons(db);
  return 'ok';
}

// Sets (or with null clears) a top-level category's colour.
export async function setCategoryColor(
  db: SQLiteDatabase, id: number, color: string | null,
): Promise<void> {
  await db.runAsync('UPDATE categories SET color = ? WHERE id = ? AND parent_id IS NULL', color, id);
  await refreshCategoryIcons(db);
}

// Change what a top-level category is for; its sub-categories follow.
export async function setCategoryKind(
  db: SQLiteDatabase, id: number, kind: CategoryKind,
): Promise<void> {
  await db.runAsync('UPDATE categories SET kind = ? WHERE id = ? OR parent_id = ?', kind, id, id);
}

// How many transactions use this category or any of its sub-categories.
export async function categoryUseCount(db: SQLiteDatabase, id: number): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions
     WHERE category_id = ? OR category_id IN (SELECT id FROM categories WHERE parent_id = ?)`,
    id, id,
  );
  return r?.n ?? 0;
}

// Removes a category and its sub-categories. Transactions that used them become
// uncategorised and go to To review; merchant defaults pointing at them are cleared.
export async function removeCategory(db: SQLiteDatabase, id: number): Promise<void> {
  await db.withTransactionAsync(async () => {
    const ids = [id, ...(await db.getAllAsync<{ id: number }>(
      'SELECT id FROM categories WHERE parent_id = ?', id,
    )).map((r) => r.id)];
    const marks = ids.map(() => '?').join(', ');
    await db.runAsync(
      `UPDATE transactions SET category_id = NULL, needs_review = 1
       WHERE category_id IN (${marks}) AND is_transfer = 0`,
      ...ids,
    );
    await db.runAsync(
      `UPDATE merchants SET category_id = NULL WHERE category_id IN (${marks})`, ...ids,
    );
    await db.runAsync(
      `UPDATE merchants SET credit_category_id = NULL WHERE credit_category_id IN (${marks})`, ...ids,
    );
    await db.runAsync(`DELETE FROM categories WHERE id IN (${marks})`, ...ids);
  });
  await refreshCategoryIcons(db);
}

export async function getMerchantDefaults(
  db: SQLiteDatabase, key: string,
): Promise<{ pay: number | null; receive: number | null }> {
  const m = await db.getFirstAsync<{ category_id: number | null; credit_category_id: number | null }>(
    'SELECT category_id, credit_category_id FROM merchants WHERE key = ?', key,
  );
  return { pay: m?.category_id ?? null, receive: m?.credit_category_id ?? null };
}

export async function getTxnCategory(db: SQLiteDatabase, id: number): Promise<number | null> {
  const t = await db.getFirstAsync<{ category_id: number | null }>(
    'SELECT category_id FROM transactions WHERE id = ?', id,
  );
  return t?.category_id ?? null;
}

// Change the category of one transaction only; the merchant's defaults and its
// other transactions are untouched.
// If the merchant has no default yet for this direction (paid / received), this
// category becomes it, so the next one is pre-filled (you can still change that too).
export async function setTxnCategory(
  db: SQLiteDatabase, id: number, categoryId: number | null, setDefault = true,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      'UPDATE transactions SET category_id = ?, needs_review = ? WHERE id = ?',
      categoryId, categoryId === null ? 1 : 0, id,
    );
    if (categoryId === null || !setDefault) return;
    const t = await db.getFirstAsync<{ type: Direction; merchant_key: string | null }>(
      'SELECT type, merchant_key FROM transactions WHERE id = ?', id,
    );
    if (!t?.merchant_key) return;
    const col = defaultColumn(t.type);
    await db.runAsync(
      `UPDATE merchants SET ${col} = ? WHERE ${col} IS NULL AND key = ?`, categoryId, t.merchant_key,
    );
  });
}

// Remove a merchant's default for one direction, and the category of its
// transactions in that direction: they go back to the To review list.
export async function clearMerchantCategory(
  db: SQLiteDatabase, key: string, type: Direction,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE merchants SET ${defaultColumn(type)} = NULL WHERE key = ?`, key);
    await db.runAsync(
      `UPDATE transactions SET category_id = NULL, needs_review = 1
       WHERE merchant_key = ? AND type = ? AND is_transfer = 0`,
      key, type,
    );
  });
}

export interface MerchantInfo {
  name: string; // as seen in SMS
  label: string | null; // set by you
}

export async function getMerchantInfo(db: SQLiteDatabase, key: string): Promise<MerchantInfo> {
  const m = await db.getFirstAsync<MerchantInfo>(
    'SELECT name, label FROM merchants WHERE key = ?', key,
  );
  return m ?? { name: key, label: null };
}

// Empty label removes it, so the app goes back to showing SMS names.
// Labels are unique (case-insensitive). Returns the merchant that already uses
// the label when it is taken, otherwise saves it and returns null.
export async function setMerchantLabel(
  db: SQLiteDatabase, key: string, label: string,
): Promise<{ key: string; name: string } | null> {
  const l = label.trim();
  if (l !== '') {
    const taken = await db.getFirstAsync<{ key: string; name: string }>(
      `SELECT key, name FROM merchants
       WHERE key != ? AND label IS NOT NULL AND LOWER(TRIM(label)) = LOWER(?) LIMIT 1`,
      key, l,
    );
    if (taken) return taken;
  }
  await db.runAsync('UPDATE merchants SET label = ? WHERE key = ?', l === '' ? null : l, key);
  return null;
}

export interface MerchantSummary {
  key: string;
  name: string; // label if set, else the SMS name
  label: string | null;
  names: string | null; // all SMS names, comma separated
  alias_count: number;
  ids: string | null; // every name / UPI ID as written in this person's messages, comma separated
}

export async function listMerchantSummaries(db: SQLiteDatabase): Promise<MerchantSummary[]> {
  return db.getAllAsync<MerchantSummary>(
    `SELECT m.key, COALESCE(m.label, m.name) AS name, m.label,
            (SELECT GROUP_CONCAT(n.name, ', ') FROM merchants n
              WHERE n.key = m.key OR n.alias_of = m.key) AS names,
            (SELECT COUNT(*) FROM merchants a WHERE a.alias_of = m.key) AS alias_count,
            (SELECT GROUP_CONCAT(DISTINCT t.counterparty) FROM transactions t
              WHERE t.counterparty IS NOT NULL AND t.merchant_key IN
                (SELECT n.key FROM merchants n WHERE n.key = m.key OR n.alias_of = m.key)) AS ids
     FROM merchants m
     WHERE m.alias_of IS NULL
       AND EXISTS (SELECT 1 FROM transactions t WHERE t.merchant_key = m.key)
     ORDER BY LOWER(COALESCE(m.label, m.name))`,
  );
}

export async function reviewCount(db: SQLiteDatabase): Promise<number> {
  const r = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions
     WHERE needs_review = 1 AND ${NEEDS_CATEGORY}`,
  );
  return r?.n ?? 0;
}

export interface MerchantRow {
  key: string;
  name: string;
  seen?: string | null;
  last?: string | null; // latest transaction, e.g. "credit|1013|2026-12-07T00:00:00"
}

// Merchants of the same kind (spend vs income) that this one can be merged into.
export async function listMergeTargets(
  db: SQLiteDatabase, key: string, query: string,
): Promise<MerchantRow[]> {
  const q = `%${query.trim()}%`;
  return db.getAllAsync<MerchantRow>(
    `SELECT key, COALESCE(label, name) AS name,
       (SELECT group_concat(DISTINCT t.counterparty) FROM transactions t
         WHERE t.merchant_key = merchants.key AND t.counterparty IS NOT NULL) AS seen,
       (SELECT t.type || '|' || t.amount || '|' || t.occurred_at FROM transactions t
         WHERE t.merchant_key = merchants.key ORDER BY t.occurred_at DESC LIMIT 1) AS last
     FROM merchants
     WHERE alias_of IS NULL AND key != ? AND key NOT LIKE 'unspecified%'
       AND (name LIKE ? OR label LIKE ?
            OR key IN (SELECT merchant_key FROM transactions WHERE counterparty LIKE ?))
     ORDER BY COALESCE(label, name) LIMIT 20`,
    key, q, q, q,
  );
}

// Every name this merchant has appeared under in SMS: its own, then the
// names that were merged into it.
export async function listNames(db: SQLiteDatabase, key: string): Promise<MerchantRow[]> {
  return db.getAllAsync<MerchantRow>(
    `SELECT key, name FROM merchants WHERE key = ? OR alias_of = ?
     ORDER BY (key = ?) DESC, name`,
    key, key, key,
  );
}

// Merge `fromKey` into `intoKey` (paid and received alike): its transactions move
// over and future SMS using the old name are mapped to the target. Each
// transaction keeps its own category and SMS name. A default the target lacks is
// taken from the merged merchant; uncategorised transactions take the target's
// default for their direction.
// The "Unspecified" placeholder can't be merged into or out of.
export async function mergeMerchant(
  db: SQLiteDatabase, fromKey: string, intoKey: string,
): Promise<void> {
  if (fromKey === intoKey || isPlaceholder(fromKey) || isPlaceholder(intoKey)) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE merchants SET
         category_id = COALESCE(category_id, (SELECT category_id FROM merchants WHERE key = ?)),
         credit_category_id = COALESCE(credit_category_id,
           (SELECT credit_category_id FROM merchants WHERE key = ?))
       WHERE key = ?`,
      fromKey, fromKey, intoKey,
    );
    await db.runAsync('UPDATE merchants SET alias_of = ? WHERE key = ?', intoKey, fromKey);
    await db.runAsync('UPDATE merchants SET alias_of = ? WHERE alias_of = ?', intoKey, fromKey);
    await db.runAsync('UPDATE transactions SET merchant_key = ? WHERE merchant_key = ?', intoKey, fromKey);
    await applyDefaults(db, intoKey);
  });
}

// Uncategorised transactions of a merchant take its default for their direction.
async function applyDefaults(db: SQLiteDatabase, key: string): Promise<void> {
  for (const type of ['debit', 'credit'] as const) {
    await db.runAsync(
      `UPDATE transactions SET
         category_id = (SELECT ${defaultColumn(type)} FROM merchants WHERE key = ?), needs_review = 0
       WHERE merchant_key = ? AND type = ? AND category_id IS NULL AND is_transfer = 0
         AND (SELECT ${defaultColumn(type)} FROM merchants WHERE key = ?) IS NOT NULL`,
      key, key, type, key,
    );
  }
}

function isPlaceholder(key: string): boolean {
  return key === 'unspecified' || key === 'unspecified|in';
}

// Undo a merge: `childKey` becomes its own merchant again and takes back the
// transactions whose own SMS name maps to it. Uncategorised ones get the child's
// default for their direction, if it has one. Returns how many transactions moved back.
export async function unmergeMerchant(db: SQLiteDatabase, childKey: string): Promise<number> {
  const child = await db.getFirstAsync<{ alias_of: string | null }>(
    'SELECT alias_of FROM merchants WHERE key = ?', childKey,
  );
  if (!child?.alias_of) return 0;
  let moved = 0;
  await db.withTransactionAsync(async () => {
    const rows = await db.getAllAsync<{ id: number; counterparty: string }>(
      `SELECT id, counterparty FROM transactions
       WHERE merchant_key = ? AND counterparty IS NOT NULL`,
      child.alias_of,
    );
    await db.runAsync('UPDATE merchants SET alias_of = NULL WHERE key = ?', childKey);
    for (const r of rows) {
      if (merchantKeyFor(r.counterparty) !== childKey) continue;
      await db.runAsync('UPDATE transactions SET merchant_key = ? WHERE id = ?', childKey, r.id);
      moved++;
    }
    await applyDefaults(db, childKey);
  });
  return moved;
}

// One-time repair: names that were merged into the "Unspecified" placeholders are
// split back out. The affected merchants and transactions are first saved in
// settings ('backup_before_unspecified_repair') so the change can be reversed.
async function repairUnspecifiedMerges(db: SQLiteDatabase): Promise<void> {
  const flag = 'repair_unspecified_merge_v1';
  const done = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?', flag,
  );
  if (done) return;
  const children = await db.getAllAsync<{ key: string }>(
    "SELECT key FROM merchants WHERE alias_of IN ('unspecified', 'unspecified|in')",
  );
  if (children.length > 0) {
    const backup = JSON.stringify({
      merchants: await db.getAllAsync('SELECT * FROM merchants'),
      transactions: await db.getAllAsync(
        'SELECT id, merchant_key, category_id, needs_review FROM transactions',
      ),
    });
    await db.runAsync(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('backup_before_unspecified_repair', ?)",
      backup,
    );
    for (const c of children) await unmergeMerchant(db, c.key);
  }
  await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', flag, '1');
}

// ───────────────────────── Budgets ─────────────────────────

export async function getOverallBudget(db: SQLiteDatabase): Promise<number | null> {
  const r = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'overall_budget'",
  );
  return r ? Number(r.value) || null : null;
}

export async function setOverallBudget(db: SQLiteDatabase, amount: number | null): Promise<void> {
  if (!amount || amount <= 0) {
    await db.runAsync("DELETE FROM settings WHERE key = 'overall_budget'");
  } else {
    await db.runAsync(
      "INSERT OR REPLACE INTO settings (key, value) VALUES ('overall_budget', ?)", String(amount),
    );
  }
}

export async function setCategoryLimit(
  db: SQLiteDatabase, categoryId: number, limit: number | null,
): Promise<void> {
  await db.runAsync(
    'UPDATE categories SET monthly_limit = ? WHERE id = ?',
    limit && limit > 0 ? limit : null, categoryId,
  );
}

export interface BudgetAlert {
  name: string;
  level: 'warn' | 'over';
  spent: number;
  limit: number;
}

// After a spend is saved: did it push the overall budget, or its category's
// budget (or its parent category's), over 80% or 100% for the month?
export async function checkBudgets(db: SQLiteDatabase, txnId: number): Promise<BudgetAlert[]> {
  const t = await db.getFirstAsync<{
    amount: number; type: string; category_id: number | null; occurred_at: string; is_transfer: number;
  }>('SELECT amount, type, category_id, occurred_at, is_transfer FROM transactions WHERE id = ?', txnId);
  if (!t || t.type !== 'debit' || t.is_transfer) return [];
  const month = t.occurred_at.slice(0, 7);
  const alerts: BudgetAlert[] = [];

  const consider = (name: string, limit: number, spent: number) => {
    const level = crossed((spent - t.amount) / limit, spent / limit);
    if (level) alerts.push({ name, level, spent, limit });
  };

  const overall = await getOverallBudget(db);
  if (overall) {
    const r = await db.getFirstAsync<{ s: number | null }>(
      `SELECT SUM(amount) AS s FROM transactions
       WHERE type = 'debit' AND is_transfer = 0 AND loan_payment_id IS NULL
         AND substr(occurred_at, 1, 7) = ?`, month,
    );
    consider('Overall', overall, r?.s ?? 0);
  }

  if (t.category_id !== null) {
    const own = await db.getFirstAsync<{ id: number; name: string; monthly_limit: number | null; parent_id: number | null }>(
      'SELECT id, name, monthly_limit, parent_id FROM categories WHERE id = ?', t.category_id,
    );
    const candidates = [own];
    if (own?.parent_id) {
      candidates.push(await db.getFirstAsync(
        'SELECT id, name, monthly_limit, parent_id FROM categories WHERE id = ?', own.parent_id,
      ));
    }
    for (const c of candidates) {
      if (!c || !c.monthly_limit) continue;
      const r = await db.getFirstAsync<{ s: number | null }>(
        `SELECT SUM(amount) AS s FROM transactions
         WHERE type = 'debit' AND is_transfer = 0 AND loan_payment_id IS NULL
           AND substr(occurred_at, 1, 7) = ?
           AND category_id IN (SELECT id FROM categories WHERE id = ? OR parent_id = ?)`,
        month, c.id, c.id,
      );
      consider(c.name, c.monthly_limit, r?.s ?? 0);
    }
  }
  return alerts;
}

// ───────────────────────── Lend & borrow ─────────────────────────

export interface Loan {
  id: number;
  person: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  note: string | null;
  created_at: string;
  due_date: string | null; // when it was promised back (optional)
  split_txn_id: number | null; // the payment this share came from, when it was split
  paid: number;
  outstanding: number;
  // The payment that created this entry (null when it was added by hand).
  origin_txn_id: number | null;
  origin_key: string | null;
  origin_type: 'debit' | 'credit' | null;
  origin_at: string | null;
  origin_amount: number | null;
  origin_name: string | null;
  origin_note: string | null;
}

export async function listLoans(db: SQLiteDatabase): Promise<Loan[]> {
  const rows = await db.getAllAsync<Omit<Loan, 'outstanding'>>(
    `SELECT l.id, l.person, l.direction, l.amount, l.note, l.created_at, l.due_date,
            l.split_txn_id,
            COALESCE((SELECT SUM(p.amount) FROM loan_payments p WHERE p.loan_id = l.id), 0) AS paid,
            o.id AS origin_txn_id, o.merchant_key AS origin_key, o.type AS origin_type,
            o.occurred_at AS origin_at, o.amount AS origin_amount, o.note AS origin_note,
            COALESCE(m.label, o.counterparty, m.name) AS origin_name
     FROM loans l
     LEFT JOIN transactions o ON o.id = COALESCE(l.split_txn_id,
       (SELECT MIN(t.id) FROM transactions t WHERE t.loan_id = l.id AND t.loan_payment_id IS NULL))
     LEFT JOIN merchants m ON m.key = o.merchant_key
     ORDER BY l.created_at DESC, l.id DESC`,
  );
  // Rounded to paise, so shares like 33.33 settle to exactly 0.
  return rows.map((r) => ({
    ...r, outstanding: Math.max(0, Math.round((r.amount - r.paid) * 100) / 100),
  }));
}

export async function addLoan(
  db: SQLiteDatabase, person: string, direction: 'lent' | 'borrowed', amount: number, note: string,
  dueDate: string | null = null,
): Promise<void> {
  const p = person.trim();
  if (!p || !(amount > 0)) return;
  await db.runAsync(
    'INSERT INTO loans (person, direction, amount, note, created_at, due_date) VALUES (?, ?, ?, ?, ?, ?)',
    p, direction, amount, note.trim() || null, nowLocal().slice(0, 10), dueDate,
  );
}

// Sets (or clears, with null) the date an entry was promised back.
export async function setLoanDueDate(
  db: SQLiteDatabase, loanId: number, dueDate: string | null,
): Promise<void> {
  await db.runAsync('UPDATE loans SET due_date = ? WHERE id = ?', dueDate, loanId);
}

// Changes what an entry was for. The shares of one split payment have the same note.
export async function setLoanNote(db: SQLiteDatabase, loanId: number, note: string): Promise<void> {
  await db.runAsync(
    `UPDATE loans SET note = ? WHERE id = ?
       OR split_txn_id = (SELECT split_txn_id FROM loans WHERE id = ?)`,
    note.trim() || null, loanId, loanId,
  );
}

// Open (not fully repaid) entries in one direction: the choices for "repayment received".
export async function listOpenLoans(
  db: SQLiteDatabase, direction: 'lent' | 'borrowed',
): Promise<Loan[]> {
  return (await listLoans(db)).filter((l) => l.direction === direction && l.outstanding > 0);
}

// Records a repayment, capped at what is still outstanding.
export async function addLoanPayment(
  db: SQLiteDatabase, loanId: number, amount: number,
): Promise<void> {
  const loan = (await listLoans(db)).find((l) => l.id === loanId);
  if (!loan || !(amount > 0)) return;
  const value = Math.min(amount, loan.outstanding);
  if (value <= 0) return;
  await db.runAsync(
    'INSERT INTO loan_payments (loan_id, amount, paid_at) VALUES (?, ?, ?)',
    loanId, value, nowLocal().slice(0, 10),
  );
}

export async function settleLoan(db: SQLiteDatabase, loanId: number): Promise<void> {
  const loan = (await listLoans(db)).find((l) => l.id === loanId);
  if (loan) await addLoanPayment(db, loanId, loan.outstanding);
}

// Deleting one person's share of a split adds it to your own share of that payment.
export async function deleteLoan(db: SQLiteDatabase, loanId: number): Promise<void> {
  const loan = await db.getFirstAsync<{ amount: number; split_txn_id: number | null }>(
    'SELECT amount, split_txn_id FROM loans WHERE id = ?', loanId,
  );
  if (!loan) return;
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM loan_payments WHERE loan_id = ?', loanId);
    await db.runAsync('DELETE FROM loans WHERE id = ?', loanId);
    await releaseLoanTxns(db, 'loan_id = ?', loanId);
    if (loan.split_txn_id === null) return;
    const others = await db.getFirstAsync('SELECT 1 FROM loans WHERE split_txn_id = ?', loan.split_txn_id);
    if (others) {
      await db.runAsync(
        'UPDATE transactions SET split_share = ROUND(split_share + ?, 2) WHERE id = ?',
        loan.amount, loan.split_txn_id,
      );
    } else {
      // With nobody left to pay you back it is an ordinary payment again.
      await releaseLoanTxns(db, 'id = ?', loan.split_txn_id);
    }
  });
}

// Transactions that were tied to a deleted entry go back to being ordinary payments (and to
// To review when they have no category).
async function releaseLoanTxns(db: SQLiteDatabase, where: string, arg: number): Promise<void> {
  // No longer a repayment, so not filed as one.
  await db.runAsync(
    `UPDATE transactions SET category_id = NULL WHERE ${where} AND loan_payment_id IS NOT NULL
       AND category_id = (SELECT id FROM categories WHERE name = ?)`,
    arg, REPAID_CATEGORY,
  );
  await db.runAsync(
    `UPDATE transactions SET loan_id = NULL, loan_payment_id = NULL, split_share = NULL,
       needs_review = CASE WHEN category_id IS NULL AND is_transfer = 0 THEN 1 ELSE 0 END
     WHERE ${where}`,
    arg,
  );
}

export type LoanLink =
  | { kind: 'new'; direction: 'lent' | 'borrowed'; person: string; dueDate: string | null; note: string }
  | { kind: 'payment'; loanId: number };

// Marks a transaction as lent / borrowed money, or as a repayment on an entry. Money lent is
// still spending and keeps its category; a repayment you receive is income. Borrowed money and
// paying it back are neither, and are not needed in To review.
// Lent money goes out (debit); borrowed money comes in (credit). A repayment of a lent entry
// comes in (credit); a repayment of a borrowed entry goes out (debit).
export async function linkTxnToLoan(
  db: SQLiteDatabase, txnId: number, link: LoanLink,
): Promise<'ok' | 'missing' | 'already' | 'wrong-direction' | 'too-much' | 'bad-input'> {
  const t = await db.getFirstAsync<{
    amount: number; type: 'debit' | 'credit'; occurred_at: string; loan_id: number | null;
    split_share: number | null;
  }>('SELECT amount, type, occurred_at, loan_id, split_share FROM transactions WHERE id = ?', txnId);
  if (!t) return 'missing';
  if (t.loan_id !== null || t.split_share !== null) return 'already';
  const day = t.occurred_at.slice(0, 10);
  let result: 'ok' | 'wrong-direction' | 'too-much' | 'bad-input' = 'ok';
  await db.withTransactionAsync(async () => {
    if (link.kind === 'new') {
      const person = link.person.trim();
      if (!person) { result = 'bad-input'; return; }
      const goesOut = link.direction === 'lent';
      if ((goesOut ? 'debit' : 'credit') !== t.type) { result = 'wrong-direction'; return; }
      const res = await db.runAsync(
        'INSERT INTO loans (person, direction, amount, note, created_at, due_date) VALUES (?, ?, ?, ?, ?, ?)',
        person, link.direction, t.amount, link.note.trim() || null, day, link.dueDate,
      );
      await db.runAsync(
        `UPDATE transactions SET loan_id = ?, loan_payment_id = NULL,
           needs_review = CASE WHEN type = 'debit' THEN needs_review ELSE 0 END WHERE id = ?`,
        res.lastInsertRowId, txnId,
      );
      return;
    }
    const loan = (await listLoans(db)).find((l) => l.id === link.loanId);
    if (!loan) { result = 'bad-input'; return; }
    if ((loan.direction === 'lent' ? 'credit' : 'debit') !== t.type) { result = 'wrong-direction'; return; }
    if (t.amount > loan.outstanding + 0.005) { result = 'too-much'; return; }
    const pay = await db.runAsync(
      'INSERT INTO loan_payments (loan_id, amount, paid_at) VALUES (?, ?, ?)', loan.id, t.amount, day,
    );
    await db.runAsync(
      'UPDATE transactions SET loan_id = ?, loan_payment_id = ?, needs_review = 0 WHERE id = ?',
      loan.id, pay.lastInsertRowId, txnId,
    );
    if (loan.direction === 'lent') {
      await db.runAsync(
        `UPDATE transactions SET category_id = (SELECT id FROM categories WHERE name = ?)
         WHERE id = ? AND category_id IS NULL`,
        REPAID_CATEGORY, txnId,
      );
    }
  });
  return result;
}

// Splits a payment you made: each person's share becomes a lent entry. The full payment is
// still spending and keeps its category; `myShare` is 0 when you paid just for others.
export async function splitTxn(
  db: SQLiteDatabase, txnId: number,
  split: { people: SplitPerson[]; myShare: number; dueDate: string | null; note: string },
): Promise<'ok' | 'missing' | 'already' | 'wrong-direction' | 'bad-input'> {
  const t = await db.getFirstAsync<{
    amount: number; type: 'debit' | 'credit'; occurred_at: string; loan_id: number | null;
    split_share: number | null;
  }>('SELECT amount, type, occurred_at, loan_id, split_share FROM transactions WHERE id = ?', txnId);
  if (!t) return 'missing';
  if (t.loan_id !== null || t.split_share !== null) return 'already';
  if (t.type !== 'debit') return 'wrong-direction';
  if (splitProblem(t.amount, split.people, split.myShare)) return 'bad-input';
  await db.withTransactionAsync(async () => {
    for (const p of split.people) {
      await db.runAsync(
        `INSERT INTO loans (person, direction, amount, note, created_at, due_date, split_txn_id)
         VALUES (?, 'lent', ?, ?, ?, ?, ?)`,
        p.person.trim(), p.amount, split.note.trim() || null, t.occurred_at.slice(0, 10),
        split.dueDate, txnId,
      );
    }
    await db.runAsync('UPDATE transactions SET split_share = ? WHERE id = ?', split.myShare, txnId);
  });
  return 'ok';
}

// Undo for a split: removes everyone's share, unless someone has already paid some back.
export async function undoSplit(
  db: SQLiteDatabase, txnId: number,
): Promise<'ok' | 'has-payments'> {
  const n = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM loan_payments
     WHERE loan_id IN (SELECT id FROM loans WHERE split_txn_id = ?)`, txnId,
  );
  if ((n?.n ?? 0) > 0) return 'has-payments';
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM loans WHERE split_txn_id = ?', txnId);
    await releaseLoanTxns(db, 'id = ?', txnId);
  });
  return 'ok';
}

// Undo: a repayment is removed from its entry; an entry this transaction created is deleted
// (unless other repayments are recorded on it: remove those first).
export async function unlinkTxnFromLoan(
  db: SQLiteDatabase, txnId: number,
): Promise<'ok' | 'not-linked' | 'has-payments'> {
  const t = await db.getFirstAsync<{ loan_id: number | null; loan_payment_id: number | null }>(
    'SELECT loan_id, loan_payment_id FROM transactions WHERE id = ?', txnId,
  );
  if (!t || t.loan_id === null) return 'not-linked';
  if (t.loan_payment_id === null) {
    const n = await db.getFirstAsync<{ n: number }>(
      'SELECT COUNT(*) AS n FROM loan_payments WHERE loan_id = ?', t.loan_id,
    );
    if ((n?.n ?? 0) > 0) return 'has-payments';
  }
  await db.withTransactionAsync(async () => {
    if (t.loan_payment_id !== null) {
      await db.runAsync('DELETE FROM loan_payments WHERE id = ?', t.loan_payment_id);
    } else {
      await db.runAsync('DELETE FROM loans WHERE id = ?', t.loan_id);
    }
    await releaseLoanTxns(db, 'id = ?', txnId);
  });
  return 'ok';
}

// ───────────────────────── Credit cards ─────────────────────────

export interface CardRow {
  bank: string;
  last4: string;
  available: number | null; // from the latest SMS
  available_at: string | null;
  credit_limit: number | null; // set by you
  month_spend: number;
  last_payment: number | null;
  last_payment_at: string | null;
}

export async function listCards(db: SQLiteDatabase, month: string): Promise<CardRow[]> {
  return db.getAllAsync<CardRow>(
    `SELECT c.bank, c.last4, ci.available, ci.available_at, ci.credit_limit,
            COALESCE((SELECT SUM(t.amount) FROM transactions t
                      WHERE t.bank = c.bank AND t.last4 = c.last4 AND t.channel = 'card'
                        AND t.type = 'debit' AND t.is_transfer = 0 AND t.loan_payment_id IS NULL
                        AND substr(t.occurred_at, 1, 7) = ?), 0) AS month_spend,
            (SELECT p.amount FROM transactions p WHERE p.bank = c.bank AND p.last4 = c.last4
               AND p.is_transfer = 1 ORDER BY p.occurred_at DESC LIMIT 1) AS last_payment,
            (SELECT p.occurred_at FROM transactions p WHERE p.bank = c.bank AND p.last4 = c.last4
               AND p.is_transfer = 1 ORDER BY p.occurred_at DESC LIMIT 1) AS last_payment_at
     FROM (SELECT DISTINCT bank, last4 FROM transactions
           WHERE channel = 'card' AND last4 IS NOT NULL AND bank IS NOT NULL) c
     LEFT JOIN card_info ci ON ci.bank = c.bank AND ci.last4 = c.last4
     ORDER BY c.bank, c.last4`,
    month,
  );
}

export async function setCardLimit(
  db: SQLiteDatabase, bank: string, last4: string, limit: number | null,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO card_info (bank, last4, credit_limit) VALUES (?, ?, ?)
     ON CONFLICT(bank, last4) DO UPDATE SET credit_limit = excluded.credit_limit`,
    bank, last4, limit && limit > 0 ? limit : null,
  );
}

// ───────────────────────── Statement import ─────────────────────────

export interface ImportAccount {
  bank: string; // 'HDFC' | 'FEDERAL' | 'AXIS'
  last4: string | null;
  kind: 'account' | 'card';
}

export interface ImportResult {
  added: number;
  duplicates: number;
}

async function ensureMerchant(
  db: SQLiteDatabase, key: string, name: string,
): Promise<{ key: string; pay: number | null; receive: number | null }> {
  type MRow = { category_id: number | null; credit_category_id: number | null; alias_of: string | null };
  const sel = 'SELECT category_id, credit_category_id, alias_of FROM merchants WHERE key = ?';
  let k = key;
  let m = await db.getFirstAsync<MRow>(sel, k);
  if (m?.alias_of) {
    k = m.alias_of;
    m = await db.getFirstAsync<MRow>(sel, k);
  }
  if (!m) {
    await db.runAsync('INSERT INTO merchants (key, name) VALUES (?, ?)', k, name);
    return { key: k, pay: null, receive: null };
  }
  return { key: k, pay: m.category_id, receive: m.credit_category_id };
}

// Imports statement rows. A row is skipped as a duplicate if it was already saved
// from an SMS (same type, amount and day on the same account) or from an earlier
// import of the same file.
export async function importStatement(
  db: SQLiteDatabase, rows: ImportRow[], account: ImportAccount,
): Promise<ImportResult> {
  let added = 0;
  let duplicates = 0;
  const seen = new Map<string, number>();
  const usedSms = new Set<number>();
  const bank = account.bank;
  const last4 = account.last4;

  await db.withTransactionAsync(async () => {
    for (const r of rows) {
      // 1. Already known from an SMS? Each SMS can cover one statement row.
      const sms = await db.getAllAsync<{ id: number }>(
        `SELECT id FROM transactions
         WHERE source = 'sms' AND type = ? AND amount = ? AND substr(occurred_at, 1, 10) = ?
           AND (last4 IS NULL OR ? IS NULL OR last4 = ?) ORDER BY id`,
        r.type, r.amount, r.date, last4, last4,
      );
      const free = sms.find((m) => !usedSms.has(m.id));
      if (free) {
        usedSms.add(free.id);
        duplicates += 1;
        continue;
      }

      // 2. Idempotent key, so importing the same file twice adds nothing.
      let dedupe: string;
      if (r.ref) {
        dedupe = `ref:${r.ref}`;
      } else {
        const base = `stmt|${bank}|${last4 ?? ''}|${r.type}|${r.amount}|${r.date}`;
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        dedupe = `${base}|${n}`;
      }

      const isTransfer =
        account.kind === 'card' && r.type === 'credit' &&
        /payment|autopay|bbps|thank you/i.test(r.description);
      let merchantKey: string | null = null;
      let categoryId: number | null = null;
      if (!isTransfer) {
        const name = rawMerchantName(r.merchant) || 'Unspecified';
        const m = await ensureMerchant(db, merchantKeyFor(name), name);
        merchantKey = m.key;
        categoryId = r.type === 'credit' ? m.receive : m.pay;
      }
      const res = await db.runAsync(
        `INSERT OR IGNORE INTO transactions
         (amount, type, occurred_at, time_assumed, merchant_key, category_id, last4, bank, channel,
          ref, source, raw_text, is_transfer, needs_review, dedupe_key, counterparty)
         VALUES (?, ?, ?, 0, ?, ?, ?, ?, ?, ?, 'csv', ?, ?, ?, ?, ?)`,
        r.amount, r.type, `${r.date}T00:00:00`, merchantKey, categoryId, last4, bank,
        account.kind === 'card' ? 'card' : null, r.ref ?? null, r.description,
        isTransfer ? 1 : 0, !isTransfer && categoryId === null ? 1 : 0, dedupe,
        isTransfer ? null : rawMerchantName(r.merchant) || null,
      );
      if (res.changes === 0) duplicates += 1;
      else added += 1;
    }
  });
  return { added, duplicates };
}

// ───────────────────────── Backup / restore ─────────────────────────

// Parents before children, so a restore can insert in this order.
const BACKUP_TABLES = [
  'categories', 'merchants', 'transactions', 'loans', 'loan_payments', 'card_info', 'settings',
] as const;

// Deletes your transactions, merchants (and their labels and defaults), lend /
// borrow records, card info and budgets. Categories stay, with their limits cleared.
export async function eraseAllData(db: SQLiteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const t of ['transactions', 'loan_payments', 'loans', 'card_info', 'merchants']) {
      await db.runAsync(`DELETE FROM ${t}`);
    }
    await db.runAsync('UPDATE categories SET monthly_limit = NULL');
    await db.runAsync("DELETE FROM settings WHERE key = 'overall_budget'");
    await db.runAsync("DELETE FROM settings WHERE key = 'backup_before_unspecified_repair'");
  });
  await migrate(db); // re-creates the "Unspecified" placeholders
}

// The theme choice (System / Light / Dark) is kept in settings and applied at start.
export type Appearance = 'system' | 'light' | 'dark';

export async function getAppearance(db: SQLiteDatabase): Promise<Appearance> {
  const r = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'appearance'",
  );
  return r?.value === 'light' || r?.value === 'dark' ? r.value : 'system';
}

export async function setAppearance(db: SQLiteDatabase, value: Appearance): Promise<void> {
  await db.runAsync("INSERT OR REPLACE INTO settings (key, value) VALUES ('appearance', ?)", value);
}

// App behaviour: where "To review" shows up. 'banner' = a dismissible warning on Home each
// time the app opens, 'manage' = only the row in Manage, 'both' = banner and row.
export type ReviewMode = 'banner' | 'manage' | 'both';

export async function getReviewMode(db: SQLiteDatabase): Promise<ReviewMode> {
  const r = await db.getFirstAsync<{ value: string }>(
    "SELECT value FROM settings WHERE key = 'review_mode'",
  );
  return r?.value === 'banner' || r?.value === 'manage' ? r.value : 'both';
}

export async function setReviewMode(db: SQLiteDatabase, mode: ReviewMode): Promise<void> {
  await db.runAsync("INSERT OR REPLACE INTO settings (key, value) VALUES ('review_mode', ?)", mode);
}

export async function exportBackup(db: SQLiteDatabase): Promise<string> {
  const tables: Record<string, unknown[]> = {};
  for (const t of BACKUP_TABLES) {
    tables[t] = await db.getAllAsync(`SELECT * FROM ${t}`);
  }
  return JSON.stringify({ app: 'fintrack', version: 1, exportedAt: new Date().toISOString(), tables });
}

// Replaces ALL data with the backup's. Returns the number of transactions restored.
export async function restoreBackup(db: SQLiteDatabase, json: string): Promise<number> {
  let data: { app?: string; version?: number; tables?: Record<string, Record<string, unknown>[]> };
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('This file is not valid JSON.');
  }
  if (data.app !== 'fintrack' || data.version !== 1 || !data.tables) {
    throw new Error('This is not a fintrack backup file.');
  }
  const tables = data.tables;

  await db.withTransactionAsync(async () => {
    for (const t of [...BACKUP_TABLES].reverse()) {
      await db.runAsync(`DELETE FROM ${t}`);
    }
    for (const t of BACKUP_TABLES) {
      for (const row of tables[t] ?? []) {
        const cols = Object.keys(row);
        // Column names come from the file: allow plain identifiers only.
        if (cols.length === 0 || !cols.every((c) => /^[a-z_][a-z0-9_]*$/.test(c))) {
          throw new Error(`Backup has an invalid column in ${t}.`);
        }
        await db.runAsync(
          `INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
          cols.map((c) => row[c] as string | number | null),
        );
      }
    }
  });
  await migrate(db);
  return (tables.transactions ?? []).length;
}

// The merchant's default for one direction (paid = 'debit', received = 'credit'):
// used when a transaction has no category of its own. Transactions that already
// have a category are never changed; uncategorised ones pick the default up.
// Clearing it leaves existing transactions alone.
export async function setMerchantDefault(
  db: SQLiteDatabase, merchantKey: string, type: Direction, categoryId: number | null,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE merchants SET ${defaultColumn(type)} = ? WHERE key = ?`, categoryId, merchantKey,
    );
    if (categoryId !== null) await applyDefaults(db, merchantKey);
  });
}

// "All from this merchant": set the default for one direction and the category of
// every transaction in that direction.
export async function setMerchantCategory(
  db: SQLiteDatabase, merchantKey: string, type: Direction, categoryId: number,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `UPDATE merchants SET ${defaultColumn(type)} = ? WHERE key = ?`, categoryId, merchantKey,
    );
    await db.runAsync(
      'UPDATE transactions SET category_id = ?, needs_review = 0 WHERE merchant_key = ? AND type = ?',
      categoryId, merchantKey, type,
    );
  });
}

// Saves every line of a "Shortcut log" (one SMS per line). Re-importing the same file is safe:
// messages already saved are counted as duplicates, not added twice.
export async function importMessageLog(
  db: SQLiteDatabase, text: string,
): Promise<{ added: number; duplicate: number; unparsed: number }> {
  const out = { added: 0, duplicate: 0, unparsed: 0 };
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const res = await ingestSms(db, line);
    if (res.status === 'added') out.added += 1;
    else if (res.status === 'duplicate') out.duplicate += 1;
    else out.unparsed += 1;
  }
  return out;
}

// Saved card order / hidden cards for a page (see layout.ts). null = the default layout.
export async function getLayout(db: SQLiteDatabase, page: LayoutPage): Promise<SavedLayout | null> {
  const r = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM settings WHERE key = ?', `layout2_${page}`,
  );
  return parseLayout(r ? r.value : null);
}

export async function setLayout(
  db: SQLiteDatabase, page: LayoutPage, layout: SavedLayout | null,
): Promise<void> {
  if (layout === null) {
    await db.runAsync('DELETE FROM settings WHERE key = ?', `layout2_${page}`);
    return;
  }
  await db.runAsync(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
    `layout2_${page}`, JSON.stringify({ ...layout, version: LAYOUT_VERSION }),
  );
}

// Review screen hints for one uncategorised transaction: the category to suggest (the
// merchant's default for this direction, else the one used most often for it) and how many
// OTHER uncategorised transactions of that merchant and direction a default would file.
export async function reviewHints(
  db: SQLiteDatabase, merchantKey: string | null, type: Direction, txnId: number,
): Promise<{ suggestedId: number | null; olderCount: number }> {
  if (!merchantKey) return { suggestedId: null, olderCount: 0 };
  const defaults = await getMerchantDefaults(db, merchantKey);
  let suggestedId = type === 'credit' ? defaults.receive : defaults.pay;
  if (suggestedId === null) {
    const top = await db.getFirstAsync<{ category_id: number }>(
      `SELECT category_id FROM transactions
       WHERE merchant_key = ? AND type = ? AND category_id IS NOT NULL
       GROUP BY category_id ORDER BY COUNT(*) DESC, MAX(occurred_at) DESC LIMIT 1`,
      merchantKey, type,
    );
    suggestedId = top?.category_id ?? null;
  }
  const n = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM transactions
     WHERE merchant_key = ? AND type = ? AND id != ? AND needs_review = 1 AND category_id IS NULL
       AND is_transfer = 0 AND loan_id IS NULL`,
    merchantKey, type, txnId,
  );
  return { suggestedId, olderCount: n?.n ?? 0 };
}
