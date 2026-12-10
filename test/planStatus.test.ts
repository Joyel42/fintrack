import assert from 'node:assert/strict';
import { budgetsStatus, cardsStatus, categoriesStatus, categoryCounts, kindMatches, loansStatus, nameTaken, subCountLabel, usageNote } from '../src/planStatus';
import { loanStats } from '../src/loanStats';
import type { BudgetLine } from '../src/budgets';
import type { CardRow, Category } from '../src/db/db';

const line = (id: number | null, spent: number, limit: number): BudgetLine => ({
  categoryId: id, name: 'x', limit, spent, pct: spent / limit,
  status: spent >= limit ? 'over' : 'ok',
});
assert.equal(budgetsStatus([]), 'No limits set yet');
assert.equal(
  budgetsStatus([line(null, 14350, 16000), line(1, 5000, 4000)]),
  '₹14,350 of ₹16,000 this month · 1 over limit',
);
assert.equal(budgetsStatus([line(1, 100, 400), line(2, 200, 600)]), '₹300 of ₹1,000 this month');

const card = (spend: number, avail: number | null): CardRow => ({
  bank: 'HDFC', last4: '1', available: avail, available_at: null, credit_limit: null,
  month_spend: spend, last_payment: null, last_payment_at: null,
});
assert.equal(cardsStatus([]), 'No cards yet');
assert.equal(cardsStatus([card(1200, null)]), '₹1,200 spent this month');
assert.equal(cardsStatus([card(1200, 50000), card(300, 25000)]), '₹1,500 spent this month · ₹75,000 available');

const loan = (direction: 'lent' | 'borrowed', outstanding: number) => ({
  person: 'A', direction, amount: outstanding, paid: 0, outstanding, due_date: null,
});
assert.equal(loansStatus(loanStats([], '2026-12-10')), 'All settled');
assert.equal(
  loansStatus(loanStats([loan('lent', 4500), loan('borrowed', 1200)], '2026-12-10')),
  '+₹4,500, you owe ₹1,200',
);
assert.equal(loansStatus(loanStats([loan('borrowed', 1200)], '2026-12-10')), 'you owe ₹1,200');

const cat = (id: number, name: string, kind: Category['kind'], parent: number | null): Category => ({
  id, name, kind, parent_id: parent, monthly_limit: null, icon: null,
});
const cats = [
  cat(1, 'Food', 'expense', null), cat(2, 'Salary', 'income', null), cat(3, 'Misc', 'both', null),
  cat(4, 'Dining', 'expense', 1),
];
assert.deepEqual(categoryCounts(cats), { debit: 2, credit: 2, both: 1, subs: 1 });
assert.equal(categoriesStatus(cats), '3 · 1 sub-category');
assert.equal(subCountLabel(0), 'No sub-categories');
assert.equal(subCountLabel(2), '2 sub-categories');
assert.ok(kindMatches('both', 'income') && !kindMatches('income', 'expense'));
assert.ok(nameTaken(cats, '  food '));
assert.ok(!nameTaken(cats, 'food', 1));
assert.ok(!nameTaken(cats, 'Travel'));
assert.equal(usageNote(1), '1 transaction will become Uncategorized.');
assert.equal(usageNote(0), '0 transactions will become Uncategorized.');
console.log('planStatus ok');
