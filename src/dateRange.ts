import { DateRange, Preset, rangeFor } from './analytics';

// Quick links shared by Insights and the Transactions filter.
export function rangeOptions(_today?: string): ReadonlyArray<readonly [Preset, string]> {
  return [
    ['today', 'Today'],
    ['7d', 'Week'],
    ['month', 'This month'],
    ['lastMonth', 'Last month'],
    ['all', 'All'],
    ['custom', 'Custom'],
  ];
}

// The transaction filter keeps local date-times; a whole-day range spans the full days.
export function boundsOf(r: DateRange): { from: string; to: string } {
  return { from: `${r.from}T00:00:00`, to: `${r.to}T23:59:00` };
}

// Which quick link a filter's From/To currently matches. Both empty means "All";
// anything that matches no quick link is "Custom".
export function presetOfBounds(from: string | null, to: string | null, today: string): Preset {
  if (!from && !to) return 'all';
  if (from && to) {
    for (const p of ['today', '7d', 'month', 'lastMonth'] as const) {
      const b = boundsOf(rangeFor(p, today));
      if (b.from === from && b.to === to) return p;
    }
  }
  return 'custom';
}
