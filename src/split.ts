// Splitting a payment between people. Pure functions, tested in test/split.test.ts.
// Money you paid is spending, lent or split included, always for the full amount. Its category
// says what it was spent on; "Lent" is a tag on top of that. A split is money lent to several
// people: `split_share` records which part was yours (0 when you paid just for others) and each
// other person's share is a "lent" entry in Lend & borrow.
import type { Txn } from './db/db';


// Money lent is spending, and getting it back is income. Transfers, money you borrowed and
// paying that back are neither. (A lent entry starts with a debit and is repaid by credits.)
export function isCounted(
  t: Pick<Txn, 'type' | 'is_transfer' | 'loan_id' | 'loan_payment_id'>,
): boolean {
  return !t.is_transfer && (!t.loan_id || (t.type === 'debit') === !t.loan_payment_id);
}

// Money you lent, to one person or split between several: these payments get the Lent tag.
export function isLent(t: Pick<Txn, 'type' | 'loan_id' | 'loan_payment_id' | 'split_share'>): boolean {
  return t.split_share != null || (!!t.loan_id && t.type === 'debit' && !t.loan_payment_id);
}

const paise = (n: number): number => Math.round(n * 100);

// Equal shares that add up exactly; the first one takes any leftover paise.
export function splitEqually(total: number, count: number): number[] {
  if (count < 1) return [];
  const all = paise(total);
  const each = Math.floor(all / count);
  const first = all - each * (count - 1);
  return Array.from({ length: count }, (_, i) => (i === 0 ? first : each) / 100);
}

// Still to be given to someone; negative when the shares are more than the total.
export function unassigned(total: number, shares: number[]): number {
  return (paise(total) - shares.reduce((s, v) => s + paise(v), 0)) / 100;
}

export const REPAID_CATEGORY = 'Loan Repaid To Me'; // income category for repayments you receive

export interface SplitPerson {
  person: string;
  amount: number;
}

// Why a split can't be saved, or null when it is fine.
export function splitProblem(total: number, people: SplitPerson[], myShare: number): string | null {
  if (people.length === 0) return 'Add at least one person.';
  const names = people.map((p) => p.person.trim().toLowerCase());
  if (names.some((n) => !n)) return 'Type a name for each person.';
  if (new Set(names).size !== names.length) return 'Each person can be added only once.';
  if (!(myShare >= 0) || people.some((p) => !(paise(p.amount) > 0))) return 'Each person needs a share above ₹0.';
  if (unassigned(total, [myShare, ...people.map((p) => p.amount)]) !== 0) {
    return 'The shares must add up to the full amount.';
  }
  return null;
}

export interface SplitEntry {
  id: number;
  person: string;
  amount: number;
  outstanding: number;
  split_txn_id: number | null;
}

export interface SplitGroup<T extends SplitEntry> {
  txnId: number;
  entries: T[];
  owed: number; // the others' shares together
  left: number; // still to come back
  paidCount: number;
}

// One group per split payment: unsettled ones first, otherwise in the order given.
export function splitGroups<T extends SplitEntry>(loans: T[]): SplitGroup<T>[] {
  const map = new Map<number, SplitGroup<T>>();
  for (const l of loans) {
    if (l.split_txn_id === null) continue;
    const g = map.get(l.split_txn_id)
      ?? { txnId: l.split_txn_id, entries: [], owed: 0, left: 0, paidCount: 0 };
    g.entries.push(l);
    g.owed = (paise(g.owed) + paise(l.amount)) / 100;
    g.left = (paise(g.left) + paise(l.outstanding)) / 100;
    if (l.outstanding === 0) g.paidCount += 1;
    map.set(l.split_txn_id, g);
  }
  return [...map.values()]
    .map((g) => ({ ...g, entries: [...g.entries].sort((a, b) => a.id - b.id) }))
    .sort((a, b) => Number(a.left === 0) - Number(b.left === 0));
}

// What an entry was for: the note, else what the payment says, else who was paid (unless
// that is just the person again). Null when nothing is known.
export function loanPurpose(l: {
  person: string; note: string | null; origin_note: string | null; origin_name: string | null;
}): string | null {
  if (l.note) return l.note;
  if (l.origin_note) return l.origin_note;
  const name = l.origin_name?.trim();
  if (!name || name === 'Unspecified' || name.toLowerCase() === l.person.trim().toLowerCase()) return null;
  return name;
}
