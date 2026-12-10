// Bank statement CSV parsing: tolerant of preamble lines, quoted cells, and
// different column layouts. Pure functions, tested in test/csvImport.test.ts.

export interface Mapping {
  date: number | null;
  description: number | null;
  debit: number | null;
  credit: number | null;
  amount: number | null; // single signed column, used when debit/credit are not mapped
  ref: number | null;
}

export interface ImportRow {
  date: string; // "YYYY-MM-DD"
  type: 'debit' | 'credit';
  amount: number;
  description: string;
  merchant: string;
  ref?: string;
}

export function parseCsv(text: string): string[][] {
  const t = text.replace(/^﻿/, '');
  // Pick the delimiter that appears most in the first lines.
  const head = t.split(/\r?\n/).slice(0, 15).join('\n');
  const delim = [',', ';', '\t']
    .map((d) => [d, head.split(d).length] as const)
    .sort((a, b) => b[1] - a[1])[0][0];

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch !== '\r') {
      cell += ch;
    }
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

// Statements often start with account details; find the real header row.
export function detectHeader(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 40); i++) {
    const r = rows[i].map((c) => c.trim());
    if (r.filter((c) => c !== '').length < 3) continue;
    const hasDate = r.some((c) => /date/i.test(c));
    const hasMoney = r.some((c) => /narration|description|particulars|details|remarks|debit|credit|withdraw|deposit|amount/i.test(c));
    if (hasDate && hasMoney) return i;
  }
  return -1;
}

export function guessMapping(headers: string[]): Mapping {
  const find = (re: RegExp, not?: RegExp): number | null => {
    const i = headers.findIndex((h) => re.test(h) && !(not && not.test(h)));
    return i >= 0 ? i : null;
  };
  return {
    date: find(/transaction date|txn date/i) ?? find(/date/i, /value|post/i) ?? find(/date/i),
    description: find(/narration|description|particulars|details|remarks/i),
    debit: find(/withdraw|debit/i, /credit/i),
    credit: find(/deposit|credit/i, /debit/i),
    amount: find(/^amount|^amt/i),
    ref: find(/ref|chq|cheque/i),
  };
}

export function parseAmount(raw: string | undefined): { value: number; sign?: 'dr' | 'cr' } | null {
  if (!raw) return null;
  let s = raw.trim();
  if (s === '') return null;
  let sign: 'dr' | 'cr' | undefined;
  const m = s.match(/\b(dr|cr)\.?$/i);
  if (m) {
    sign = m[1].toLowerCase() as 'dr' | 'cr';
    s = s.slice(0, m.index).trim();
  }
  const negative = /^\(.*\)$/.test(s) || s.startsWith('-');
  s = s.replace(/[₹,\s()]|Rs\.?|INR|^-/gi, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const value = Number(s);
  return { value: negative ? -value : value, sign };
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function parseStmtDate(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  const mk = (y: number, m: number, d: number): string | undefined => {
    if (m < 1 || m > 12 || d < 1 || d > 31) return undefined;
    const yy = y < 100 ? 2000 + y : y;
    return `${yy}-${m < 10 ? `0${m}` : m}-${d < 10 ? `0${d}` : d}`;
  };
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return mk(Number(m[1]), Number(m[2]), Number(m[3]));
  m = s.match(/^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{2,4})/);
  if (m) return mk(Number(m[3]), Number(m[2]), Number(m[1]));
  m = s.match(/^(\d{1,2})[/\-. ]?([A-Za-z]{3})[a-z]*[/\-. ,]*(\d{2,4})/);
  if (m && MONTHS[m[2].toLowerCase()]) return mk(Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
  return undefined;
}

// Best-effort merchant name from a bank narration.
export function extractMerchant(desc: string): string {
  const d = desc.replace(/\s+/g, ' ').trim();
  if (/^upi[-/ ]/i.test(d)) {
    const tokens = d.split(/[-/]/).map((s) => s.trim()).filter(Boolean).slice(1);
    const skip = /^(\d+|dr|cr|payment|upi|payment from phone|paid via.*)$/i;
    const ifsc = /^[A-Z]{4}0[A-Z0-9]{6}$/;
    const name = tokens.find((t) => /[A-Za-z]/.test(t) && !skip.test(t) && !ifsc.test(t) && !t.includes('@'));
    if (name) return name;
    const vpa = tokens.find((t) => t.includes('@'));
    if (vpa) return vpa;
  }
  return d.slice(0, 60);
}

export function rowsToImport(
  rows: string[][], headerIdx: number, map: Mapping, positiveIsDebit = false,
): ImportRow[] {
  const out: ImportRow[] = [];
  for (const cells of rows.slice(headerIdx + 1)) {
    const cell = (i: number | null) => (i === null ? undefined : cells[i]);
    const date = parseStmtDate(cell(map.date));
    if (!date) continue; // totals, balances, blank lines
    const desc = (cell(map.description) ?? '').replace(/\s+/g, ' ').trim();

    let type: 'debit' | 'credit';
    let amount: number;
    if (map.debit !== null || map.credit !== null) {
      const d = parseAmount(cell(map.debit));
      const c = parseAmount(cell(map.credit));
      if (d && d.value > 0) {
        type = 'debit';
        amount = d.value;
      } else if (c && c.value > 0) {
        type = 'credit';
        amount = c.value;
      } else {
        continue;
      }
    } else if (map.amount !== null) {
      const a = parseAmount(cell(map.amount));
      if (!a || a.value === 0) continue;
      if (a.sign === 'cr') type = 'credit';
      else if (a.sign === 'dr') type = 'debit';
      else if (a.value < 0) type = positiveIsDebit ? 'credit' : 'debit';
      else type = positiveIsDebit ? 'debit' : 'credit';
      amount = Math.abs(a.value);
    } else {
      continue;
    }

    const refCell = (cell(map.ref) ?? '').trim();
    const ref = (refCell.match(/\b\d{12}\b/) ?? desc.match(/\b\d{12}\b/))?.[0];
    out.push({ date, type, amount, description: desc, merchant: extractMerchant(desc), ref });
  }
  return out;
}
