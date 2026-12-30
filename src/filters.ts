import type { Category, Txn } from './db/db';
import { accountKey } from './analytics';
import { isCounted, isLent } from './split';
import { accountLabel, formatWhen, inr } from './format';

export interface TxnFilter {
  categoryIds: number[]; // a parent category also matches all its sub-categories
  uncategorised: boolean;
  lent: boolean; // only payments with the Lent tag, on top of any category picked
  merchantKeys: string[];
  accountKeys: string[]; // accountKey() values: bank|last4|card or acct
  // Optional date-and-time window, local "YYYY-MM-DDTHH:mm:ss" (the same shape as occurred_at).
  from: string | null;
  to: string | null;
}

export const EMPTY_FILTER: TxnFilter = {
  categoryIds: [], uncategorised: false, lent: false, merchantKeys: [], accountKeys: [], from: null, to: null,
};

export function filterCount(f: TxnFilter): number {
  return f.categoryIds.length + (f.uncategorised ? 1 : 0) + (f.lent ? 1 : 0) + f.merchantKeys.length
    + f.accountKeys.length + (f.from ? 1 : 0) + (f.to ? 1 : 0);
}

// Local date-time string in the same shape as occurred_at, for comparing as text.
export function toLocalIso(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:00`;
}

// Within categories and within merchants, any match counts (OR). When both are
// set, a transaction must match both (AND).
export function matchesFilter(t: Txn, f: TxnFilter, cats: Category[]): boolean {
  if (f.categoryIds.length > 0 || f.uncategorised) {
    const allowed = new Set<number>();
    for (const id of f.categoryIds) {
      allowed.add(id);
      cats.forEach((c) => {
        if (c.parent_id === id) allowed.add(c.id);
      });
    }
    const byCategory = t.category_id !== null && allowed.has(t.category_id);
    const byNone = f.uncategorised && t.category_id === null && isCounted(t);
    if (!byCategory && !byNone) return false;
  }
  if (f.lent && !isLent(t)) return false;
  if (f.from && t.occurred_at < f.from) return false;
  if (f.to && t.occurred_at > f.to) return false;
  if (f.accountKeys.length > 0 && !f.accountKeys.includes(accountKey(t))) return false;
  if (f.merchantKeys.length > 0) {
    if (!t.merchant_key || !f.merchantKeys.includes(t.merchant_key)) return false;
  }
  return true;
}

// Free-text search over what a row shows: merchant (label or SMS name), category,
// account, date, amount, and "debit" / "credit" words. Every word typed must match
// somewhere (AND), ignoring case, so "hdfc food" finds HDFC payments in Food.
export function matchesSearch(t: Txn, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const amount = t.amount;
  const haystack = [
    t.merchant_name, t.sms_name, t.label, t.note, t.category_name, t.is_transfer ? 'transfer' : '',
    isLent(t) ? 'lent' : '', t.split_share != null ? 'split' : '',
    accountLabel(t.bank, t.channel, t.last4), t.bank, t.channel, t.last4,
    formatWhen(t.occurred_at, false),
    t.type === 'credit' ? 'credit credited received' : 'debit debited paid spent',
    String(amount), amount.toFixed(2), inr(amount),
  ].filter(Boolean).join(' ').toLowerCase();
  return words.every((w) => haystack.includes(w.replace(/[₹,]/g, '')) || haystack.includes(w));
}
