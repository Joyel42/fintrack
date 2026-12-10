// Budget maths. Pure functions (types only imported), tested in test/budgets.test.ts.
import type { Category, Txn } from './db/db';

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
  const debits = monthTxns.filter((t) => t.type === 'debit' && !t.is_transfer && !t.loan_id);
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
