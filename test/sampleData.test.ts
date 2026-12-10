import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { hasSampleData, loadSampleData, removeSampleData } from '../src/sampleData';

// A tiny adapter so the loader can run against node's built-in SQLite.
const raw = new DatabaseSync(':memory:');
raw.exec(`
  CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, monthly_limit REAL);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE merchants (key TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE loans (id INTEGER PRIMARY KEY AUTOINCREMENT, person TEXT, direction TEXT, amount REAL, note TEXT, created_at TEXT, due_date TEXT);
  CREATE TABLE loan_payments (id INTEGER PRIMARY KEY AUTOINCREMENT, loan_id INTEGER, amount REAL, paid_at TEXT);
  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT, amount REAL NOT NULL, type TEXT NOT NULL, occurred_at TEXT NOT NULL,
    merchant_key TEXT, category_id INTEGER, last4 TEXT, bank TEXT, channel TEXT, source TEXT NOT NULL,
    raw_text TEXT, needs_review INTEGER NOT NULL DEFAULT 0, counterparty TEXT, loan_id INTEGER, loan_payment_id INTEGER
  );
  INSERT INTO categories (name, monthly_limit) VALUES ('Food', NULL), ('Salary', NULL), ('Rent', NULL), ('Shopping', 1234);
  INSERT INTO merchants (key, name) VALUES ('real-shop', 'Real Shop');
  INSERT INTO transactions (amount, type, occurred_at, merchant_key, source) VALUES (10, 'debit', '2026-12-01T10:00:00', 'real-shop', 'sms');
`);
const db: any = {
  getAllAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).all(...(p as any[])),
  getFirstAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).get(...(p as any[])) ?? null,
  runAsync: async (sql: string, ...p: unknown[]) => {
    const r = raw.prepare(sql).run(...(p as any[]));
    return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
  },
  withTransactionAsync: async (fn: () => Promise<void>) => { await fn(); },
};

(async () => {
  assert.equal(await hasSampleData(db), false);
  const n = await loadSampleData(db, new Date(2026, 11, 11));
  assert.ok(n > 60, `added ${n}`);
  assert.equal(await hasSampleData(db), true);
  assert.equal(await loadSampleData(db), 0); // already there: nothing added twice
  const review = raw.prepare("SELECT COUNT(*) AS n FROM transactions WHERE source='sample' AND needs_review=1").get() as any;
  assert.equal(review.n, 4);
  const loans = raw.prepare('SELECT COUNT(*) AS n FROM loans').get() as any;
  assert.equal(loans.n, 2);
  const linked = raw.prepare("SELECT COUNT(*) AS n FROM transactions WHERE loan_id IS NOT NULL").get() as any;
  assert.equal(linked.n, 3);
  const future = raw.prepare("SELECT COUNT(*) AS n FROM transactions WHERE occurred_at > '2026-12-11T23:59:59'").get() as any;
  assert.equal(future.n, 0);

  // Budgets: Food gets one, your own Shopping limit is left alone, and there is an overall one.
  const lim = (n: string) => (raw.prepare('SELECT monthly_limit AS l FROM categories WHERE name = ?').get(n) as any).l;
  assert.equal(lim('Food'), 9000);
  assert.equal(lim('Shopping'), 1234);
  assert.equal((raw.prepare("SELECT value FROM settings WHERE key='overall_budget'").get() as any).value, '60000');

  const removed = await removeSampleData(db);
  assert.equal(lim('Food'), null);
  assert.equal(lim('Shopping'), 1234);
  assert.equal(raw.prepare("SELECT value FROM settings WHERE key='overall_budget'").get(), undefined);
  assert.equal(removed, n);
  // Real data is untouched, everything sample is gone.
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM transactions').get() as any).n, 1);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM merchants').get() as any).n, 1);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM loans').get() as any).n, 0);
  assert.equal((raw.prepare('SELECT COUNT(*) AS n FROM loan_payments').get() as any).n, 0);
  console.log('ok: sample data tests passed');
})();
