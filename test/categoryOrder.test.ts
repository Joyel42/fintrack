import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { listCategories, setCategoryOrder } from '../src/db/db';

const raw = new DatabaseSync(':memory:');
raw.exec(`
  CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE, monthly_limit REAL,
    kind TEXT NOT NULL DEFAULT 'expense', parent_id INTEGER, icon TEXT, color TEXT, sort_order INTEGER);
  INSERT INTO categories (name, kind) VALUES ('Food','expense'),('Other','both'),('Bills','expense'),
    ('Salary','income'),('Entertainment','expense'),('Gift received','income');
  INSERT INTO categories (name, kind, parent_id) VALUES ('Coffee','expense',1);
`);
const db: any = {
  getAllAsync: async (sql: string, ...p: unknown[]) => raw.prepare(sql).all(...(p as any[])),
  runAsync: async (sql: string, ...p: unknown[]) => { raw.prepare(sql).run(...(p as any[])); return {}; },
  withTransactionAsync: async (fn: () => Promise<void>) => { await fn(); },
};
const names = async () => (await listCategories(db)).filter((c) => c.parent_id === null).map((c) => c.name);

(async () => {
  // Default: alphabetical, but "Other" always last.
  assert.deepEqual(await names(), ['Bills', 'Entertainment', 'Food', 'Gift received', 'Salary', 'Other']);

  // Reorder the expense side: Food first, Entertainment, Other, Bills.
  const id = async (n: string) => (await listCategories(db)).find((c) => c.name === n)!.id;
  await setCategoryOrder(db, [await id('Food'), await id('Entertainment'), await id('Other'), await id('Bills')]);
  const after = await names();
  const expense = after.filter((n) => ['Food', 'Entertainment', 'Other', 'Bills'].includes(n));
  assert.deepEqual(expense, ['Food', 'Entertainment', 'Other', 'Bills']);
  // Income-only categories are still there, and nothing was lost.
  assert.equal(after.length, 6);
  console.log('ok: category order tests passed');
})();
