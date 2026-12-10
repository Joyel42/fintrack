// Short live status lines for the Plan tiles. Pure functions, tested in test/planStatus.test.ts.
import type { BudgetLine } from './budgets';
import type { CardRow, Category, CategoryKind } from './db/db';
import { inr } from './format';
import type { LoanStats } from './loanStats';

// "₹14,350 of ₹16,000 this month · 1 over limit". The overall budget is used when set,
// otherwise the per-category limits are added up.
export function budgetsStatus(lines: BudgetLine[]): string {
  if (lines.length === 0) return 'No limits set yet';
  const overall = lines.find((l) => l.categoryId === null);
  const used = overall ? [overall] : lines;
  const spent = used.reduce((s, l) => s + l.spent, 0);
  const limit = used.reduce((s, l) => s + l.limit, 0);
  const over = lines.filter((l) => l.status === 'over').length;
  const tail = over > 0 ? ` · ${over} over limit` : '';
  return `${inr(spent)} of ${inr(limit)} this month${tail}`;
}

// The app has no card due dates, so show this month's card spend (and the available credit
// when the bank messages reported one).
export function cardsStatus(cards: CardRow[]): string {
  if (cards.length === 0) return 'No cards yet';
  const spend = cards.reduce((s, c) => s + c.month_spend, 0);
  const known = cards.filter((c) => c.available !== null);
  const avail = known.reduce((s, c) => s + (c.available ?? 0), 0);
  const tail = known.length > 0 ? ` · ${inr(avail)} available` : '';
  return `${inr(spend)} spent this month${tail}`;
}

// "+₹4,500, you owe ₹1,200"
export function loansStatus(stats: LoanStats): string {
  const owed = stats.lent.outstanding;
  const owe = stats.borrowed.outstanding;
  if (owed <= 0 && owe <= 0) return 'All settled';
  const parts: string[] = [];
  if (owed > 0) parts.push(`+${inr(owed)}`);
  if (owe > 0) parts.push(`you owe ${inr(owe)}`);
  return parts.join(', ');
}

export function subCountLabel(n: number): string {
  if (n === 0) return 'No sub-categories';
  return `${n} sub-categor${n === 1 ? 'y' : 'ies'}`;
}

export interface CategoryCounts {
  debit: number;
  credit: number;
  both: number; // categories that live on both sides
  subs: number;
}

// Top-level categories on each side (a "both" category counts on both) and sub-categories.
export function categoryCounts(cats: Category[]): CategoryCounts {
  const tops = cats.filter((c) => c.parent_id === null);
  return {
    debit: tops.filter((c) => c.kind !== 'income').length,
    credit: tops.filter((c) => c.kind !== 'expense').length,
    both: tops.filter((c) => c.kind === 'both').length,
    subs: cats.length - tops.length,
  };
}

// "14 · 38 sub-categories"
export function categoriesStatus(cats: Category[]): string {
  const tops = cats.filter((c) => c.parent_id === null).length;
  return `${tops} · ${subCountLabel(categoryCounts(cats).subs)}`;
}

export function kindMatches(kind: CategoryKind, side: 'expense' | 'income'): boolean {
  return kind === side || kind === 'both';
}

// True when `name` is already used by another category (ignoring case and spaces at the ends).
export function nameTaken(cats: Pick<Category, 'id' | 'name'>[], name: string, exceptId?: number): boolean {
  const n = name.trim().toLowerCase();
  return cats.some((c) => c.id !== exceptId && c.name.trim().toLowerCase() === n);
}

// "N transactions will become Uncategorized."
export function usageNote(used: number): string {
  return `${used} transaction${used === 1 ? '' : 's'} will become Uncategorized.`;
}
