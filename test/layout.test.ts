import assert from 'node:assert/strict';
import { PAGE_ITEMS } from '../src/layout';
import { parseLayout, resolveLayout, toSaved } from '../src/layout';

const items = [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }];
const ids = (r: Array<{ id: string }>) => r.map((i) => i.id).join('');

// No saved layout: default order, everything visible.
assert.equal(ids(resolveLayout(items, null)), 'abc');
assert.ok(resolveLayout(items, null).every((i) => i.visible));

// Saved order and hidden cards are applied.
const r = resolveLayout(items, { order: ['c', 'a', 'b'], hidden: ['a'] });
assert.equal(ids(r), 'cab');
assert.deepEqual(r.map((i) => i.visible), [true, false, true]);

// Unknown ids are dropped, duplicates ignored, cards missing from the save go at the end.
assert.equal(ids(resolveLayout(items, { order: ['x', 'b', 'b'], hidden: ['x'] })), 'bac');

// Round trip.
assert.deepEqual(toSaved(r), { order: ['c', 'a', 'b'], hidden: ['a'] });

// Parsing is forgiving.
assert.equal(parseLayout(null), null);
assert.equal(parseLayout('not json'), null);
assert.equal(parseLayout('{"order":1}'), null);
assert.deepEqual(parseLayout('{"order":["a",2],"hidden":[]}'), { order: ['a'], hidden: [] });
// Cards flagged defaultHidden start hidden, unless a saved layout already lists them.
const withHidden = [...items, { id: 'd', title: 'D', defaultHidden: true }];
assert.deepEqual(resolveLayout(withHidden, null).map((i) => i.visible), [true, true, true, false]);
const shown = resolveLayout(withHidden, { order: ['a', 'b', 'c', 'd'], hidden: [] });
assert.ok(shown.every((i) => i.visible));

// Insights: a save that still has the old default order moves to the new one and keeps its hidden
// cards; a rearranged one, or the same order saved since (it carries a version), is kept.
const OLD = ['summary', 'trend', 'highlights', 'categories', 'merchants', 'loans'];
const NEW = PAGE_ITEMS.insights.map((i) => i.id);
assert.deepEqual(NEW, ['summary', 'categories', 'merchants', 'highlights', 'trend', 'loans']);
assert.deepEqual(parseLayout(JSON.stringify({ order: OLD, hidden: ['loans'] })), { order: NEW, hidden: ['loans'] });
const mine = [...OLD].reverse();
assert.deepEqual(parseLayout(JSON.stringify({ order: mine, hidden: [] }))?.order, mine);
assert.deepEqual(parseLayout(JSON.stringify({ order: OLD, hidden: [], version: 2 }))?.order, OLD);

console.log('ok: layout tests passed');
