import type { Txn } from './db/db';

// Pure helpers for the Transactions list: grouping by day, day totals, month choices.

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export interface DayGroup {
  key: string; // "2026-12-09"
  title: string; // "TODAY", "YESTERDAY" or "TUE, 8 DEC"
  net: number | null; // counted credits minus counted debits; null when nothing counts
  txns: Txn[];
}

// "2026-12-09" for a local date.
export function dayKey(d: Date): string {
  const m = d.getMonth() + 1;
  const day = d.getDate();
  return `${d.getFullYear()}-${m < 10 ? '0' : ''}${m}-${day < 10 ? '0' : ''}${day}`;
}

export function dayTitle(key: string, today: Date): string {
  if (key === dayKey(today)) return 'TODAY';
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (key === dayKey(yesterday)) return 'YESTERDAY';
  const [y, m, d] = key.split('-').map(Number);
  const weekday = DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday}, ${d} ${MONTHS[m - 1]}`;
}

// Same rule as analytics.ts: transfers and loan payments are not spending or income.
export function isCounted(t: Pick<Txn, 'is_transfer' | 'loan_id'>): boolean {
  return !t.is_transfer && !t.loan_id;
}

export function netTotal(txns: Txn[]): number | null {
  const counted = txns.filter(isCounted);
  if (counted.length === 0) return null;
  const sum = counted.reduce((s, t) => s + (t.type === 'credit' ? t.amount : -t.amount), 0);
  return Math.round(sum * 100) / 100;
}

// Groups by calendar day, newest day first; keeps the order of `txns` inside a day.
export function groupByDay(txns: Txn[], today: Date): DayGroup[] {
  const byDay = new Map<string, Txn[]>();
  for (const t of txns) {
    const key = t.occurred_at.slice(0, 10);
    const list = byDay.get(key);
    if (list) list.push(t);
    else byDay.set(key, [t]);
  }
  return [...byDay.keys()]
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    .map((key) => ({
      key, title: dayTitle(key, today), net: netTotal(byDay.get(key)!), txns: byDay.get(key)!,
    }));
}

// "13:40", or null when the time is unknown (midnight). Brackets when it is an assumption.
export function timeOf(iso: string, assumed: boolean): string | null {
  const t = iso.split('T')[1];
  if (!t || t.startsWith('00:00')) return null;
  const hhmm = t.slice(0, 5);
  return assumed ? `(${hhmm})` : hhmm;
}

// "2026-12" for a local date.
export function monthKey(d: Date): string {
  return dayKey(d).slice(0, 7);
}

// "December" for the current year, "Nov 2025" for other years.
export function monthLabel(key: string, today: Date): string {
  const [y, m] = key.split('-').map(Number);
  const name = MONTH_NAMES[m - 1];
  return y === today.getFullYear() ? name : `${name.slice(0, 3)} ${y}`;
}

// Months that have transactions plus the current one, newest first.
export function monthChoices(txns: Txn[], today: Date): string[] {
  const set = new Set<string>([monthKey(today)]);
  txns.forEach((t) => set.add(t.occurred_at.slice(0, 7)));
  return [...set].sort().reverse();
}
