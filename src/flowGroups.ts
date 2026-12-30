// Groups spend and income into the bars of the Insights "Spend vs income" chart.
// Pure (types only from the DB layer) so it runs under tsx in test/flowGroups.test.ts.
import type { Txn } from './db/db';
import { isCounted } from './split';
import { addDays, DateRange, daysBetween, Preset } from './analytics';

export type FlowMode = 'hour' | 'day' | 'week' | 'month';

export interface FlowGroup {
  key: string;
  label: string; // short axis label
  title: string; // readout title
  spent: number;
  income: number;
  net: number;
  future: boolean; // still to come: drawn empty, can't be selected
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MAX_WEEKS = 16; // a custom range longer than this falls back to months

function parts(s: string): [number, number, number] {
  const [y, m, d] = s.split('-').map(Number);
  return [y, m, d];
}

export function dayName(s: string): string {
  const [y, m, d] = parts(s);
  return DAYS[new Date(y, m - 1, d, 12).getDay()];
}

// "Fri 4 Dec"
export function dayTitle(s: string): string {
  const [, m, d] = parts(s);
  return `${dayName(s)} ${d} ${MONTHS[m - 1]}`;
}

function hourLabel(h: number): string {
  const suffix = h < 12 ? 'am' : 'pm';
  return `${h % 12 === 0 ? 12 : h % 12}${suffix}`;
}

// Which kind of bar a range gets.
export function flowMode(preset: Preset, range: DateRange): FlowMode {
  if (preset === 'today') return 'hour';
  if (preset === '7d') return 'day';
  if (preset === 'month' || preset === 'lastMonth') return 'week';
  if (preset === 'all') return 'month';
  const days = daysBetween(range.from, range.to);
  if (days <= 14) return 'day';
  return Math.ceil(days / 7) > MAX_WEEKS ? 'month' : 'week';
}

interface Slot {
  key: string;
  label: string;
  title: string;
  startDay: string; // first day the slot covers
  startHour: number; // 0 unless an hour slot
}

function slotsFor(mode: FlowMode, preset: Preset, range: DateRange): Slot[] {
  const slots: Slot[] = [];
  if (mode === 'hour') {
    for (let h = 0; h < 24; h += 3) {
      slots.push({
        key: String(h / 3), label: hourLabel(h),
        title: `${hourLabel(h)}–${hourLabel((h + 3) % 24)}`, startDay: range.from, startHour: h,
      });
    }
  } else if (mode === 'day') {
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
      const [, , n] = parts(d);
      slots.push({
        key: d, label: preset === 'custom' ? String(n) : dayName(d), title: dayTitle(d),
        startDay: d, startHour: 0,
      });
    }
  } else if (mode === 'week' && preset !== 'custom') {
    // Calendar weeks of each month in the range: 1–7, 8–14, 15–21, 22–28, 29–end,
    // with the last one cut at the range's end ("8–11" when today is the 11th).
    let [y, m] = parts(range.from);
    const [ey, em] = parts(range.to);
    while (y < ey || (y === ey && m <= em)) {
      const last = new Date(y, m, 0).getDate();
      for (let start = 1; start <= last; start += 7) {
        const mm = m < 10 ? `0${m}` : `${m}`;
        const dd = start < 10 ? `0${start}` : `${start}`;
        if (`${y}-${mm}-${dd}` > range.to) break; // "This month" stops at today
        const fullEnd = start === 29 ? last : start + 6;
        const [ty, tm, td] = parts(range.to);
        const end = ty === y && tm === m && td < fullEnd ? td : fullEnd;
        const label = start === end ? `${start}` : `${start}–${end}`;
        slots.push({
          key: `${y}-${mm}-w${Math.floor((start - 1) / 7)}`, label,
          title: `${label} ${MONTHS[m - 1]}`, startDay: `${y}-${mm}-${dd}`, startHour: 0,
        });
      }
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  } else if (mode === 'week') {
    // Custom range: seven days at a time from the start date.
    for (let start = range.from; start <= range.to; start = addDays(start, 7)) {
      const [, m, d] = parts(start);
      const end = addDays(start, 6) < range.to ? addDays(start, 6) : range.to;
      const [, em, ed] = parts(end);
      slots.push({
        key: start, label: `${d} ${MONTHS[m - 1]}`,
        title: `${d} ${MONTHS[m - 1]} – ${ed} ${MONTHS[em - 1]}`, startDay: start, startHour: 0,
      });
    }
  } else {
    let [y, m] = parts(range.from);
    const [ey, em] = parts(range.to);
    const manyYears = y !== ey;
    while (y < ey || (y === ey && m <= em)) {
      const mm = m < 10 ? `0${m}` : `${m}`;
      slots.push({
        key: `${y}-${mm}`, label: manyYears ? `${MONTHS[m - 1]} ${String(y).slice(2)}` : MONTHS[m - 1],
        title: `${MONTHS[m - 1]} ${y}`, startDay: `${y}-${mm}-01`, startHour: 0,
      });
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
  }
  return slots;
}

// The slot key a transaction falls in.
function keyOf(t: Txn, mode: FlowMode, preset: Preset, range: DateRange): string {
  const day = t.occurred_at.slice(0, 10);
  switch (mode) {
    case 'hour':
      return String(Math.floor((Number(t.occurred_at.slice(11, 13)) || 0) / 3));
    case 'day':
      return day;
    case 'month':
      return day.slice(0, 7);
    default:
      if (preset !== 'custom') return `${day.slice(0, 7)}-w${Math.min(4, Math.floor((Number(day.slice(8, 10)) - 1) / 7))}`;
      return addDays(range.from, Math.floor((daysBetween(range.from, day) - 1) / 7) * 7);
  }
}

// Spend and income per bar. Transfers and loan-linked money are not counted (same rule
// as analytics.ts). `today` and `nowHour` decide which bars are still to come.
export function flowGroups(
  txns: Txn[], range: DateRange, preset: Preset, today: string, nowHour: number,
): FlowGroup[] {
  const mode = flowMode(preset, range);
  const groups = slotsFor(mode, preset, range).map((s) => ({
    key: s.key, label: s.label, title: s.title, spent: 0, income: 0, net: 0,
    future: s.startDay > today || (mode === 'hour' && s.startDay === today && s.startHour > nowHour),
  }));
  const index = new Map(groups.map((g) => [g.key, g]));
  for (const t of txns) {
    if (!isCounted(t)) continue;
    const day = t.occurred_at.slice(0, 10);
    if (day < range.from || day > range.to) continue;
    const g = index.get(keyOf(t, mode, preset, range));
    if (!g) continue;
    if (t.type === 'debit') g.spent += t.amount;
    else g.income += t.amount;
  }
  for (const g of groups) g.net = g.income - g.spent;
  return groups;
}

// The bar the chart opens on: the one with the most spending, or with the most income
// when nothing was spent. Null when every bar is empty.
export function biggestGroup(groups: FlowGroup[]): FlowGroup | null {
  const by: 'spent' | 'income' = groups.some((g) => g.spent > 0) ? 'spent' : 'income';
  return groups.reduce<FlowGroup | null>(
    (best, g) => (g[by] > 0 && (best === null || g[by] > best[by]) ? g : best), null,
  );
}
