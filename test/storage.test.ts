import assert from 'node:assert';
import { DatabaseSync } from 'node:sqlite';
import { formatBytes } from '../src/format';
import { storageInfo } from '../src/storage';

assert.equal(formatBytes(512), '512 B');
assert.equal(formatBytes(1536), '1.5 KB');
assert.equal(formatBytes(5 * 1024 * 1024), '5.0 MB');

const raw = new DatabaseSync(':memory:');
raw.exec(`
  CREATE TABLE transactions (id INTEGER PRIMARY KEY, raw_text TEXT);
  CREATE INDEX tx_i ON transactions(id);
  CREATE TABLE merchants (key TEXT PRIMARY KEY);
  CREATE TABLE loans (id INTEGER PRIMARY KEY);
  CREATE TABLE loan_payments (id INTEGER PRIMARY KEY);
  INSERT INTO transactions (raw_text) VALUES ('hello'), (NULL);
  INSERT INTO merchants VALUES ('a'), ('b'), ('c');
  INSERT INTO loans VALUES (1);
  INSERT INTO loan_payments VALUES (1), (2);
`);
const db: any = {
  getAllAsync: async (sql: string) => raw.prepare(sql).all(),
  getFirstAsync: async (sql: string) => raw.prepare(sql).get(),
};

(async () => {
  const info = await storageInfo(db);
  assert.ok(info.totalBytes > 0);
  assert.equal(info.smsBytes, 5);
  const by = Object.fromEntries(info.rows.map((r) => [r.label, r.rows]));
  assert.equal(by['Transactions'], 2);
  assert.equal(by['People'], 3);
  assert.equal(by['Lend & borrow'], 3); // loans + loan_payments merged into one line
  console.log('ok: storage tests passed');
})();

import { agoText } from '../src/format';
{
  const t0 = 1_000_000;
  assert.equal(agoText(t0, t0 + 2000), 'just now');
  assert.equal(agoText(t0, t0 + 45_000), 'just now'); // no seconds, by design
  assert.equal(agoText(t0, t0 + 125_000), '2 min ago');
  assert.equal(agoText(t0, t0 + 3 * 3600_000), '3 h ago');
  assert.equal(agoText(t0, t0 + 2 * 86400_000), '2 d ago');
  console.log('ok: ago text tests passed');
}
