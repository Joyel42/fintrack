import { strFromU8, unzipSync } from 'fflate';

// Reads the cells of an .xlsx statement into the same string[][] shape that
// parseCsv produces, so the rest of the import (header detection, column
// mapping, duplicate checks) is shared. Only what a bank statement needs:
// text, numbers and dates, from the sheet with the most rows.
// Not supported: legacy .xls, password-protected files.

const MAX_UNCOMPRESSED = 50 * 1024 * 1024;

function decodeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, '&');
}

// All <t> text inside a fragment (rich text is split over several runs).
function textOf(fragment: string): string {
  const out: string[] = [];
  const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fragment))) out.push(m[1]);
  return decodeXml(out.join(''));
}

function sharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const out: string[] = [];
  const re = /<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml))) out.push(m[1] ? textOf(m[1]) : '');
  return out;
}

function isDateFormat(id: number, code: string | undefined): boolean {
  if (code === undefined) {
    return (id >= 14 && id <= 22) || (id >= 27 && id <= 36) || (id >= 45 && id <= 47) ||
      (id >= 50 && id <= 58);
  }
  const stripped = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
  return /[dmyhs]/i.test(stripped) && !/^general$/i.test(code);
}

// For each cell style index, whether it is a date/time format.
function dateStyles(xml: string | undefined): boolean[] {
  if (!xml) return [];
  const codes = new Map<number, string>();
  const nf = /<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = nf.exec(xml))) codes.set(Number(m[1]), decodeXml(m[2]));
  const block = xml.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/);
  if (!block) return [];
  const out: boolean[] = [];
  const xf = /<xf\b[^>]*?numFmtId="(\d+)"/g;
  while ((m = xf.exec(block[1]))) out.push(isDateFormat(Number(m[1]), codes.get(Number(m[1]))));
  return out;
}

// Excel serial day number -> "DD/MM/YYYY" (the time part is dropped).
function serialToDate(serial: number, date1904: boolean): string {
  const base = Date.UTC(1899, 11, 30) + (date1904 ? 1462 * 86400000 : 0);
  const d = new Date(base + Math.floor(serial) * 86400000);
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${d.getUTCFullYear()}`;
}

function columnIndex(ref: string): number {
  const letters = ref.replace(/[^A-Z]/gi, '').toUpperCase();
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function sheetRows(
  xml: string, strings: string[], dates: boolean[], date1904: boolean,
): string[][] {
  const rows: string[][] = [];
  const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  let rm: RegExpExecArray | null;
  while ((rm = rowRe.exec(xml))) {
    const cells: string[] = [];
    const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rm[1]))) {
      const attrs = cm[1];
      const ref = attrs.match(/\br="([A-Z]+\d+)"/)?.[1];
      const type = attrs.match(/\bt="(\w+)"/)?.[1];
      const style = Number(attrs.match(/\bs="(\d+)"/)?.[1] ?? -1);
      const body = cm[2] ?? '';
      const v = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      let value = '';
      if (type === 'inlineStr') value = textOf(body);
      else if (v !== undefined) {
        if (type === 's') value = strings[Number(v)] ?? '';
        else if (type === 'str' || type === 'e') value = decodeXml(v);
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else {
          const num = Number(v);
          value = Number.isFinite(num)
            ? (dates[style] ? serialToDate(num, date1904) : String(num))
            : v;
        }
      }
      const col = ref ? columnIndex(ref) : cells.length;
      while (cells.length < col) cells.push('');
      cells[col] = value;
    }
    if (cells.some((c) => c.trim() !== '')) rows.push(cells);
  }
  return rows;
}

export function xlsxToRows(data: Uint8Array): string[][] {
  // Legacy .xls and password-protected workbooks are OLE files, not zip archives.
  if (data.length > 4 && data[0] === 0xd0 && data[1] === 0xcf && data[2] === 0x11 && data[3] === 0xe0) {
    throw new Error(
      'This is an older .xls or a password-protected file. Open it in Excel, remove the ' +
        'password if any, and save it as .xlsx or CSV.',
    );
  }
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, {
      filter: (f) =>
        f.originalSize <= MAX_UNCOMPRESSED &&
        /^xl\/(workbook|sharedStrings|styles)\.xml$|^xl\/worksheets\/[^/]+\.xml$/.test(f.name),
    });
  } catch {
    throw new Error('This is not a valid .xlsx file.');
  }
  const text = (name: string): string | undefined =>
    files[name] ? strFromU8(files[name]) : undefined;
  const workbook = text('xl/workbook.xml');
  if (!workbook) throw new Error('This is not a valid .xlsx file.');

  const strings = sharedStrings(text('xl/sharedStrings.xml'));
  const dates = dateStyles(text('xl/styles.xml'));
  const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(workbook);

  let best: string[][] = [];
  for (const name of Object.keys(files).filter((n) => n.startsWith('xl/worksheets/'))) {
    const rows = sheetRows(strFromU8(files[name]), strings, dates, date1904);
    if (rows.length > best.length) best = rows;
  }
  return best;
}
