import assert from 'node:assert';
import { EMPTY_FILTER, filterCount, matchesFilter, matchesSearch, toLocalIso } from '../src/filters';
import type { Txn } from '../src/db/db';

const t = (over: Partial<Txn>): Txn => ({
  id: 1, amount: 1250.5, type: 'debit', occurred_at: '2026-12-05T10:30:00', time_assumed: 0,
  merchant_key: 'corner store', merchant_name: 'Corner Store', label: 'Corner Store',
  sms_name: 'STORE@okhdfc', category_id: 1, category_name: 'Food › Restaurants', last4: '1831',
  bank: 'HDFC', channel: 'upi', is_transfer: 0, needs_review: 0, ...over,
});

assert.ok(matchesSearch(t({}), ''));
assert.ok(matchesSearch(t({}), 'corner'));            // label
assert.ok(matchesSearch(t({}), 'STORE@okhdfc'));      // name in the SMS
assert.ok(matchesSearch(t({}), 'restaurants'));       // sub-category
assert.ok(matchesSearch(t({}), 'hdfc food'));         // all words must match
assert.ok(matchesSearch(t({}), '1831'));              // account
assert.ok(matchesSearch(t({}), '1250'));              // amount
assert.ok(matchesSearch(t({}), '₹1,250.50'));         // amount as shown
assert.ok(matchesSearch(t({}), 'dec'));               // date
assert.ok(matchesSearch(t({}), 'paid'));
assert.ok(!matchesSearch(t({}), 'received'));
assert.ok(matchesSearch(t({ type: 'credit' }), 'received'));
assert.ok(!matchesSearch(t({}), 'hdfc travel'));
console.log('ok: filters search tests passed');

// Date-and-time window (occurred_at is 2026-12-05T10:30:00).
const win = (from: string | null, to: string | null) => ({ ...EMPTY_FILTER, from, to });
assert.ok(matchesFilter(t({}), win('2026-12-05T10:00:00', '2026-12-05T11:00:00'), []));
assert.ok(!matchesFilter(t({}), win('2026-12-05T10:31:00', null), []));   // starts after it
assert.ok(!matchesFilter(t({}), win(null, '2026-12-05T10:29:00'), []));   // ends before it
assert.ok(matchesFilter(t({}), win(null, null), []));
assert.equal(filterCount(win('2026-12-01T00:00:00', '2026-12-31T23:59:00')), 2);
assert.equal(toLocalIso(new Date(2026, 11, 5, 9, 7)), '2026-12-05T09:07:00');
console.log('ok: filters date-window tests passed');

// Account filter.
{
  const acct = (bank: string, last4: string) => t({ bank, last4, channel: 'acct' });
  const f = { ...EMPTY_FILTER, accountKeys: ['HDFC|1831|acct'] };
  assert.equal(matchesFilter(acct('HDFC', '1831'), f, []), true);
  assert.equal(matchesFilter(acct('HDFC', '9999'), f, []), false);
  assert.equal(filterCount(f), 1);
  console.log('ok: account filter tests passed');
}
