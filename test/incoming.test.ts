import assert from 'node:assert/strict';
import { smsTextFrom } from '../src/smsLink';

assert.equal(smsTextFrom('exp://192.168.1.6:8081/--/sms?text=Sent%20Rs.1.00%20From'), 'Sent Rs.1.00 From');
assert.equal(smsTextFrom('fintrack://sms?text=a%26b'), 'a&b');
assert.equal(
  smsTextFrom('exp://u.expo.dev/abc/group/123/--/sms?text=hello%20test'), 'hello test',
);
assert.equal(smsTextFrom('exp://192.168.1.6:8081/--/review'), null);
assert.equal(smsTextFrom(null), null);
console.log('ok: incoming link tests passed');
