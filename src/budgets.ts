// Budget maths. Pure functions (types only imported), tested in test/budgets.test.ts.
import type { Category, Txn } from './db/db';
import { isCounted } from './split';

export type BudgetStatus = 'ok' | 'warn' | 'over';

export const WARN_AT = 0.8;

export function statusFor(pct: number): BudgetStatus {
  if (pct >= 1) return 'over';
  if (pct >= WARN_AT) return 'warn';
  return 'ok';
}

// The alert level a payment triggers, or null if it crosses no threshold.
// Alerts fire only when a payment moves spending over 80% or over 100%, so
// later payments don't repeat the same alert.
export function crossed(before: number, after: number): 'warn' | 'over' | null {
  if (before < 1 && after >= 1) return 'over';
  if (before < WARN_AT && after >= WARN_AT) return 'warn';
  return null;
}

export interface BudgetLine {
  categoryId: number | null; // null = the overall monthly budget
  name: string;
  limit: number;
  spent: number;
  pct: number; // spent / limit, can exceed 1
  status: BudgetStatus;
}

// `monthTxns` are the transactions of the month being checked. A budget on a
// parent category also covers its sub-categories.
export function budgetLines(
  monthTxns: Txn[], cats: Category[], overall: number | null,
): BudgetLine[] {
  const debits = monthTxns.filter((t) => t.type === 'debit' && isCounted(t));
  const sum = (ids: Set<number> | null) =>
    debits
      .filter((t) => ids === null || (t.category_id !== null && ids.has(t.category_id)))
      .reduce((s, t) => s + t.amount, 0);

  const lines: BudgetLine[] = [];
  if (overall && overall > 0) {
    const spent = sum(null);
    lines.push({
      categoryId: null, name: 'Overall', limit: overall, spent,
      pct: spent / overall, status: statusFor(spent / overall),
    });
  }
  const perCategory: BudgetLine[] = [];
  for (const c of cats) {
    if (c.kind === 'income' || !c.monthly_limit || c.monthly_limit <= 0) continue;
    const ids = new Set<number>([c.id]);
    cats.forEach((x) => {
      if (x.parent_id === c.id) ids.add(x.id);
    });
    const spent = sum(ids);
    perCategory.push({
      categoryId: c.id, name: c.name, limit: c.monthly_limit, spent,
      pct: spent / c.monthly_limit, status: statusFor(spent / c.monthly_limit),
    });
  }
  perCategory.sort((a, b) => b.pct - a.pct);
  return [...lines, ...perCategory];
}

// Spend per category for the Budgets screen, counted the same way as budgetLines:
// debits only, no transfers or loan money, and a parent includes its sub-categories.
export function spentByCategory(txns: Txn[], cats: Category[]): Map<number, number> {
  const parentOf = new Map(cats.map((c) => [c.id, c.parent_id]));
  const out = new Map<number, number>();
  const add = (id: number, amount: number) => out.set(id, (out.get(id) ?? 0) + amount);
  for (const t of txns) {
    if (t.type !== 'debit' || !isCounted(t) || t.category_id === null) continue;
    add(t.category_id, t.amount);
    const parent = parentOf.get(t.category_id);
    if (parent !== null && parent !== undefined) add(parent, t.amount);
  }
  return out;
}

// How much is left and what that allows per day for the rest of the month.
// `today` is "YYYY-MM-DD"; today counts as one of the days left.
export function pace(
  limit: number, spent: number, today: string,
): { left: number; daysLeft: number; perDay: number } {
  const [y, m, d] = today.split('-').map(Number);
  const daysLeft = new Date(y, m, 0).getDate() - d + 1;
  const left = limit - spent;
  return { left, daysLeft, perDay: left > 0 ? left / daysLeft : 0 };
}

// A tidy limit to suggest from past spending: rounded up to 100 under ₹1,000,
// to 500 under ₹10,000 and to 1,000 above that. Nothing for no spending.
export function suggestLimit(amount: number): number | null {
  if (!(amount > 0)) return null;
  const step = amount < 1000 ? 100 : amount < 10000 ? 500 : 1000;
  return Math.ceil(amount / step) * step;
}

// Checks a limit about to be saved against the category's parent and sub-categories.
// `error` blocks saving: a sub-category can't have more than its parent, and a parent
// can't have less than its largest sub-category (the parent's budget covers them).
// `warning` is only shown: sub-category budgets adding up to more than the parent's is
// allowed, because they rarely all fill up in the same month.
export function checkLimit(
  categoryId: number, value: number, cats: Category[],
): { error: string | null; warning: string | null } {
  const inr = (n: number) => `₹${n.toLocaleString('en-IN')}`;
  const cat = cats.find((c) => c.id === categoryId);
  if (!cat || !(value > 0)) return { error: null, warning: null };
  const limitOf = (id: number | null) => cats.find((c) => c.id === id)?.monthly_limit ?? null;

  if (cat.parent_id !== null) {
    const parent = cats.find((c) => c.id === cat.parent_id);
    const parentLimit = limitOf(cat.parent_id);
    if (parent && parentLimit && value > parentLimit) {
      return { error: `Can't be more than ${parent.name}'s budget of ${inr(parentLimit)}.`, warning: null };
    }
    if (parent && parentLimit) {
      const siblings = cats.filter((c) => c.parent_id === parent.id && c.id !== cat.id);
      const sum = value + siblings.reduce((s, c) => s + (c.monthly_limit ?? 0), 0);
      if (sum > parentLimit) {
        return {
          error: null,
          warning: `Sub-category budgets would add up to ${inr(sum)}, more than ${parent.name}'s ${inr(parentLimit)}.`,
        };
      }
    }
    return { error: null, warning: null };
  }

  const subs = cats.filter((c) => c.parent_id === cat.id && c.monthly_limit);
  const biggest = subs.reduce<Category | null>(
    (b, c) => (b && (b.monthly_limit ?? 0) >= (c.monthly_limit ?? 0) ? b : c), null,
  );
  if (biggest && value < (biggest.monthly_limit ?? 0)) {
    return {
      error: `Must be at least ${inr(biggest.monthly_limit ?? 0)}, the budget on ${biggest.name}.`,
      warning: null,
    };
  }
  const sum = subs.reduce((s, c) => s + (c.monthly_limit ?? 0), 0);
  if (sum > value) {
    return { error: null, warning: `Its sub-category budgets add up to ${inr(sum)}, more than this.` };
  }
  return { error: null, warning: null };
}
