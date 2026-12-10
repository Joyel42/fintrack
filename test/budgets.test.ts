import assert from 'node:assert/strict';
import { budgetLines, crossed, statusFor } from '../src/budgets';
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

console.log('ok: budgets tests passed');
