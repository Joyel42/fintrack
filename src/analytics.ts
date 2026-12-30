// Pure functions behind the Insights tab: date ranges, totals, category
// breakdown, per-day / per-month buckets and top merchants. No React or DB
// imports (types only), so they run under tsx in test/analytics.test.ts.
import type { Category, Txn } from './db/db';
import { isCounted } from './split';

export interface DateRange {
  from: string; // inclusive, "YYYY-MM-DD"
  to: string; // inclusive
}

export type Preset = 'today' | '7d' | 'month' | 'lastMonth' | 'all' | 'custom';
export type FlowType = 'debit' | 'credit';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

// Local-time helpers. Noon avoids DST edge cases when adding days.
function parse(s: string): Date {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}

export function toDateStr(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addDays(s: string, n: number): string {
  const d = parse(s);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parse(to).getTime() - parse(from).getTime()) / 86400000) + 1;
}

export function rangeFor(preset: Preset, today: string, earliest?: string): DateRange {
  const d = parse(today);
  const y = d.getFullYear();
  const m = d.getMonth();
  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case '7d':
      return { from: addDays(today, -6), to: today };
    case 'month':
      return { from: toDateStr(new Date(y, m, 1, 12)), to: today }; // so far: 1st to today
    case 'lastMonth':
      return { from: toDateStr(new Date(y, m - 1, 1, 12)), to: toDateStr(new Date(y, m, 0, 12)) };
    case 'all':
      return { from: earliest && earliest < today ? earliest : today, to: today };
    default:
      return { from: today, to: today };
  }
}

export function rangeLabel(r: DateRange): string {
  const f = (s: string, withYear: boolean) => {
    const [y, m, d] = s.split('-').map(Number);
    return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
  };
  if (r.from === r.to) return f(r.from, true);
  const sameYear = r.from.slice(0, 4) === r.to.slice(0, 4);
  return `${f(r.from, !sameYear)} – ${f(r.to, true)}`;
}

// Short label for a comparison bar: "5 Jan", "1–20 Jan", "28 Dec – 3 Jan", and with years
// when the range is long enough for the year to matter ("Jan 25 – Dec 25").
export function spanLabel(r: DateRange): string {
  const [fy, fm, fd] = r.from.split('-').map(Number);
  const [ty, tm, td] = r.to.split('-').map(Number);
  if (daysBetween(r.from, r.to) > 180) {
    return `${MONTHS[fm - 1]} ${String(fy).slice(2)} – ${MONTHS[tm - 1]} ${String(ty).slice(2)}`;
  }
  if (r.from === r.to) return `${fd} ${MONTHS[fm - 1]}`;
  if (fy === ty && fm === tm) return `${fd}–${td} ${MONTHS[fm - 1]}`;
  return `${fd} ${MONTHS[fm - 1]} – ${td} ${MONTHS[tm - 1]}`;
}

export function inRange(t: Txn, r: DateRange): boolean {
  const day = t.occurred_at.slice(0, 10);
  return day >= r.from && day <= r.to;
}

// Card bill payments move money between your own accounts: not spend or income.
// Money lent or split is spending and its repayments are income; borrowed money is neither.
const counted = isCounted;

export interface Summary {
  spent: number;
  income: number;
  net: number;
}

export function summarise(txns: Txn[]): Summary {
  let spent = 0;
  let income = 0;
  for (const t of txns) {
    if (!counted(t)) continue;
    if (t.type === 'debit') spent += t.amount;
    else income += t.amount;
  }
  return { spent, income, net: income - spent };
}

export interface CategoryRow {
  id: number; // 0 = uncategorised
  name: string;
  total: number;
  share: number; // 0..1 of the grand total
  children: CategoryRow[];
}

export function byCategory(txns: Txn[], cats: Category[], type: FlowType): CategoryRow[] {
  const byId = new Map(cats.map((c) => [c.id, c]));
  interface Acc {
    name: string;
    total: number;
    subs: Map<number, { name: string; total: number }>;
  }
  const groups = new Map<number, Acc>();
  let grand = 0;

  for (const t of txns) {
    if (!counted(t) || t.type !== type) continue;
    grand += t.amount;
    const c = t.category_id !== null ? byId.get(t.category_id) : undefined;
    const parent = c ? (c.parent_id !== null ? byId.get(c.parent_id) ?? c : c) : undefined;
    const gid = parent ? parent.id : 0;
    const g = groups.get(gid) ?? { name: parent ? parent.name : 'Uncategorized', total: 0, subs: new Map() };
    g.total += t.amount;
    if (c && parent) {
      // A payment filed straight under the parent shows as "General".
      const sid = c.id === parent.id ? -parent.id : c.id;
      const sname = c.id === parent.id ? 'General' : c.name;
      const s = g.subs.get(sid) ?? { name: sname, total: 0 };
      s.total += t.amount;
      g.subs.set(sid, s);
    }
    groups.set(gid, g);
  }

  const rows: CategoryRow[] = [];
  groups.forEach((g, id) => {
    const children = Array.from(g.subs.entries())
      .map(([sid, s]) => ({
        id: sid, name: s.name, total: s.total, share: g.total ? s.total / g.total : 0, children: [],
      }))
      .sort((a, b) => b.total - a.total);
    // A parent with only "General" has nothing to expand.
    rows.push({
      id, name: g.name, total: g.total, share: grand ? g.total / grand : 0,
      children: children.length === 1 && children[0].name === 'General' ? [] : children,
    });
  });
  return rows.sort((a, b) => b.total - a.total);
}

export interface Bucket {
  key: string;
  label: string; // short axis label
  title: string; // full name, for the caption
  total: number;
}

// Daily buckets for ranges up to 31 days, otherwise monthly.
export function byBucket(txns: Txn[], range: DateRange, type: FlowType): Bucket[] {
  const useDays = daysBetween(range.from, range.to) <= 31;
  const buckets: Bucket[] = [];
  const index = new Map<string, Bucket>();

  if (useDays) {
    let day = range.from;
    while (day <= range.to) {
      const [y, m, d] = day.split('-').map(Number);
      const b = { key: day, label: String(d), title: `${d} ${MONTHS[m - 1]} ${y}`, total: 0 };
      buckets.push(b);
      index.set(day, b);
      day = addDays(day, 1);
    }
  } else {
    let [y, m] = range.from.split('-').map(Number);
    const [ey, em] = range.to.split('-').map(Number);
    while (y < ey || (y === ey && m <= em)) {
      const key = `${y}-${pad(m)}`;
      const b = { key, label: MONTHS[m - 1], title: `${MONTHS[m - 1]} ${y}`, total: 0 };
      buckets.push(b);
      index.set(key, b);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }

  for (const t of txns) {
    if (!counted(t) || t.type !== type) continue;
    const day = t.occurred_at.slice(0, 10);
    const b = index.get(useDays ? day : day.slice(0, 7));
    if (b) b.total += t.amount;
  }
  return buckets;
}

export interface MerchantTotal {
  key: string;
  name: string;
  total: number;
  count: number;
}

export function topMerchants(txns: Txn[], type: FlowType, n: number): MerchantTotal[] {
  const map = new Map<string, MerchantTotal>();
  for (const t of txns) {
    if (!counted(t) || t.type !== type) continue;
    const key = t.merchant_key ?? 'unknown';
    const m = map.get(key) ?? { key, name: t.merchant_name ?? 'Unknown', total: 0, count: 0 };
    m.total += t.amount;
    m.count += 1;
    map.set(key, m);
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total).slice(0, n);
}

// Identifies the account a transaction came from (bank + last 4 + card/account).
export function accountKey(t: Txn): string {
  if (!t.bank) return 'manual';
  return `${t.bank}|${t.last4 ?? ''}|${t.channel === 'card' ? 'card' : 'acct'}`;
}

// The window to compare a range against, and the part of the range that has
// happened so far. A calendar month compares like-for-like days of the previous
// month; any other range compares with the equal-length window just before it.
export function comparison(
  range: DateRange, today: string,
): { current: DateRange; previous: DateRange } | null {
  if (range.from > today) return null;
  const current = { from: range.from, to: range.to < today ? range.to : today };
  const days = daysBetween(current.from, current.to);
  const f = parse(range.from);
  const lastDay = new Date(f.getFullYear(), f.getMonth() + 1, 0, 12);
  // A whole month, or this month so far (1st to today).
  const sameMonth = range.to.slice(0, 7) === range.from.slice(0, 7);
  const isMonth = f.getDate() === 1 && (toDateStr(lastDay) === range.to || (sameMonth && range.to === today));
  if (isMonth) {
    const start = new Date(f.getFullYear(), f.getMonth() - 1, 1, 12);
    const end = new Date(f.getFullYear(), f.getMonth(), 0, 12);
    const wanted = new Date(start.getFullYear(), start.getMonth(), days, 12);
    return { current, previous: { from: toDateStr(start), to: toDateStr(wanted < end ? wanted : end) } };
  }
  return { current, previous: { from: addDays(range.from, -days), to: addDays(range.from, -1) } };
}

// Percent change from `before` to `now`; null when there is nothing to compare with.
export function changePct(now: number, before: number): number | null {
  if (before <= 0) return null;
  return Math.round(((now - before) / before) * 100);
}

export interface Highlights {
  count: number;
  perDay: number;
  biggest: Txn | null;
}

export function highlights(txns: Txn[], type: FlowType, days: number): Highlights {
  const list = txns.filter((t) => counted(t) && t.type === type);
  const total = list.reduce((s, t) => s + t.amount, 0);
  const biggest = list.reduce<Txn | null>((b, t) => (b === null || t.amount > b.amount ? t : b), null);
  return { count: list.length, perDay: days > 0 ? total / days : 0, biggest };
}

// Sub-category ids can be negative ("General"), so "Other" gets a value they never use.
export const OTHER_ID = -999999;

export interface Slice {
  id: number; // OTHER_ID = the combined "Other" slice
  name: string;
  total: number;
  share: number; // 0..1
}

// What a category selection on the Insights donut / list stands for:
//   0 or a top-level category id -> that category and all its sub-categories (0 = uncategorized)
//   a sub-category id            -> just that sub-category
//   a negative id (-parent)      -> "General": payments filed straight under that parent
//   OTHER_ID                     -> every top-level category folded into the donut's "Other" slice
export function categoryMatcher(
  selected: number, cats: Category[], otherIds: number[],
): (t: Txn) => boolean {
  const byId = new Map(cats.map((c) => [c.id, c]));
  const topOf = (t: Txn): number => {
    const c = t.category_id !== null ? byId.get(t.category_id) : undefined;
    if (!c) return 0;
    return c.parent_id !== null ? byId.get(c.parent_id)?.id ?? c.id : c.id;
  };
  if (selected === OTHER_ID) {
    const set = new Set(otherIds);
    return (t) => set.has(topOf(t));
  }
  if (selected < 0) return (t) => t.category_id === -selected;
  const isSub = byId.get(selected)?.parent_id != null;
  if (isSub) return (t) => t.category_id === selected;
  return (t) => topOf(t) === selected;
}

// Pie / donut slices: the biggest categories, with the rest folded into "Other".
export function pieSlices(rows: CategoryRow[], max = 5): Slice[] {
  const sorted = rows.filter((r) => r.total > 0);
  const top = sorted.length > max ? sorted.slice(0, max - 1) : sorted;
  const slices = top.map((r) => ({ id: r.id, name: r.name, total: r.total, share: r.share }));
  const rest = sorted.slice(top.length);
  if (rest.length > 0) {
    slices.push({
      id: OTHER_ID, name: 'Other', total: rest.reduce((s, r) => s + r.total, 0),
      share: rest.reduce((s, r) => s + r.share, 0),
    });
  }
  return slices;
}

// The single day with the largest total (counted transactions only).
export function biggestDay(txns: Txn[], type: FlowType): { date: string; total: number } | null {
  const days = new Map<string, number>();
  for (const t of txns) {
    if (!counted(t) || t.type !== type) continue;
    const day = t.occurred_at.slice(0, 10);
    days.set(day, (days.get(day) ?? 0) + t.amount);
  }
  let best: { date: string; total: number } | null = null;
  days.forEach((total, date) => {
    if (best === null || total > best.total) best = { date, total };
  });
  return best;
}
