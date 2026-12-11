import assert from 'node:assert/strict';
import { matchedId, personMatches } from '../src/peopleSearch';

// Synthetic people.
const ravi = { name: 'Ravi K', names: 'RAVI KUMAR, ravi.k@okaxis', ids: 'RAVI KUMAR,ravi.k@okaxis' };
const shop = { name: 'Corner Store', names: null, ids: 'cornerstore@ybl' };

assert.ok(personMatches(ravi, ''));
assert.ok(personMatches(ravi, 'ravi'));
assert.ok(personMatches(ravi, 'KUMAR'));
assert.ok(personMatches(ravi, 'okaxis'));
assert.ok(personMatches(ravi, 'ravi  okaxis')); // every word, any order, extra spaces
assert.ok(!personMatches(ravi, 'ravi ybl'));
assert.ok(personMatches(shop, 'cornerstore@'));
assert.ok(!personMatches(shop, 'ravi'));

assert.equal(matchedId(shop, 'ybl'), 'cornerstore@ybl');
assert.equal(matchedId(shop, 'corner'), null); // the name already shows it
assert.equal(matchedId(ravi, 'kumar'), null); // not a UPI ID
console.log('ok: people search tests passed');
