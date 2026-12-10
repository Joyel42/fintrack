// Turns the counterparty text from an SMS into a stable key, so that the
// same merchant maps to the same category every time.

export function normalizeMerchant(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^vpa\s*/, '')
    .replace(/[*]/g, '')
    .replace(/[^a-z0-9@. ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// The name exactly as written in the SMS (only the "VPA" prefix, "*" and extra
// spaces are removed). This is what the app shows unless you set a label.
export function rawMerchantName(raw: string): string {
  return raw.replace(/^VPA\s*/i, '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
}

// Display name: VPAs keep their full form; text names are title-cased.
export function displayMerchant(raw: string): string {
  const s = raw.replace(/^VPA\s*/i, '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  if (s.includes('@')) return s.toLowerCase();
  return s.replace(/\w\S*/g, (w) => w[0].toUpperCase() + w.slice(1).toLowerCase());
}
