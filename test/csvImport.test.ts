import assert from 'node:assert/strict';
import {
  detectHeader, extractMerchant, guessMapping, parseAmount, parseCsv, parseStmtDate, rowsToImport,
} from '../src/csvImport';

// Synthetic statement with a preamble, quoted narration, and Dr/Cr columns.
const csv = [
  'Account Statement,,,,,',
  'Customer,Test User,,,,',
  'Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
  '05/12/26,"UPI-CORNER STORE-STORE@okhdfc-HDFC0000001-123456789012-PAY",123456789012,05/12/26,"1,250.50",,10000.00',
  '06/12/26,NEFT CR-ACME LTD-SALARY,0000000001,06/12/26,,"36,459.00",46459.00',
  '07/12/26,POS 4000XXXXXXXX1234 SHOP ONE,0000000002,07/12/26,175.00,,46284.00',
  ',,,,,,',
  'Total,,,,1425.50,36459.00,',
].join('\r\n');

const rows = parseCsv(csv);
const h = detectHeader(rows);
assert.equal(h, 2);
const map = guessMapping(rows[h]);
assert.deepEqual(map, { date: 0, description: 1, debit: 4, credit: 5, amount: null, ref: 2 });

const out = rowsToImport(rows, h, map);
assert.equal(out.length, 3); // total / blank rows skipped
assert.deepEqual(out[0], {
  date: '2026-12-05', type: 'debit', amount: 1250.5,
  description: 'UPI-CORNER STORE-STORE@okhdfc-HDFC0000001-123456789012-PAY',
  merchant: 'CORNER STORE', ref: '123456789012',
});
assert.equal(out[1].type, 'credit');
assert.equal(out[1].amount, 36459);
assert.equal(out[2].merchant, 'POS 4000XXXXXXXX1234 SHOP ONE');
assert.equal(out[2].ref, undefined);

// Single signed amount column.
const single = parseCsv('Date,Description,Amount\n01-Dec-2026,Coffee,-120.00\n02-Dec-2026,Refund,50');
const sm = guessMapping(single[0]);
const s1 = rowsToImport(single, 0, sm);
assert.deepEqual(s1.map((r) => [r.date, r.type, r.amount]), [
  ['2026-12-01', 'debit', 120], ['2026-12-02', 'credit', 50],
]);
// Card statements list spends as positive numbers.
assert.equal(rowsToImport(single, 0, sm, true)[1].type, 'debit');

// Semicolon-delimited file.
assert.deepEqual(parseCsv('a;b;c\n1;2;3'), [['a', 'b', 'c'], ['1', '2', '3']]);

assert.deepEqual(parseAmount('1,234.50 Dr'), { value: 1234.5, sign: 'dr' });
assert.deepEqual(parseAmount('(200.00)'), { value: -200, sign: undefined });
assert.equal(parseAmount(''), null);
assert.equal(parseAmount('abc'), null);

assert.equal(parseStmtDate('05/12/26'), '2026-12-05');
assert.equal(parseStmtDate('2026-12-05'), '2026-12-05');
assert.equal(parseStmtDate('5 Dec 2026'), '2026-12-05');
assert.equal(parseStmtDate('05-DEC-26'), '2026-12-05');
assert.equal(parseStmtDate('Total'), undefined);

assert.equal(extractMerchant('UPI/123456789012/DR/Tea stall/x@ybl'), 'Tea stall');
assert.equal(extractMerchant('UPI-x@ybl-HDFC0000001-1'), 'x@ybl');

console.log('ok: csvImport tests passed');
