import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { byCategory, summarise } from '../src/analytics';
import {
  addLoanPayment, deleteLoan, getTransaction, linkTxnToLoan, listCategories, listLoans, listTransactions,
  migrate, setLoanNote, setTxnCategory, splitTxn, undoSplit, unlinkTxnFromLoan,
} from '../src/db/db';
import { loanCategoryText, loanTag } from '../src/loanStats';
import { EMPTY_FILTER, matchesFilter } from '../src/filters';
import {
  isCounted, isLent, loanPurpose, splitEqually, splitGroups, splitProblem, unassigned,
} from '../src/split';
import { netTotal } from '../src/txnGroups';

// Equal shares always add up; the first takes the leftover paise.
assert.deepEqual(splitEqually(1200, 4), [300, 300, 300, 300]);
assert.deepEqual(splitEqually(100, 3), [33.34, 33.33, 33.33]);
assert.deepEqual(splitEqually(100, 0), []);
for (const total of [0.05, 99.99, 1234.56]) {
  for (let n = 1; n <= 9; n++) assert.equal(unassigned(total, splitEqually(total, n)), 0);
}
assert.equal(unassigned(100, [60, 50]), -10);

const p = (person: string, amount: number) => ({ person, amount });
assert.equal(splitProblem(100, [p('A', 50)], 50), null);
assert.equal(splitProblem(100, [p('A', 60), p('B', 40)], 0), null); // you are not in it
assert.match(splitProblem(100, [], 100)!, /at least one/);
assert.match(splitProblem(100, [p(' ', 100)], 0)!, /name/);
assert.match(splitProblem(100, [p('Asha', 50), p('asha ', 50)], 0)!, /only once/);
assert.match(splitProblem(100, [p('A', 0)], 100)!, /above/);
assert.match(splitProblem(100, [p('A', NaN)], 0)!, /above/);
assert.match(splitProblem(100, [p('A', 50)], 40)!, /add up/);

const origin = { person: 'Rahul', note: null, origin_note: null, origin_name: null };
assert.equal(loanPurpose(origin), null);
assert.equal(loanPurpose({ ...origin, origin_name: 'rahul' }), null); // says nothing new
assert.equal(loanPurpose({ ...origin, origin_name: 'Cafe' }), 'Cafe');
assert.equal(loanPurpose({ ...origin, origin_name: 'Cafe', note: 'Lunch' }), 'Lunch');

// The real schema and queries, on node's built-in SQLite.
const raw = new DatabaseSync(':memory:');
const db: any = {
  execAsync: async (sql: string) => { raw.exec(sql); },
  getAllAsync: async (sql: string, ...a: unknown[]) => raw.prepare(sql).all(...(a as any[])),
  getFirstAsync: async (sql: string, ...a: unknown[]) => raw.prepare(sql).get(...(a as any[])) ?? null,
  runAsync: async (sql: string, ...a: unknown[]) => {
    const r = raw.prepare(sql).run(...(a as any[]));
    return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
  },
  withTransactionAsync: async (fn: () => Promise<void>) => {
    raw.exec('BEGIN');
    try { await fn(); raw.exec('COMMIT'); } catch (e) { raw.exec('ROLLBACK'); throw e; }
  },
};

(async () => {
  await migrate(db);
  // An install from before splits: no split columns, one lent payment already there.
  raw.exec('ALTER TABLE transactions DROP COLUMN split_share; ALTER TABLE loans DROP COLUMN split_txn_id;');
  raw.exec("INSERT INTO merchants (key, name) VALUES ('cafe', 'Cafe')");
  const addTxn = (amount: number, type = 'debit', cat: number | null = null) => Number(raw.prepare(
    `INSERT INTO transactions (amount, type, occurred_at, merchant_key, category_id, source, needs_review)
     VALUES (?, ?, '2026-12-10T20:00:00', 'cafe', ?, 'manual', ?)`,
  ).run(amount, type, cat, cat === null ? 1 : 0).lastInsertRowid);
  const lent = addTxn(500);
  raw.exec("INSERT INTO loans (person, direction, amount, created_at) VALUES ('Old', 'lent', 500, '2026-12-10')");
  raw.exec(`UPDATE transactions SET loan_id = 1, needs_review = 0 WHERE id = ${lent}`);
  await migrate(db);
  const [old] = await listLoans(db);
  assert.equal(old.origin_txn_id, lent); // entries made before this change get their link too
  assert.equal(old.split_txn_id, null);
  assert.equal(loanPurpose(old), 'Cafe');
  // Money lent is spending, and it still needs a category of what it was for.
  let t = (await getTransaction(db, lent))!;
  assert.deepEqual([t.category_name, t.needs_review], [null, 1]);
  assert.ok((await listTransactions(db, true)).some((x) => x.id === lent));
  assert.equal(loanCategoryText(t), 'Uncategorized · Lent');
  assert.equal(summarise(await listTransactions(db)).spent, 500);

  const cats = await listCategories(db);
  const food = cats.find((c) => c.name === 'Food')!.id;
  const dinner = addTxn(1200, 'debit', food);
  const split = { people: [p('Asha', 300), p('Ben', 300), p('Chitra', 300)], myShare: 300, dueDate: null, note: 'Dinner' };
  assert.equal(await splitTxn(db, dinner, { ...split, myShare: 200 }), 'bad-input');
  assert.equal(await splitTxn(db, dinner, split), 'ok');
  assert.equal(await splitTxn(db, dinner, split), 'already');
  assert.equal(await linkTxnToLoan(db, dinner, { kind: 'new', direction: 'lent', person: 'X', dueDate: null, note: '' }), 'already');
  assert.equal(await splitTxn(db, addTxn(10, 'credit', food), split), 'wrong-direction');
  raw.exec("DELETE FROM transactions WHERE type = 'credit'");

  // The full payment counts everywhere, in the category it was spent on: 500 to one person + 1200 split.
  let txns = await listTransactions(db);
  assert.equal(summarise(txns).spent, 1700);
  assert.equal(netTotal(txns), -1700);
  assert.deepEqual(
    byCategory(txns, cats, 'debit').map((r) => [r.name, r.total]), [['Food', 1200], ['Uncategorized', 500]],
  );
  // The Lent tag comes on top: filter by it alone, or together with a category.
  const match = (f: object) => txns.filter((x) => matchesFilter(x, { ...EMPTY_FILTER, ...f }, cats)).map((x) => x.id).sort();
  assert.deepEqual(match({ lent: true }), [lent, dinner]);
  assert.deepEqual(match({ lent: true, categoryIds: [food] }), [dinner]);
  t = (await getTransaction(db, dinner))!;
  assert.equal(t.amount, 1200);
  assert.equal(loanCategoryText(t), 'Food · Lent');
  assert.equal(loanTag(t), 'Lent');

  // A friend's transfer repays their share and is income, already filed.
  const entry = async (person: string) => (await listLoans(db)).find((l) => l.person === person)!;
  const back = addTxn(300, 'credit');
  assert.equal(await linkTxnToLoan(db, back, { kind: 'payment', loanId: (await entry('Asha')).id }), 'ok');
  assert.deepEqual(summarise(await listTransactions(db)), { spent: 1700, income: 300, net: -1400 });
  t = (await getTransaction(db, back))!;
  assert.deepEqual([t.category_name, t.needs_review, isLent(t)], ['Loan Repaid To Me', 0, false]);
  // Repayments linked before this change get the category at the next start.
  raw.exec(`UPDATE transactions SET category_id = NULL WHERE id = ${back}`);
  await migrate(db);
  t = (await getTransaction(db, back))!;
  assert.deepEqual([t.category_name, t.needs_review], ['Loan Repaid To Me', 0]);
  assert.equal((await entry('Asha')).origin_txn_id, dinner); // the bill, not the repayment
  let [g] = splitGroups(await listLoans(db));
  assert.deepEqual([g.entries.length, g.owed, g.left, g.paidCount], [3, 900, 600, 1]);
  assert.equal(await undoSplit(db, dinner), 'has-payments');

  // The purpose is shared by the bill, and other entries keep theirs.
  await setLoanNote(db, (await entry('Ben')).id, 'Birthday dinner');
  assert.equal((await entry('Chitra')).note, 'Birthday dinner');
  assert.equal((await entry('Old')).note, null);
  await setLoanNote(db, (await entry('Old')).id, 'Cash');
  assert.equal((await entry('Ben')).note, 'Birthday dinner');

  // Deleting a share makes it yours; deleting them all makes it an ordinary payment.
  await deleteLoan(db, (await entry('Ben')).id);
  assert.equal((await getTransaction(db, dinner))!.split_share, 600);
  await deleteLoan(db, (await entry('Asha')).id);
  await deleteLoan(db, (await entry('Chitra')).id);
  t = (await getTransaction(db, dinner))!;
  assert.equal(t.split_share, null);
  assert.equal(t.category_id, food);
  assert.equal(isLent(t), false);
  t = (await getTransaction(db, back))!; // the repayment is released, to be filed again
  assert.deepEqual([t.loan_id, t.category_id, t.needs_review], [null, null, 1]);

  // Paid only for others: still spending, waiting for its category like any payment.
  const tickets = addTxn(100);
  const [a, b, c] = splitEqually(100, 3);
  const others = { people: [p('Asha', a), p('Ben', b), p('Chitra', c)], myShare: 0, dueDate: null, note: '' };
  assert.equal(await splitTxn(db, tickets, others), 'ok');
  await migrate(db);
  t = (await getTransaction(db, tickets))!;
  assert.equal(isCounted(t), true);
  assert.equal(isLent(t), true);
  assert.equal(t.needs_review, 1);
  assert.ok((await listTransactions(db, true)).some((x) => x.id === tickets));
  // Paid in parts, 33.33 settles to exactly 0.
  await addLoanPayment(db, (await entry('Ben')).id, 11.11);
  await addLoanPayment(db, (await entry('Ben')).id, 22.22);
  assert.equal((await entry('Ben')).outstanding, 0);

  // Undo puts an uncategorised payment back in To review.
  const undo = addTxn(100);
  await splitTxn(db, undo, others);
  assert.equal(await undoSplit(db, undo), 'ok');
  t = (await getTransaction(db, undo))!;
  assert.deepEqual([t.split_share, t.category_id, t.needs_review], [null, null, 1]);

  // Lending leaves the category alone, and so does Undo.
  const cash = addTxn(200, 'debit', food);
  await linkTxnToLoan(db, cash, { kind: 'new', direction: 'lent', person: 'Dev', dueDate: null, note: '' });
  assert.equal((await getTransaction(db, cash))!.category_id, food);
  const rent = cats.find((x) => x.name === 'Rent')!.id;
  await setTxnCategory(db, cash, rent, false);
  assert.equal(await unlinkTxnFromLoan(db, cash), 'ok');
  assert.equal((await getTransaction(db, cash))!.category_id, rent);

  // Borrowed money is not income and needs no category.
  const got = addTxn(700, 'credit');
  await linkTxnToLoan(db, got, { kind: 'new', direction: 'borrowed', person: 'Dev', dueDate: null, note: '' });
  t = (await getTransaction(db, got))!;
  assert.deepEqual([isCounted(t), isLent(t), t.needs_review], [false, false, 0]);

  console.log('split: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
