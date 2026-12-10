import assert from 'node:assert/strict';
import { daysUntil, dueText, loanStats, shortDate } from '../src/loanStats';

const loan = (o: Partial<Parameters<typeof loanStats>[0][number]>) => ({
  person: 'Ravi', direction: 'lent' as const, amount: 1000, paid: 0, outstanding: 1000, due_date: null, ...o,
});

assert.equal(daysUntil('2027-01-12', '2027-01-09'), 3);
assert.equal(daysUntil('2027-01-09', '2027-01-12'), -3);
assert.equal(daysUntil('2027-03-01', '2027-02-28'), 1);
assert.equal(shortDate('2027-01-02'), '2 Jan 2027');

// Promised-date wording.
assert.equal(dueText(null, '2027-01-01', 100), null);
assert.deepEqual(dueText('2027-01-12', '2027-01-09', 100), { text: 'Promised 12 Jan 2027', overdue: false });
assert.deepEqual(dueText('2027-01-09', '2027-01-09', 100), { text: 'Promised today', overdue: false });
assert.deepEqual(dueText('2027-01-09', '2027-01-10', 100), {
  text: 'Overdue by 1 day (promised 9 Jan 2027)', overdue: true,
});
assert.equal(dueText('2027-01-01', '2027-02-01', 0)?.overdue, false); // settled is never overdue

// Totals, overdue and per-person net.
const s = loanStats([
  loan({ person: 'Ravi', amount: 1000, paid: 400, outstanding: 600, due_date: '2027-01-05' }),
  loan({ person: 'Ravi', amount: 500, paid: 0, outstanding: 500, due_date: '2027-02-01' }),
  loan({ person: 'Asha', amount: 300, paid: 300, outstanding: 0 }),
  loan({ person: 'Bank pal', direction: 'borrowed', amount: 800, paid: 100, outstanding: 700 }),
], '2027-01-10');
assert.equal(s.lent.total, 1800);
assert.equal(s.lent.returned, 700);
assert.equal(s.lent.outstanding, 1100);
assert.equal(s.lent.entries, 3);
assert.equal(s.lent.open, 2);
assert.equal(s.lent.overdue, 1);
assert.equal(s.lent.overdueAmount, 600);
assert.equal(s.borrowed.outstanding, 700);
assert.deepEqual(s.people, [{ person: 'Ravi', net: 1100 }, { person: 'Bank pal', net: -700 }]);
assert.deepEqual(s.nextDue, { person: 'Ravi', due: '2027-02-01', amount: 500, direction: 'lent' });

// Nothing at all.
const empty = loanStats([], '2027-01-10');
assert.equal(empty.lent.total, 0);
assert.equal(empty.nextDue, null);
console.log('ok: loan stats tests passed');

import { loanTag } from '../src/loanStats';
assert.equal(loanTag({ loan_id: null, loan_payment_id: null, loan_direction: null }), null);
assert.equal(loanTag({ loan_id: 1, loan_payment_id: null, loan_direction: 'lent' }), 'Lent');
assert.equal(loanTag({ loan_id: 1, loan_payment_id: null, loan_direction: 'borrowed' }), 'Borrowed');
assert.equal(loanTag({ loan_id: 1, loan_payment_id: 4, loan_direction: 'lent' }), 'Repayment received');
assert.equal(loanTag({ loan_id: 1, loan_payment_id: 4, loan_direction: 'borrowed' }), 'Repayment made');
console.log('ok: loan tag tests passed');
