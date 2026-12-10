import assert from 'node:assert';
import { monthGrid, shiftMonth, tapRange } from '../src/calendar';

// December 2026 starts on a Tuesday, so one blank before the 1st (Monday first).
const dec = monthGrid(2026, 11);
assert.equal(dec[0][0], null);
assert.equal(dec[0][1], '2026-12-01');
assert.equal(dec.flat().filter(Boolean).length, 31);
assert.ok(dec.every((w) => w.length === 7));
// February 2027 starts on a Monday and has 28 days: exactly four full weeks.
const feb = monthGrid(2027, 1);
assert.equal(feb.length, 4);
assert.equal(feb[0][0], '2027-02-01');

assert.deepEqual(shiftMonth(2026, 11, 1), { year: 2027, month: 0 });
assert.deepEqual(shiftMonth(2026, 0, -1), { year: 2025, month: 11 });

// Two taps make a range, in either order.
const first = tapRange('2026-12-11', '2026-12-11', false, '2026-12-05');
assert.deepEqual(first, { from: '2026-12-05', to: '2026-12-05', picking: true });
assert.deepEqual(tapRange(first.from, first.to, true, '2026-12-09'), { from: '2026-12-05', to: '2026-12-09', picking: false });
assert.deepEqual(tapRange(first.from, first.to, true, '2026-12-01'), { from: '2026-12-01', to: '2026-12-05', picking: false });
console.log('ok: calendar tests passed');
