import assert from 'node:assert';
import { strToU8, zipSync } from 'fflate';
import { xlsxToRows } from '../src/xlsxImport';
import { detectHeader, guessMapping, rowsToImport } from '../src/csvImport';

const sheet = `<?xml version="1.0"?><worksheet><sheetData>
<row r="1"><c r="A1" t="inlineStr"><is><t>HDFC Bank statement</t></is></c></row>
<row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" t="s"><v>1</v></c><c r="D3" t="s"><v>2</v></c><c r="E3" t="s"><v>3</v></c></row>
<row r="4"><c r="A4" s="1"><v>46000</v></c><c r="B4" t="s"><v>4</v></c><c r="D4"><v>1250.5</v></c></row>
<row r="5"><c r="A5" t="s"><v>5</v></c><c r="B5" t="s"><v>6</v></c><c r="E5"><v>5000</v></c></row>
</sheetData></worksheet>`;
const strings = ['Date', 'Narration', 'Withdrawal Amt.', 'Deposit Amt.',
  'UPI-CORNER STORE-STORE@okhdfc-HDFC0000001-123456789012-PAY', '06/12/26',
  '<r>NEFT &amp; SALARY</r>'].map((s) => `<si><t>${s.replace(/&(?!amp;)/g, '&amp;').replace(/</g, '&lt;')}</t></si>`);
const xlsx = zipSync({
  'xl/workbook.xml': strToU8('<workbook><workbookPr/></workbook>'),
  'xl/sharedStrings.xml': strToU8(`<sst>${strings.join('')}</sst>`),
  'xl/styles.xml': strToU8('<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
  'xl/worksheets/sheet1.xml': strToU8(sheet),
});

const rows = xlsxToRows(xlsx);
assert.equal(rows.length, 4);
assert.deepEqual(rows[1].slice(0, 5), ['Date', 'Narration', '', 'Withdrawal Amt.', 'Deposit Amt.']);
assert.equal(rows[2][0], '09/12/2025'); // serial 46000 (45658 = 1 Jan 2025), date style
assert.equal(rows[2][3], '1250.5');

const h = detectHeader(rows);
assert.equal(h, 1);
const out = rowsToImport(rows, h, guessMapping(rows[h]), false);
assert.equal(out.length, 2);
assert.equal(out[0].type, 'debit');
assert.equal(out[0].amount, 1250.5);
assert.equal(out[1].type, 'credit');

assert.throws(() => xlsxToRows(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0])), /older .xls|password/);
assert.throws(() => xlsxToRows(strToU8('not a zip')), /not a valid/);
console.log('ok: xlsx import tests passed');
