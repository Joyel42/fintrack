import assert from 'node:assert/strict';
import { budgetLines, checkLimit, crossed, pace, spentByCategory, statusFor, suggestLimit } from '../src/budgets';
import type { Category, Txn } from '../src/db/db';

function txn(p: Partial<Txn>): Txn {
  return {
    id: 1, amount: 0, type: 'debit', occurred_at: '2026-12-02T00:00:00', time_assumed: 0,
    merchant_key: 'x', merchant_name: 'X', category_id: null, category_name: null,
    last4: null, bank: null, channel: null, is_transfer: 0, needs_review: 0, ...p,
  };
}

const cats: Category[] = [
  { id: 1, name: 'Food', monthly_limit: 1000, kind: 'expense', parent_id: null },
  { id: 2, name: 'Restaurants', monthly_limit: null, kind: 'expense', parent_id: 1 },
  { id: 3, name: 'Transport', monthly_limit: 500, kind: 'expense', parent_id: null },
  { id: 4, name: 'Salary', monthly_limit: null, kind: 'income', parent_id: null },
];

assert.equal(statusFor(0.5), 'ok');
assert.equal(statusFor(0.8), 'warn');
assert.equal(statusFor(1), 'over');

// Alerts fire once per threshold.
assert.equal(crossed(0.5, 0.7), null);
assert.equal(crossed(0.7, 0.85), 'warn');
assert.equal(crossed(0.85, 0.95), null);
assert.equal(crossed(0.95, 1.05), 'over');
assert.equal(crossed(1.05, 1.2), null);
assert.equal(crossed(0.5, 1.2), 'over');

const month = [
  txn({ amount: 600, category_id: 2 }), // sub-category counts toward the Food budget
  txn({ amount: 300, category_id: 1 }),
  txn({ amount: 450, category_id: 3 }),
  txn({ amount: 9999, category_id: 1, is_transfer: 1 }), // ignored
  txn({ amount: 5000, type: 'credit', category_id: 4 }), // income ignored
];
const lines = budgetLines(month, cats, 2000);
assert.equal(lines[0].name, 'Overall');
assert.equal(lines[0].spent, 1350);
assert.equal(lines[0].status, 'ok');
const food = lines.find((l) => l.name === 'Food')!;
assert.equal(food.spent, 900);
assert.equal(food.status, 'warn');
const transport = lines.find((l) => l.name === 'Transport')!;
assert.equal(transport.spent, 450);
assert.equal(transport.pct, 0.9);
assert.equal(lines.length, 3);
assert.equal(budgetLines(month, cats, null).length, 2);

// Spend per category: subs roll up into the parent; credits, transfers and repayments are skipped.
const by = spentByCategory([
  txn({ amount: 100, category_id: 1 }),
  txn({ amount: 50, category_id: 2 }),
  txn({ amount: 70, category_id: 3 }),
  txn({ amount: 999, category_id: 1, type: 'credit' }),
  txn({ amount: 999, category_id: 1, is_transfer: 1 }),
  txn({ amount: 999, category_id: 1, loan_id: 5, loan_payment_id: 1 }),
  txn({ amount: 999 }),
], cats);
assert.equal(by.get(1), 150);
assert.equal(by.get(2), 50);
assert.equal(by.get(3), 70);
assert.equal(by.get(4), undefined);

// Pace: today counts as a day left.
assert.deepEqual(pace(3100, 1000, '2026-12-11'), { left: 2100, daysLeft: 21, perDay: 100 });
assert.deepEqual(pace(500, 800, '2026-12-31'), { left: -300, daysLeft: 1, perDay: 0 });

// Suggested limits round up to a tidy number.
assert.equal(suggestLimit(0), null);
assert.equal(suggestLimit(430), 500);
assert.equal(suggestLimit(4210), 4500);
assert.equal(suggestLimit(12001), 13000);

// Parent and sub-category limits.
const fam: Category[] = [
  { id: 10, name: 'Food', monthly_limit: 70000, kind: 'expense', parent_id: null },
  { id: 11, name: 'Restaurants', monthly_limit: 40000, kind: 'expense', parent_id: 10 },
  { id: 12, name: 'Snacks', monthly_limit: null, kind: 'expense', parent_id: 10 },
];
assert.match(checkLimit(12, 100000, fam).error ?? '', /more than Food's budget of ₹70,000/);
assert.deepEqual(checkLimit(12, 20000, fam), { error: null, warning: null });
assert.match(checkLimit(12, 35000, fam).warning ?? '', /add up to ₹75,000/);
assert.equal(checkLimit(12, 35000, fam).error, null);
assert.match(checkLimit(10, 30000, fam).error ?? '', /at least ₹40,000, the budget on Restaurants/);
assert.deepEqual(checkLimit(10, 40000, fam), { error: null, warning: null });
// No parent budget: a sub-category can be anything.
const noParent = fam.map((c) => (c.id === 10 ? { ...c, monthly_limit: null } : c));
assert.deepEqual(checkLimit(12, 100000, noParent), { error: null, warning: null });

console.log('ok: budgets tests passed');
