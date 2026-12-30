import assert from 'node:assert/strict';
import { biggestGroup } from '../src/flowGroups';
import { biggestDay, rangeFor } from '../src/analytics';
import { flowGroups, flowMode } from '../src/flowGroups';
import type { Txn } from '../src/db/db';

function txn(p: Partial<Txn>): Txn {
  return {
    id: 1, amount: 0, type: 'debit', occurred_at: '2026-12-01T00:00:00', time_assumed: 0,
    merchant_key: 'shop', merchant_name: 'Shop', category_id: null, category_name: null,
    last4: null, bank: null, channel: null, is_transfer: 0, needs_review: 0, ...p,
  } as Txn;
}

const today = '2026-12-10'; // a Thursday

// Today: eight 3-hour blocks, later ones still to come.
const tr = rangeFor('today', today);
const th = flowGroups([
  txn({ amount: 100, occurred_at: '2026-12-10T01:30:00' }),
  txn({ amount: 50, occurred_at: '2026-12-10T08:59:00' }),
  txn({ amount: 400, type: 'credit', occurred_at: '2026-12-10T09:00:00' }),
], tr, 'today', today, 10);
assert.deepEqual(th.map((g) => g.label), ['12am', '3am', '6am', '9am', '12pm', '3pm', '6pm', '9pm']);
assert.equal(th[0].spent, 100);
assert.equal(th[2].spent, 50);
assert.equal(th[3].income, 400);
assert.equal(th[3].net, 400);
assert.deepEqual(th.map((g) => g.future), [false, false, false, false, true, true, true, true]);

// Week: last 7 days, named, ending today.
const wr = rangeFor('7d', today);
const wk = flowGroups([txn({ amount: 70, occurred_at: '2026-12-04T10:00:00' })], wr, '7d', today, 10);
assert.deepEqual(wk.map((g) => g.label), ['Fri', 'Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu']);
assert.equal(wk[0].spent, 70);
assert.ok(wk.every((g) => !g.future));

// Month: calendar weeks; days after today are future.
const mr = rangeFor('month', today);
const mo = flowGroups([
  txn({ amount: 10, occurred_at: '2026-12-01T10:00:00' }),
  txn({ amount: 20, occurred_at: '2026-12-07T10:00:00' }),
  txn({ amount: 5, occurred_at: '2026-12-29T10:00:00' }),
  txn({ amount: 999, is_transfer: 1, occurred_at: '2026-12-02T10:00:00' }),
  txn({ amount: 888, loan_id: 3, loan_payment_id: 1, occurred_at: '2026-12-02T10:00:00' }),
], mr, 'month', today, 10);
// This month stops at today, so the last week is cut short and later weeks are left out.
assert.deepEqual(mo.map((g) => g.label), ['1–7', '8–10']);
assert.equal(mo[0].spent, 30);
assert.deepEqual(mo.map((g) => g.future), [false, false]);
// A whole month (last month) still shows every week.
const whole = flowGroups([txn({ amount: 5, occurred_at: '2026-11-29T10:00:00' })],
  rangeFor('lastMonth', today), 'lastMonth', today, 10);
assert.deepEqual(whole.map((g) => g.label), ['1–7', '8–14', '15–21', '22–28', '29–30']);
assert.equal(whole[4].spent, 5);

// All: one bar per month.
const al = flowGroups([txn({ amount: 1, occurred_at: '2026-10-15T10:00:00' })],
  { from: '2026-10-03', to: today }, 'all', today, 10);
assert.deepEqual(al.map((g) => g.label), ['Oct', 'Nov', 'Dec']);
assert.equal(al[0].spent, 1);

// Custom: by day up to 14 days, by week beyond.
assert.equal(flowMode('custom', { from: '2026-12-01', to: '2026-12-14' }), 'day');
assert.equal(flowMode('custom', { from: '2026-12-01', to: '2026-12-15' }), 'week');
const cw = flowGroups([txn({ amount: 9, occurred_at: '2026-12-09T10:00:00' })],
  { from: '2026-11-26', to: '2026-12-10' }, 'custom', today, 10);
assert.equal(cw.length, 3);
assert.equal(cw[1].spent, 9);

// Biggest day.
const bd = biggestDay([
  txn({ amount: 100, occurred_at: '2026-12-02T10:00:00' }),
  txn({ amount: 60, occurred_at: '2026-12-03T10:00:00' }),
  txn({ amount: 70, occurred_at: '2026-12-03T18:00:00' }),
  txn({ amount: 500, is_transfer: 1, occurred_at: '2026-12-04T10:00:00' }),
], 'debit');
assert.deepEqual(bd, { date: '2026-12-03', total: 130 });
assert.equal(biggestDay([], 'debit'), null);

// The bar the chart opens on: most spent, else most income, else none.
{
  const g = (key: string, spent: number, income: number) =>
    ({ key, label: key, title: key, spent, income, net: income - spent, future: false });
  assert.equal(biggestGroup([g('a', 10, 900), g('b', 30, 0), g('c', 30, 5)])?.key, 'b');
  assert.equal(biggestGroup([g('a', 0, 5), g('b', 0, 9)])?.key, 'b');
  assert.equal(biggestGroup([g('a', 0, 0)]), null);
}

console.log('flowGroups tests passed');
