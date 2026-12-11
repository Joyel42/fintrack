import assert from 'node:assert';
import { rangeFor } from '../src/analytics';
import { boundsOf, presetOfBounds, rangeOptions } from '../src/dateRange';

const today = '2026-12-11';
assert.deepEqual(rangeOptions(today).map((o) => o[1]), ['Today', 'Week', 'This month', 'Last month', 'All', 'Custom']);

const m = boundsOf(rangeFor('month', today));
assert.deepEqual(m, { from: '2026-12-01T00:00:00', to: '2026-12-11T23:59:00' });
assert.equal(presetOfBounds(m.from, m.to, today), 'month');
const lm = boundsOf(rangeFor('lastMonth', today));
assert.equal(presetOfBounds(lm.from, lm.to, today), 'lastMonth');
assert.equal(presetOfBounds(null, null, today), 'all');
assert.equal(presetOfBounds('2026-12-02T09:30:00', null, today), 'custom');
assert.equal(presetOfBounds('2026-12-02T00:00:00', '2026-12-05T23:59:00', today), 'custom');
console.log('ok: date range tests passed');
