import assert from 'node:assert/strict';
import type { Txn } from '../src/db/db';
import {
  dayKey, dayTitle, groupByDay, monthChoices, monthLabel, netTotal, timeOf,
} from '../src/txnGroups';

function txn(p: Partial<Txn>): Txn {
  return {
    id: 1, amount: 100, type: 'debit', occurred_at: '2026-12-10T10:00:00', time_assumed: 0,
    is_transfer: 0, loan_id: null, ...p,
  } as Txn;
}

const today = new Date(2026, 11, 10); // 10 Dec 2026
assert.equal(dayKey(today), '2026-12-10');
assert.equal(dayTitle('2026-12-10', today), 'TODAY');
assert.equal(dayTitle('2026-12-09', today), 'YESTERDAY');
assert.equal(dayTitle('2026-12-08', today), 'TUE, 8 DEC');
assert.equal(dayTitle('2026-11-30', today), 'MON, 30 NOV');

// Yesterday across a month boundary.
assert.equal(dayTitle('2026-11-30', new Date(2026, 11, 1)), 'YESTERDAY');

const list = [
  txn({ id: 1, amount: 349, occurred_at: '2026-12-10T13:40:00' }),
  txn({ id: 2, amount: 1200, occurred_at: '2026-12-10T11:05:00', is_transfer: 1 }),
  txn({ id: 3, amount: 500, occurred_at: '2026-12-10T08:55:00', loan_id: 4, loan_payment_id: 1 }),
  txn({ id: 4, amount: 1750, type: 'credit', occurred_at: '2026-12-08T09:00:00' }),
  txn({ id: 5, amount: 20, occurred_at: '2026-12-08T08:00:00' }),
  txn({ id: 6, amount: 5, is_transfer: 1, occurred_at: '2026-12-07T08:00:00' }),
];
const groups = groupByDay(list, today);
assert.deepEqual(groups.map((g) => g.key), ['2026-12-10', '2026-12-08', '2026-12-07']);
assert.deepEqual(groups.map((g) => g.title), ['TODAY', 'TUE, 8 DEC', 'MON, 7 DEC']);
assert.equal(groups[0].net, -349); // transfer and loan payment are not counted
assert.equal(groups[0].txns.length, 3);
assert.equal(groups[1].net, 1730);
assert.equal(groups[2].net, null); // nothing counted that day
assert.equal(netTotal([]), null);
assert.equal(netTotal([txn({ amount: 0.1 }), txn({ amount: 0.2 })]), -0.3);

assert.equal(timeOf('2026-12-10T13:40:00', false), '13:40');
assert.equal(timeOf('2026-12-10T13:40:00', true), '(13:40)');
assert.equal(timeOf('2026-12-10T00:00:00', false), null);

assert.equal(monthLabel('2026-12', today), 'December');
assert.equal(monthLabel('2025-11', today), 'Nov 2025');
assert.deepEqual(
  monthChoices([txn({ occurred_at: '2026-10-02T10:00:00' }), txn({ occurred_at: '2026-10-09T10:00:00' })], today),
  ['2026-12', '2026-10'],
);
console.log('txnGroups ok');
