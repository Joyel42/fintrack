import assert from 'node:assert/strict';
import { parseSms } from '../src/parser/smsParser';
import { normalizeMerchant, displayMerchant } from '../src/parser/merchant';

// Synthetic messages: same formats as real bank SMS, made-up values.
const cases: Array<[string, Record<string, unknown>]> = [
  [
    'Sent Rs.60.00\nFrom HDFC Bank A/C *1234\nTo Corner Store\nOn 05/12/26\nRef 111122223333\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808',
    { bank: 'HDFC', type: 'debit', amount: 60, occurredAt: '2026-12-05T00:00:00',
      last4: '1234', counterparty: 'Corner Store', channel: 'upi' },
  ],
  [
    'Credit Alert!\nRs.2000.00 credited to HDFC Bank A/c XX1234 on 03-12-26 from VPA *friend@okhdfcbank (UPI 444455556666)',
    { type: 'credit', amount: 2000, occurredAt: '2026-12-03T00:00:00',
      counterparty: 'friend@okhdfcbank', channel: 'upi' },
  ],
  [
    'Update! INR 36,459.00 deposited in HDFC Bank A/c XX1234 on 30-NOV-26 for FT- 1234567890 - XXXXXXXXXX1111 - ACME PRIVATE LIMITED- Salary Nov 26.Avl bal INR 36,979.00. Cheque deposits in A/C are subject to clearing',
    { type: 'credit', amount: 36459, occurredAt: '2026-11-30T00:00:00',
      counterparty: 'ACME PRIVATE LIMITED', channel: 'transfer' },
  ],
  [
    'UPI Mandate:\nSent Rs.8000.00\nfrom HDFC Bank A/c 1234\nTo MUTUAL FUNDS ICCL AUTO\n02/12/26\nRef 777788889999\nNot You? Call 18002586161/SMS BLOCK UPI to 7308080808',
    { type: 'debit', amount: 8000, occurredAt: '2026-12-02T00:00:00',
      counterparty: 'MUTUAL FUNDS ICCL AUTO', channel: 'mandate' },
  ],
  [
    'Debited Rs 20.00 from a/c X4000 on 20Aug26 13:55 via UPI to Tea  stall. Ref 555566667777.Bal Rs 12.26. Not you?Call 18004251199 -Federal Bank',
    { bank: 'FEDERAL', type: 'debit', amount: 20, occurredAt: '2026-08-20T13:55:00',
      last4: '4000', counterparty: 'Tea stall', channel: 'upi' },
  ],
  [
    'Spent INR 175 \nusing Axis Bank Credit Card no. XX1051 on 06-12-26 11:23:42 IST at \nSHOP ONE. \nAvl limit: INR 99812.34. Not you? SMS BLOCK 1051 to +910000000000',
    { bank: 'AXIS', accountKind: 'card', type: 'debit', amount: 175,
      occurredAt: '2026-12-06T11:23:42', last4: '1051', counterparty: 'SHOP ONE',
      channel: 'card', availableLimit: 99812.34 },
  ],
  [
    'Payment of INR 68625.57 has been received towards your Axis Bank Credit Card XX1051 on 02-12-26 - Axis Bank',
    { accountKind: 'card', type: 'credit', amount: 68625.57,
      occurredAt: '2026-12-02T00:00:00', isTransfer: true },
  ],
  [
    'Rs. 1,013 received in slice A/c xx1234 on 07-Dec-26 from JOHN DOE via UPI (Ref ID: 111122223333). Avl. Bal. Rs. 1,869.68 - slice',
    { bank: 'SLICE', type: 'credit', amount: 1013, occurredAt: '2026-12-07T00:00:00',
      last4: '1234', counterparty: 'JOHN DOE', channel: 'upi', ref: '111122223333' },
  ],
  [
    'Rs. 1,093 sent from a/c xx1234 on 08-Dec-26 to JOHN DOE (UPI Ref: 444455556666). Not you? Call 080000000 - slice',
    { bank: 'SLICE', type: 'debit', amount: 1093, occurredAt: '2026-12-08T00:00:00',
      last4: '1234', counterparty: 'JOHN DOE', channel: 'upi', ref: '444455556666' },
  ],
  // Slice email (synthetic values), as a Mail automation hands it over: with line breaks...
  [
    'Received ₹25 in your slice account\nHi there,\nYou have received ₹25 via UPI in your slice bank account xx1234. Avl. Bal. ₹1,500.50\nTransaction date\n09-Dec-26\nFrom\nMs Asha K\nRRN\n111122223333\nBest,\nTeam slice',
    { bank: 'SLICE', type: 'credit', amount: 25, occurredAt: '2026-12-09T00:00:00',
      last4: '1234', counterparty: 'Ms Asha K', channel: 'upi', ref: '111122223333' },
  ],
  // ...and with the table cells run together.
  [
    'You have received ₹1,250.75 via UPI in your slice bank account xx1234. Avl. Bal. ₹9,999.00Transaction date10-Dec-26FromMr Ravi PRRN444455556666Best,Team slice',
    { bank: 'SLICE', type: 'credit', amount: 1250.75, occurredAt: '2026-12-10T00:00:00',
      last4: '1234', counterparty: 'Mr Ravi P', channel: 'upi', ref: '444455556666' },
  ],
];

cases.forEach(([sms, expected], i) => {
  const got = parseSms(sms);
  assert.ok(got, `case ${i}: not parsed`);
  for (const [k, v] of Object.entries(expected)) {
    assert.deepEqual((got as unknown as Record<string, unknown>)[k], v, `case ${i}: ${k}`);
  }
});


// Shortcut delivery quirks: line breaks stripped, and sender line prepended.
const joined = parseSms(
  'Sent Rs.1.00From HDFC Bank A/C *1831To ASIYA SARAH MATHEWOn 10/12/26Ref 133990204809Not You?Call 18002586161',
);
assert.equal(joined?.ref, '133990204809');
assert.equal(joined?.counterparty, 'ASIYA SARAH MATHEW');
assert.ok(parseSms('HDFCBK-S\nSent Rs.1.00\nFrom HDFC Bank A/C *1831\nTo A B\nOn 10/12/26\nRef 133990204809'));
assert.equal(parseSms('Your OTP is 123456. Do not share.'), null);
assert.equal(parseSms('Hello, offer! Get Rs 500 cashback today'), null);

assert.equal(normalizeMerchant('Tea  stall'), 'tea stall');
assert.equal(normalizeMerchant('VPA *Friend@okhdfcbank'), 'friend@okhdfcbank');
assert.equal(displayMerchant('SHOP ONE'), 'Shop One');

console.log(`ok: ${cases.length} parser cases passed`);
