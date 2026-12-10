// Calendar maths for the date-range picker. Dates are local "YYYY-MM-DD" strings.

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;

// Weeks (Monday first) of one month; days outside the month are null.
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7; // Monday = 0
  const days = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = [];
  for (let i = 0; i < lead; i += 1) cells.push(null);
  for (let d = 1; d <= days; d += 1) cells.push(ymd(year, month, d));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shiftMonth(year: number, month: number, by: number): { year: number; month: number } {
  const d = new Date(year, month + by, 1);
  return { year: d.getFullYear(), month: d.getMonth() };
}

// The range after a tap. The first tap starts a new one-day range and waits for the
// second; the second tap closes it, whichever order the two dates were picked in.
export function tapRange(
  from: string, to: string, picking: boolean, day: string,
): { from: string; to: string; picking: boolean } {
  if (!picking) return { from: day, to: day, picking: true };
  return day < from ? { from: day, to: from, picking: false } : { from, to: day, picking: false };
}
