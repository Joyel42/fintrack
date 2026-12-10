import assert from 'node:assert/strict';
import { normalizeInboxUrl } from '../src/inboxUrl';

assert.equal(normalizeInboxUrl(' https://x.workers.dev/ '), 'https://x.workers.dev');
assert.equal(normalizeInboxUrl('https://x.workers.dev'), 'https://x.workers.dev');
assert.equal(normalizeInboxUrl('https://x.workers.dev/add'), 'https://x.workers.dev');
assert.equal(normalizeInboxUrl('https://x.workers.dev/pending/'), 'https://x.workers.dev');
assert.equal(normalizeInboxUrl('http://x.workers.dev'), null);
assert.equal(normalizeInboxUrl('x.workers.dev'), null);
assert.equal(normalizeInboxUrl(''), null);
assert.equal(normalizeInboxUrl('https://'), null);
console.log('ok: inbox url tests passed');
