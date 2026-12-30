import type { SQLiteDatabase } from 'expo-sqlite';
import { toLocalIso } from './filters';

// Sample data for trying the app out. Everything it adds is tagged so it can be removed
// without touching real data: transactions have source 'sample', merchants a 'sample:' key
// prefix, and loans the note below.
const SAMPLE_NOTE = 'Sample data';
const BUDGETS_KEY = 'sample_budgets';
// Monthly limits for the sample categories, sized so some are near or over the limit.
const SAMPLE_LIMITS: ReadonlyArray<readonly [string, number]> = [
  ['Food', 9000], ['Groceries', 8000], ['Transport', 3500], ['Shopping', 6000], ['Entertainment', 2500],
];
const SAMPLE_OVERALL = 60000;
const KEY = (name: string) => `sample:${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

// [name, category, UPI id used in the message]
const SHOPS: ReadonlyArray<readonly [string, string, string]> = [
  ['Swiggy', 'Food', 'swiggy@icici'], ['Zomato', 'Food', 'zomato@hdfcbank'],
  ['Corner Cafe', 'Food', 'cornercafe@okaxis'], ['BigBasket', 'Groceries', 'bigbasket@axisbank'],
  ['DMart', 'Groceries', 'dmart@ybl'], ['Uber', 'Transport', 'uber@axisbank'],
  ['Metro Card', 'Transport', 'metro@paytm'], ['Amazon', 'Shopping', 'amazon@apl'],
  ['Myntra', 'Shopping', 'myntra@icici'], ['Apollo Pharmacy', 'Health', 'apollo@okhdfc'],
  ['PVR Cinemas', 'Entertainment', 'pvr@ybl'],
];

// A small deterministic generator so the sample looks the same every time.
function rng(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

interface Row {
  daysAgo: number; hour: number; minute: number; type: 'debit' | 'credit'; amount: number;
  name: string; category: string | null; upi: string; review?: boolean;
  loan?: { id: number; paymentId?: number };
}

export async function hasSampleData(db: SQLiteDatabase): Promise<boolean> {
  const r = await db.getFirstAsync<{ n: number }>(
    "SELECT COUNT(*) AS n FROM transactions WHERE source = 'sample'",
  );
  return (r?.n ?? 0) > 0;
}

// Adds about three months of payments, a few needing review, and two loans. Returns how many
// transactions were added, or 0 if sample data is already there.
export async function loadSampleData(db: SQLiteDatabase, now: Date = new Date()): Promise<number> {
  if (await hasSampleData(db)) return 0;
  const cats = await db.getAllAsync<{ id: number; name: string }>('SELECT id, name FROM categories');
  const catId = (name: string | null) =>
    name ? cats.find((c) => c.name.toLowerCase() === name.toLowerCase())?.id ?? null : null;
  const rand = rng(7);
  const rows: Row[] = [];

  // Monthly: salary, rent, bills, subscriptions, an investment.
  for (let m = 0; m < 3; m++) {
    const base = m * 30;
    rows.push(
      { daysAgo: base + 1, hour: 9, minute: 5, type: 'credit', amount: 85000, name: 'Acme Payroll', category: 'Salary', upi: 'acme@hdfcbank' },
      { daysAgo: base + 3, hour: 10, minute: 20, type: 'debit', amount: 22000, name: 'Landlord', category: 'Rent', upi: 'landlord@okhdfc' },
      { daysAgo: base + 6, hour: 19, minute: 2, type: 'debit', amount: 1480 + Math.round(rand() * 600), name: 'Power Board', category: 'Bills', upi: 'powerboard@billdesk' },
      { daysAgo: base + 8, hour: 8, minute: 15, type: 'debit', amount: 399, name: 'Airtel', category: 'Bills', upi: 'airtel@paytm' },
      { daysAgo: base + 9, hour: 7, minute: 40, type: 'debit', amount: 649, name: 'Netflix', category: 'Entertainment', upi: 'netflix@icici' },
      { daysAgo: base + 10, hour: 11, minute: 0, type: 'debit', amount: 5000, name: 'Index Fund SIP', category: 'Investments', upi: 'sip@hdfcbank' },
    );
  }
  rows.push({ daysAgo: 20, hour: 12, minute: 30, type: 'credit', amount: 312, name: 'Bank Interest', category: 'Interest', upi: 'interest@hdfcbank' });
  rows.push({ daysAgo: 14, hour: 16, minute: 45, type: 'credit', amount: 899, name: 'Amazon', category: 'Refund', upi: 'amazon@apl' });

  // Everyday spending across the last ~85 days.
  for (let d = 0; d < 85; d++) {
    const count = rand() < 0.55 ? 1 : rand() < 0.25 ? 2 : 0;
    for (let k = 0; k < count; k++) {
      const [name, category, upi] = SHOPS[Math.floor(rand() * SHOPS.length)];
      const big = category === 'Shopping' ? 700 + rand() * 2800 : category === 'Groceries' ? 300 + rand() * 1400
        : category === 'Entertainment' ? 250 + rand() * 600 : 60 + rand() * 520;
      rows.push({
        daysAgo: d, hour: 8 + Math.floor(rand() * 13), minute: Math.floor(rand() * 60), type: 'debit',
        amount: Math.round(big), name, category, upi,
      });
    }
  }
  // A few that still need a category, so Review has something in it.
  rows.push(
    { daysAgo: 0, hour: 9, minute: 12, type: 'debit', amount: 240, name: 'Ravi Kumar', category: null, upi: 'ravi.k@okicici', review: true },
    { daysAgo: 1, hour: 21, minute: 5, type: 'debit', amount: 1150, name: 'Quick Mart', category: null, upi: 'quickmart@paytm', review: true },
    { daysAgo: 2, hour: 14, minute: 33, type: 'credit', amount: 2000, name: 'Priya S', category: null, upi: 'priya.s@ybl', review: true },
    { daysAgo: 4, hour: 18, minute: 48, type: 'debit', amount: 89, name: 'Unknown Merchant', category: null, upi: 'merchant8821@ybl', review: true },
  );

  const iso = (daysAgo: number, hour = 12, minute = 0) => {
    const d = new Date(now);
    d.setDate(d.getDate() - daysAgo);
    d.setHours(hour, minute, 0, 0);
    return toLocalIso(d);
  };
  const dateOnly = (daysAgo: number) => iso(daysAgo).slice(0, 10);

  let added = 0;
  await db.withTransactionAsync(async () => {
    // Two loans: one lent (part repaid, not yet due) and one borrowed (overdue).
    const lent = await db.runAsync(
      'INSERT INTO loans (person, direction, amount, note, created_at, due_date) VALUES (?, ?, ?, ?, ?, ?)',
      'Anil', 'lent', 5000, SAMPLE_NOTE, dateOnly(22), dateOnly(-10),
    );
    const repay = await db.runAsync(
      'INSERT INTO loan_payments (loan_id, amount, paid_at) VALUES (?, ?, ?)',
      lent.lastInsertRowId, 2000, dateOnly(8),
    );
    const borrowed = await db.runAsync(
      'INSERT INTO loans (person, direction, amount, note, created_at, due_date) VALUES (?, ?, ?, ?, ?, ?)',
      'Meera', 'borrowed', 3000, SAMPLE_NOTE, dateOnly(15), dateOnly(5),
    );
    rows.push(
      { daysAgo: 22, hour: 20, minute: 10, type: 'debit', amount: 5000, name: 'Anil', category: 'Other', upi: 'anil@okhdfc', loan: { id: lent.lastInsertRowId } },
      { daysAgo: 8, hour: 13, minute: 25, type: 'credit', amount: 2000, name: 'Anil', category: null, upi: 'anil@okhdfc', loan: { id: lent.lastInsertRowId, paymentId: repay.lastInsertRowId } },
      { daysAgo: 15, hour: 17, minute: 0, type: 'credit', amount: 3000, name: 'Meera', category: null, upi: 'meera@ybl', loan: { id: borrowed.lastInsertRowId } },
    );

    const names = new Map<string, string>();
    for (const r of rows) names.set(KEY(r.name), r.name);
    for (const [key, name] of names) {
      await db.runAsync('INSERT OR IGNORE INTO merchants (key, name) VALUES (?, ?)', key, name);
    }
    const nowIso = toLocalIso(now);
    let n = 0;
    for (const r of rows) {
      // About one payment in three is on a second account, so the account filters have something to pick.
      const onCard = r.type === 'debit' && !r.loan && n % 3 === 2;
      n += 1;
      let when = iso(r.daysAgo, r.hour, r.minute);
      // A payment for "today" later than the current time would be in the future: use yesterday.
      if (when > nowIso) when = iso(r.daysAgo + 1, r.hour, r.minute);
      const text = r.type === 'debit'
        ? `Rs.${r.amount}.00 debited from ${onCard ? 'Card XX1051' : 'A/c XX1831'} on ${when.slice(8, 10)}-${when.slice(5, 7)}-${when.slice(2, 4)} to VPA ${r.upi}.`
        : `Rs.${r.amount}.00 credited to A/c XX1831 on ${when.slice(8, 10)}-${when.slice(5, 7)}-${when.slice(2, 4)} by VPA ${r.upi}.`;
      await db.runAsync(
        `INSERT INTO transactions
         (amount, type, occurred_at, merchant_key, category_id, last4, bank, channel, source, raw_text,
          needs_review, counterparty, loan_id, loan_payment_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sample', ?, ?, ?, ?, ?)`,
        r.amount, r.type, when, KEY(r.name), catId(r.category),
        onCard ? '1051' : '1831', onCard ? 'AXIS' : 'HDFC', onCard ? 'card' : 'upi', text, r.review ? 1 : 0, r.name,
        r.loan?.id ?? null, r.loan?.paymentId ?? null,
      );
      added += 1;
    }

    // Budgets: only where you have none, and remembered so Remove can put things back.
    const ids: number[] = [];
    for (const [name, limit] of SAMPLE_LIMITS) {
      const id = catId(name);
      if (id === null) continue;
      const res = await db.runAsync(
        'UPDATE categories SET monthly_limit = ? WHERE id = ? AND monthly_limit IS NULL', limit, id,
      );
      if (res.changes > 0) ids.push(id);
    }
    const hadOverall = await db.getFirstAsync<{ value: string }>(
      "SELECT value FROM settings WHERE key = 'overall_budget'",
    );
    if (!hadOverall) {
      await db.runAsync(
        "INSERT INTO settings (key, value) VALUES ('overall_budget', ?)", String(SAMPLE_OVERALL),
      );
    }
    await db.runAsync(
      'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)',
      BUDGETS_KEY, JSON.stringify({ ids, overall: !hadOverall }),
    );
  });
  return added;
}

// Removes only what loadSampleData added.
export async function removeSampleData(db: SQLiteDatabase): Promise<number> {
  let removed = 0;
  await db.withTransactionAsync(async () => {
    const res = await db.runAsync("DELETE FROM transactions WHERE source = 'sample'");
    removed = res.changes;
    await db.runAsync(
      'DELETE FROM loan_payments WHERE loan_id IN (SELECT id FROM loans WHERE note = ?)', SAMPLE_NOTE,
    );
    await db.runAsync('DELETE FROM loans WHERE note = ?', SAMPLE_NOTE);
    await db.runAsync("DELETE FROM merchants WHERE key LIKE 'sample:%'");
    // Take back only the budgets the sample set.
    const saved = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM settings WHERE key = ?', BUDGETS_KEY,
    );
    if (saved) {
      const { ids, overall } = JSON.parse(saved.value) as { ids: number[]; overall: boolean };
      for (const id of ids) await db.runAsync('UPDATE categories SET monthly_limit = NULL WHERE id = ?', id);
      if (overall) await db.runAsync("DELETE FROM settings WHERE key = 'overall_budget'");
      await db.runAsync('DELETE FROM settings WHERE key = ?', BUDGETS_KEY);
    }
  });
  return removed;
}
