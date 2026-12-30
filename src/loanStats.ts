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

// "Promised 12 Jan 2027", "Promised today", "Overdue by 3 days (promised 9 Jan 2027)".
export function dueText(due: string | null, today: string, outstanding: number): {
  text: string; overdue: boolean;
} | null {
  if (!due) return null;
  if (outstanding <= 0) return { text: `Promised ${shortDate(due)}`, overdue: false };
  const days = daysUntil(due, today);
  if (days < 0) {
    const n = -days;
    return { text: `Overdue by ${n} day${n === 1 ? '' : 's'} (promised ${shortDate(due)})`, overdue: true };
  }
  if (days === 0) return { text: 'Promised today', overdue: false };
  return { text: `Promised ${shortDate(due)}`, overdue: false };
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
