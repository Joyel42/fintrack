// Numbers for the Lend & borrow screen and the Insights card. Pure functions, so they are
// easy to test; dates are 'YYYY-MM-DD' strings.
export interface LoanLike {
  person: string;
  direction: 'lent' | 'borrowed';
  amount: number;
  paid: number;
  outstanding: number;
  due_date: string | null; // the date it was promised back (optional)
}

export interface SideStats {
  total: number; // everything lent (or borrowed) so far
  returned: number; // paid back so far
  outstanding: number; // still to come back
  entries: number;
  open: number; // entries with something outstanding
  overdue: number; // open entries past their promised date
  overdueAmount: number;
}

export interface LoanStats {
  lent: SideStats;
  borrowed: SideStats;
  people: Array<{ person: string; net: number }>; // + they owe you, - you owe them
  nextDue: { person: string; due: string; amount: number; direction: 'lent' | 'borrowed' } | null;
}

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

// Whole days from `today` to `due` (negative = overdue).
export function daysUntil(due: string, today: string): number {
  return dayNumber(due) - dayNumber(today);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(date: string): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

// "today", "tomorrow", "in 12 days", "3 days ago".
export function daysAway(date: string, today: string): string {
  const days = daysUntil(date, today);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  return days > 0 ? `in ${days} days` : `${-days} days ago`;
}

const SOON_DAYS = 3;

// For the badge on an unpaid entry: "Due 1 Feb · in 33 days", "Due today", "5 days overdue".
export function dueLabel(due: string | null, today: string): {
  text: string; tone: 'normal' | 'soon' | 'overdue';
} | null {
  if (!due) return null;
  const days = daysUntil(due, today);
  if (days < 0) return { text: `${-days} day${days === -1 ? '' : 's'} overdue`, tone: 'overdue' };
  if (days <= 1) return { text: `Due ${daysAway(due, today)}`, tone: 'soon' };
  // The year only matters when the same day and month could mean another one.
  const date = days < 300 ? shortDate(due).slice(0, -5) : shortDate(due);
  return { text: `Due ${date} · ${daysAway(due, today)}`, tone: days <= SOON_DAYS ? 'soon' : 'normal' };
}

// Quick due dates. A month from 31 Jan is the last day of February.
export function dueChoices(today: string): Array<{ label: string; date: string }> {
  const [y, m, d] = today.split('-').map(Number);
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  const lastOfNext = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return [
    { label: '1 week', date: iso(Date.UTC(y, m - 1, d + 7)) },
    { label: '1 month', date: iso(Date.UTC(y, m, Math.min(d, lastOfNext))) },
  ];
}

function emptySide(): SideStats {
  return { total: 0, returned: 0, outstanding: 0, entries: 0, open: 0, overdue: 0, overdueAmount: 0 };
}

export function loanStats(loans: LoanLike[], today: string): LoanStats {
  const lent = emptySide();
  const borrowed = emptySide();
  const net = new Map<string, number>();
  let nextDue: LoanStats['nextDue'] = null;
  for (const l of loans) {
    const side = l.direction === 'lent' ? lent : borrowed;
    side.total += l.amount;
    side.returned += Math.min(l.paid, l.amount);
    side.outstanding += l.outstanding;
    side.entries += 1;
    if (l.outstanding > 0) {
      side.open += 1;
      const sign = l.direction === 'lent' ? 1 : -1;
      net.set(l.person, (net.get(l.person) ?? 0) + sign * l.outstanding);
      if (l.due_date) {
        if (l.due_date < today) {
          side.overdue += 1;
          side.overdueAmount += l.outstanding;
        } else if (!nextDue || l.due_date < nextDue.due) {
          nextDue = { person: l.person, due: l.due_date, amount: l.outstanding, direction: l.direction };
        }
      }
    }
  }
  const people = Array.from(net.entries())
    .filter(([, v]) => Math.abs(v) > 0.004)
    .map(([person, v]) => ({ person, net: v }))
    .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  return { lent, borrowed, people, nextDue };
}

// Category with the tag on top of it, for a payment row: "Food · Lent". Borrowed
// money needs no category, so it shows just its tag when it has none.
export function loanCategoryText(t: Parameters<typeof loanTag>[0] & { category_name: string | null }): string | null {
  const tag = loanTag(t);
  if (!tag) return t.category_name;
  if (!t.category_name) return tag === 'Lent' ? `Uncategorized · ${tag}` : tag;
  return `${t.category_name} · ${tag}`;
}

// Short tag for a transaction tied to a lend / borrow entry, or null when it is not.
export function loanTag(t: {
  loan_id: number | null; loan_payment_id: number | null; loan_direction: 'lent' | 'borrowed' | null;
  split_share?: number | null;
}): string | null {
  if (t.split_share != null) return 'Lent'; // a split is money lent to several people
  if (!t.loan_id) return null;
  if (t.loan_payment_id) return t.loan_direction === 'lent' ? 'Repayment received' : 'Repayment made';
  return t.loan_direction === 'lent' ? 'Lent' : 'Borrowed';
}
