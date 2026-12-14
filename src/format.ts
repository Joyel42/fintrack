const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "2026-12-09T11:19:00" -> "9 Dec 2026, 11:19 am". The time is omitted when it
// is unknown (stored as midnight) and shown in brackets when it is an
// assumption (the time the SMS reached the app, for banks that send no time).
export function formatWhen(iso: string, assumed = false): string {
  const [d, t] = iso.split('T');
  const [y, m, day] = d.split('-').map(Number);
  let out = `${day} ${MONTHS[m - 1]} ${y}`;
  if (t && !t.startsWith('00:00')) {
    const [h, min] = t.split(':').map(Number);
    const time = `${h % 12 || 12}:${min < 10 ? `0${min}` : min} ${h >= 12 ? 'pm' : 'am'}`;
    out += assumed ? `, (${time})` : `, ${time}`;
  }
  return out;
}

const BANK_NAMES: Record<string, string> = {
  HDFC: 'HDFC', FEDERAL: 'Federal', AXIS: 'Axis', SLICE: 'Slice',
};

// "HDFC ••1831", "Axis Card ••1051". Null when the bank is unknown (manual entries).
export function accountLabel(
  bank: string | null, channel: string | null, last4: string | null,
): string | null {
  const name = bank ? BANK_NAMES[bank] : undefined;
  if (!name) return null;
  return `${name}${channel === 'card' ? ' Card' : ''}${last4 ? ` ••${last4}` : ''}`;
}

// Indian digit grouping, e.g. ₹1,23,456.00
export function inr(n: number): string {
  // Whole rupees show without decimals (₹1,24,500); paise only when there are some.
  const whole = Math.abs(n - Math.round(n)) < 0.005;
  const digits = whole ? 0 : 2;
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

// "just now", "12 min ago", "3 h ago", "yesterday", "4 days ago", then "on 2 Dec".
export function timeAgo(t: number): string {
  const min = Math.floor((Date.now() - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return d === 1 ? 'yesterday' : `${d} days ago`;
  return `on ${new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`;
}

// 1536 -> "1.5 KB". Binary units, one decimal from KB up.
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i += 1; }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[i]}`;
}

// "just now", "2 min ago", "3 h ago"
export function agoText(at: number, now: number): string {
  const sec = Math.floor((now - at) / 1000);
  if (sec < 60) return 'just now';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
}
