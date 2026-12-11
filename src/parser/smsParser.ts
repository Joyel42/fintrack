// Parses Indian bank / credit card transaction SMS into a structured object.
// Pure functions only (no React / DB), so it can be unit tested with tsx.

export type TxnType = 'debit' | 'credit';
export type Channel = 'upi' | 'card' | 'transfer' | 'mandate' | 'other';

export interface ParsedSms {
  bank: 'HDFC' | 'FEDERAL' | 'AXIS' | 'SLICE' | 'UNKNOWN';
  accountKind: 'bank' | 'card';
  type: TxnType;
  amount: number;
  occurredAt: string; // local time, "YYYY-MM-DDTHH:mm:ss"
  last4?: string;
  counterparty?: string; // merchant, VPA or person as written in the SMS
  channel: Channel;
  ref?: string;
  availableLimit?: number; // credit card SMS only
  // True for credit card bill payments: money moved between your own
  // accounts, so it must not count as spend or income.
  isTransfer: boolean;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const AMOUNT_RE = /(?:Rs\.?|INR|₹)\s*([\d,]+(?:\.\d+)?)/i;

// Shortcuts can deliver multi-line SMS with the line breaks removed
// ("1.00From HDFC ... *1831To NAME On..."). Put a space back at the known
// field boundaries so the patterns below still match.
function restoreBreaks(text: string): string {
  return text
    .replace(/(\d)(From|To)\b/g, '$1 $2')
    .replace(/([A-Za-z.)])(On )(?=\d{1,2}[/-])/g, '$1 $2')
    .replace(/(\S)(Ref(?: ID| No\.?)?:? ?\d)/g, '$1 $2')
    .replace(/(\d)(Not You\??)/gi, '$1 $2')
    // Emails turned into text run their table cells together
    // ("Transaction date11-Dec-26FromMr ALRRN123").
    .replace(/(Transaction date)(?=\d)/gi, '$1 ')
    .replace(/(\d)(From)(?=[A-Z])/g, '$1 $2 ')
    .replace(/(\S)(RRN)(?=\s*:?\s*\d)/g, '$1 $2')
    .replace(/(RRN)(?=\d)/g, '$1 ');
}

function clean(text: string): string {
  return restoreBreaks(text).replace(/\s+/g, ' ').trim();
}

function pad(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

// Handles 05/12/26, 03-12-26, 30-NOV-26, 20Aug26 (+ optional HH:mm[:ss]).
export function parseDate(text: string): string | undefined {
  const m = text.match(
    /(\d{1,2})[-/ ]?([A-Za-z]{3}|\d{1,2})[-/ ]?(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (!m) return undefined;
  const day = Number(m[1]);
  const month = /^\d+$/.test(m[2]) ? Number(m[2]) : MONTHS[m[2].toLowerCase()];
  let year = Number(m[3]);
  if (!month || month > 12 || day > 31) return undefined;
  if (year < 100) year += 2000;
  const hh = m[4] ? Number(m[4]) : 0;
  const mm = m[5] ? Number(m[5]) : 0;
  const ss = m[6] ? Number(m[6]) : 0;
  return `${year}-${pad(month)}-${pad(day)}T${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

function amountOf(text: string): number | undefined {
  const m = text.match(AMOUNT_RE);
  return m ? Number(m[1].replace(/,/g, '')) : undefined;
}

function last4Of(text: string): string | undefined {
  const m = text.match(/(?:a\/c|account|card(?: no\.?)?)\s*[*xX]*\s*[*xX]*(\d{4})\b/i);
  return m ? m[1] : undefined;
}

function refOf(text: string): string | undefined {
  const m = text.match(/(?:Ref(?:\s*(?:ID|No\.?))?|UPI|RRN)\s*:?\s*(\d{9,})/i);
  return m ? m[1] : undefined;
}

function bankOf(text: string): ParsedSms['bank'] {
  // Slice names itself as "in slice A/c" and signs off with "- slice".
  // Its emails say "your slice bank account".
  if (/\bslice a\/c|\bslice bank account|[-–] ?slice\s*$/i.test(text)) return 'SLICE';
  // Prefer the bank named next to the account / card, or the signature, so a
  // payee like "HDFC Ergo" in an Axis SMS isn't mistaken for the sender.
  const own =
    text.match(/\b(hdfc|axis|federal) bank (?:a\/c|account|credit card|card)/i) ??
    text.match(/[-–] ?(hdfc|axis|federal) bank\s*$/i);
  if (own) return own[1].toUpperCase() as 'HDFC' | 'AXIS' | 'FEDERAL';
  if (/hdfc/i.test(text)) return 'HDFC';
  if (/federal/i.test(text)) return 'FEDERAL';
  if (/axis/i.test(text)) return 'AXIS';
  return 'UNKNOWN';
}

// Returns null when the message is not a transaction we understand.
// Callers should put null results in the "Review" inbox, never drop them.
export function parseSms(raw: string): ParsedSms | null {
  // Shortcuts may prepend the sender (e.g. "HDFCBK-S") as its own line;
  // retry without up to two leading lines before giving up.
  const lines = raw.split(/\r?\n/);
  for (let skip = 0; skip <= 2 && skip < lines.length; skip++) {
    const parsed = parseBody(lines.slice(skip).join('\n'));
    if (parsed) return parsed;
  }
  return null;
}

function parseBody(raw: string): ParsedSms | null {
  const t = clean(raw);
  const amount = amountOf(t);
  if (amount === undefined) return null;

  const base = {
    bank: bankOf(t),
    amount,
    last4: last4Of(t),
    ref: refOf(t),
    isTransfer: false,
  };

  // Credit card bill payment received (Axis): not spend, not income.
  if (/payment of .* has been received towards your .*credit card/i.test(t)) {
    const date = parseDate(t.split(/\bon\b/i).pop() ?? '');
    if (!date) return null;
    return {
      ...base, accountKind: 'card', type: 'credit', occurredAt: date,
      channel: 'transfer', isTransfer: true,
    };
  }

  // Slice email credit (from the email body, via a Mail automation):
  // "You have received ₹1 via UPI in your slice bank account xx3762. Avl. Bal. ₹1,067.52
  //  Transaction date 11-Dec-26 From NAME RRN 123..."
  const mailIn = t.match(
    /you have received .*? via (\w+) in your slice bank account.*?transaction date:? (\S+)(?: from:? (.+?))?(?: RRN\b| Best,|$)/i,
  );
  if (mailIn) {
    const date = parseDate(mailIn[2]);
    if (!date) return null;
    return {
      ...base, accountKind: 'bank', type: 'credit', occurredAt: date,
      counterparty: mailIn[3]?.trim() || undefined,
      channel: mailIn[1].toLowerCase() === 'upi' ? 'upi' : 'other',
    };
  }

  // Slice account credit:
  // "Rs. 1,013 received in slice A/c xx3762 on 07-Dec-26 from NAME via UPI (Ref ID: 123...)"
  const received = t.match(/received in .*? on (\S+) from (.+?) via (\w+)/i);
  if (received) {
    const date = parseDate(received[1]);
    if (!date) return null;
    return {
      ...base, accountKind: 'bank', type: 'credit', occurredAt: date,
      counterparty: received[2].trim(),
      channel: received[3].toLowerCase() === 'upi' ? 'upi' : 'other',
    };
  }

  // Slice account debit:
  // "Rs. 1,093 sent from a/c xx3762 on 08-Dec-26 to NAME (UPI Ref: 123...). Not you? ..."
  const sentFrom = t.match(/sent from .*? on (\S+) to (.+?)(?: \(|\. |\.$|$)/i);
  if (sentFrom) {
    const date = parseDate(sentFrom[1]);
    if (!date) return null;
    return {
      ...base, accountKind: 'bank', type: 'debit', occurredAt: date,
      counterparty: sentFrom[2].trim(), channel: /\bUPI\b/i.test(t) ? 'upi' : 'other',
    };
  }

  // Credit card spend: "Spent INR 175 using Axis Bank Credit Card no. XX1051
  // on 06-12-26 11:23:42 IST at MERCHANT. Avl limit: INR 99812.34."
  const card = t.match(
    /^spent .*?credit card.*? on (.+?) (?:IST )?at (.+?)\.(?: Avl limit:? (?:Rs\.?|INR)\s*([\d,.]+?)\.?)?(?: |$)/i,
  );
  if (card) {
    const date = parseDate(card[1]);
    if (!date) return null;
    return {
      ...base, accountKind: 'card', type: 'debit', occurredAt: date,
      counterparty: card[2].trim(), channel: 'card',
      availableLimit: card[3] ? Number(card[3].replace(/,/g, '')) : undefined,
    };
  }

  // HDFC UPI debit: "Sent Rs.60.00 From HDFC Bank A/C *1831 To NAME On 05/12/26 Ref 123"
  const sent = t.match(/sent .*? to (.+?) on (\d[\w/-]+)/i);
  if (/^(upi mandate:\s*)?sent /i.test(t) && sent) {
    const date = parseDate(sent[2]);
    if (!date) return null;
    return {
      ...base, accountKind: 'bank', type: 'debit', occurredAt: date,
      counterparty: sent[1].trim(),
      channel: /^upi mandate/i.test(t) ? 'mandate' : 'upi',
    };
  }
  // HDFC mandate variant where the date follows the payee without "On".
  const mandate = t.match(/^upi mandate:.*?\bto (.+?) (\d{2}\/\d{2}\/\d{2})\b/i);
  if (mandate) {
    const date = parseDate(mandate[2]);
    if (!date) return null;
    return {
      ...base, accountKind: 'bank', type: 'debit', occurredAt: date,
      counterparty: mandate[1].trim(), channel: 'mandate',
    };
  }

  // HDFC credit: "Rs.2000.00 credited to HDFC Bank A/c XX1831 on 03-12-26 from VPA x@y (UPI 123)"
  const credited = t.match(/credited to .*? on (\S+)(?: from (?:VPA )?(.+?))?(?: \(|$)/i);
  if (/credit alert|credited/i.test(t) && credited) {
    const date = parseDate(credited[1]);
    if (!date) return null;
    return {
      ...base, accountKind: 'bank', type: 'credit', occurredAt: date,
      counterparty: credited[2]?.replace(/^\*/, '').trim(),
      channel: credited[2] ? 'upi' : 'transfer',
    };
  }

  // HDFC deposit / salary: "INR 36,459.00 deposited in HDFC Bank A/c XX1831 on 30-NOV-26
  // for FT- 2151375505 - XXXXXXXXXX7972 - COMPANY NAME- Salary Nov 26.Avl bal ..."
  const deposit = t.match(/deposited in .*? on (\S+)(?: for (.*?))?(?:\.? ?Avl bal|$)/i);
  if (deposit) {
    const date = parseDate(deposit[1]);
    if (!date) return null;
    const parts = (deposit[2] ?? '').split(/\s*-\s*/).filter(Boolean);
    // [FT, ref, masked account, NAME, note...]
    const name = parts.length >= 4 ? parts[3] : undefined;
    return {
      ...base, accountKind: 'bank', type: 'credit', occurredAt: date,
      counterparty: name, channel: 'transfer',
    };
  }

  // Federal debit: "Debited Rs 20.00 from a/c X4000 on 20Aug26 13:55 via UPI to NAME. Ref 123.Bal ..."
  const fed = t.match(
    /^(debited|credited) .*? on (\d{1,2}[A-Za-z]{3}\d{2,4}(?: \d{1,2}:\d{2})?) (?:via (\w+) )?(?:to|from) (.+?)\. ?Ref/i,
  );
  if (fed) {
    const date = parseDate(fed[2]);
    if (!date) return null;
    return {
      ...base, bank: 'FEDERAL', accountKind: 'bank',
      type: fed[1].toLowerCase() === 'debited' ? 'debit' : 'credit',
      occurredAt: date, counterparty: fed[4].trim(),
      channel: fed[3]?.toLowerCase() === 'upi' ? 'upi' : 'other',
    };
  }

  return null;
}
