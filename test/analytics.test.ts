import assert from 'node:assert/strict';
import { spanLabel } from '../src/analytics';
import {
  addDays, byBucket, byCategory, daysBetween, inRange, rangeFor, summarise, topMerchants,
  comparison, changePct, highlights, pieSlices, categoryMatcher, OTHER_ID,
} from '../src/analytics';
import type { Category, Txn } from '../src/db/db';

function txn(p: Partial<Txn>): Txn {
  return {
    id: 1, amount: 0, type: 'debit', occurred_at: '2026-12-01T00:00:00', time_assumed: 0,
    merchant_key: 'shop', merchant_name: 'Shop', category_id: null, category_name: null,
    last4: null, bank: null, channel: null, is_transfer: 0, needs_review: 0, ...p,
  };
}

const cats: Category[] = [
  { id: 1, name: 'Food', monthly_limit: null, kind: 'expense', parent_id: null },
  { id: 2, name: 'Restaurants', monthly_limit: null, kind: 'expense', parent_id: 1 },
  { id: 3, name: 'Tea & Snacks', monthly_limit: null, kind: 'expense', parent_id: 1 },
  { id: 4, name: 'Transport', monthly_limit: null, kind: 'expense', parent_id: null },
];

// Ranges
assert.deepEqual(rangeFor('month', '2026-12-09'), { from: '2026-12-01', to: '2026-12-09' });
assert.deepEqual(rangeFor('lastMonth', '2026-01-15'), { from: '2025-12-01', to: '2025-12-31' });
assert.deepEqual(rangeFor('7d', '2026-12-09'), { from: '2026-12-03', to: '2026-12-09' });
assert.equal(addDays('2026-12-31', 1), '2027-01-01');
assert.equal(daysBetween('2026-12-01', '2026-12-31'), 31);

const data: Txn[] = [
  txn({ id: 1, amount: 100, category_id: 2, occurred_at: '2026-12-02T10:00:00' }),
  txn({ id: 2, amount: 50, category_id: 3, occurred_at: '2026-12-02T12:00:00' }),
  txn({ id: 3, amount: 30, category_id: 1, occurred_at: '2026-12-05T00:00:00' }),
  txn({ id: 4, amount: 20, category_id: 4, merchant_key: 'cab', merchant_name: 'Cab' }),
  txn({ id: 5, amount: 999, category_id: null, is_transfer: 1, type: 'credit' }), // card bill payment
  txn({ id: 6, amount: 500, type: 'credit', occurred_at: '2026-12-03T00:00:00' }),
  txn({ id: 7, amount: 70, occurred_at: '2026-11-20T00:00:00' }),
];

const dec = rangeFor('month', '2026-12-09');
const inDec = data.filter((t) => inRange(t, dec));
assert.equal(inDec.length, 6);

// Transfers are ignored in totals.
assert.deepEqual(summarise(inDec), { spent: 200, income: 500, net: 300 });

// Category roll-up: sub-categories add up under the parent.
const rows = byCategory(inDec, cats, 'debit');
assert.equal(rows[0].name, 'Food');
assert.equal(rows[0].total, 180);
assert.deepEqual(rows[0].children.map((c) => [c.name, c.total]),
  [['Restaurants', 100], ['Tea & Snacks', 50], ['General', 30]]);
assert.equal(rows[1].name, 'Transport');
assert.equal(rows[1].total, 20);
assert.ok(Math.abs(rows.reduce((s, r) => s + r.share, 0) - 1) < 1e-9);

// A transaction with no category lands in "Uncategorized".
const unc = byCategory([txn({ amount: 40 })], cats, 'debit');
assert.equal(unc[0].name, 'Uncategorized');

// Buckets: daily for a month, monthly for a longer range.
const daily = byBucket(inDec, dec, 'debit');
assert.equal(daily.length, 9); // 1–9 Dec: this month so far
assert.equal(daily[1].total, 150); // 2 Dec
assert.equal(daily[4].total, 30); // 5 Dec
const monthly = byBucket(data, { from: '2026-10-01', to: '2026-12-31' }, 'debit');
assert.deepEqual(monthly.map((b) => [b.label, b.total]), [['Oct', 0], ['Nov', 70], ['Dec', 200]]);

// Top merchants
const top = topMerchants(inDec, 'debit', 5);
assert.equal(top[0].name, 'Shop');
assert.equal(top[0].total, 180);

// Comparison: a part-way month lines up with the same days of the previous month.
// This month so far compares with the same days of last month.
const soFar = comparison(rangeFor('month', '2026-12-10'), '2026-12-10')!;
assert.deepEqual(soFar.previous, { from: '2026-11-01', to: '2026-11-10' });
const cmp = comparison({ from: '2026-12-01', to: '2026-12-31' }, '2026-12-10')!;
assert.deepEqual(cmp.current, { from: '2026-12-01', to: '2026-12-10' });
assert.deepEqual(cmp.previous, { from: '2026-11-01', to: '2026-11-10' });
const cmpLast = comparison({ from: '2026-11-01', to: '2026-11-30' }, '2026-12-10')!;
assert.deepEqual(cmpLast.previous, { from: '2026-10-01', to: '2026-10-30' });
const cmp7 = comparison({ from: '2026-12-04', to: '2026-12-10' }, '2026-12-10')!;
assert.deepEqual(cmp7.previous, { from: '2026-11-27', to: '2026-12-03' });
assert.equal(comparison({ from: '2027-01-01', to: '2027-01-31' }, '2026-12-10'), null);
assert.equal(changePct(150, 100), 50);
assert.equal(changePct(50, 100), -50);
assert.equal(changePct(50, 0), null);
const hl = highlights(inDec, 'debit', 10);
assert.equal(hl.count > 0, true);
assert.equal(hl.biggest !== null && hl.biggest.amount >= hl.perDay, true);

// Pie slices: top 4 + Other when there are more than 5 categories.
const mk = (id: number, total: number) => ({ id, name: 'c' + id, total, share: total / 100, children: [] });
const six = [mk(1, 30), mk(2, 25), mk(3, 20), mk(4, 12), mk(5, 8), mk(6, 5)];
const ps = pieSlices(six, 5);
assert.equal(ps.length, 5);
assert.deepEqual([ps[4].name, ps[4].total], ['Other', 13]);
assert.equal(pieSlices(six.slice(0, 3), 5).length, 3);

console.log('ok: analytics tests passed');

// Chart selection -> which transactions it stands for.
{
  const cats: any[] = [
    { id: 1, name: 'Food', parent_id: null }, { id: 2, name: 'Coffee', parent_id: 1 },
    { id: 3, name: 'Rent', parent_id: null }, { id: 4, name: 'Bills', parent_id: null },
  ];
  const tx = (category_id: number | null): any => ({ category_id });
  const parent = categoryMatcher(1, cats, []);
  assert.ok(parent(tx(1)) && parent(tx(2)) && !parent(tx(3)) && !parent(tx(null)));
  const sub = categoryMatcher(2, cats, []);
  assert.ok(sub(tx(2)) && !sub(tx(1)));
  const general = categoryMatcher(-1, cats, []); // filed straight under Food
  assert.ok(general(tx(1)) && !general(tx(2)));
  const none = categoryMatcher(0, cats, []);
  assert.ok(none(tx(null)) && !none(tx(3)));
  const other = categoryMatcher(OTHER_ID, cats, [3, 4]);
  assert.ok(other(tx(3)) && other(tx(4)) && !other(tx(1)) && !other(tx(2)));
  // Comparison bar labels.
assert.equal(spanLabel({ from: '2027-01-01', to: '2027-01-20' }), '1–20 Jan');
assert.equal(spanLabel({ from: '2027-01-05', to: '2027-01-05' }), '5 Jan');
assert.equal(spanLabel({ from: '2026-12-28', to: '2027-01-03' }), '28 Dec – 3 Jan');
assert.equal(spanLabel({ from: '2026-01-01', to: '2026-12-31' }), 'Jan 26 – Dec 26');

console.log('ok: category selection tests passed');
}
