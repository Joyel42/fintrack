// Page layouts: which cards a page shows and in what order. Only the order and the hidden
// ids are saved; the list of cards that exist lives here, so a card added in a later
// version shows up (at the end) without anyone having to reset anything.
export type LayoutPage = 'home' | 'insights';

export interface LayoutItem {
  id: string;
  title: string;
  defaultHidden?: boolean; // hidden until the user turns it on
}

export interface SavedLayout {
  order: string[];
  hidden: string[];
}

export const PAGE_ITEMS: Record<LayoutPage, LayoutItem[]> = {
  home: [
    { id: 'month', title: 'This month' },
    { id: 'attention', title: 'Needs attention' },
    { id: 'budgets', title: 'Budgets' },
    { id: 'cards', title: 'Credit cards' },
    { id: 'ledger', title: 'Lend & borrow' },
    { id: 'topcats', title: 'Top categories' },
    { id: 'accounts', title: 'Accounts & cards', defaultHidden: true },
    { id: 'recent', title: 'Recent' },
  ],
  insights: [
    { id: 'summary', title: 'Spent, income and net' },
    { id: 'categories', title: 'By category' },
    { id: 'merchants', title: 'Top people' },
    { id: 'highlights', title: 'Highlights' },
    { id: 'trend', title: 'Spend vs income' },
    { id: 'loans', title: 'Lend & borrow' },
  ],
};

export const PAGE_NAMES: Record<LayoutPage, string> = { home: 'Home', insights: 'Insights' };

export interface ResolvedItem extends LayoutItem {
  visible: boolean;
}

// Saved order first (ignoring ids that no longer exist), then any new cards, in default order.
export function resolveLayout(items: LayoutItem[], saved: SavedLayout | null): ResolvedItem[] {
  const byId = new Map(items.map((i) => [i.id, i]));
  const hidden = new Set(saved?.hidden ?? []);
  const listed = new Set([...(saved?.order ?? []), ...(saved?.hidden ?? [])]);
  // Cards that are hidden by default stay hidden until a saved layout mentions them.
  for (const i of items) if (i.defaultHidden && !listed.has(i.id)) hidden.add(i.id);
  const ordered: LayoutItem[] = [];
  const seen = new Set<string>();
  for (const id of saved?.order ?? []) {
    const item = byId.get(id);
    if (item && !seen.has(id)) {
      ordered.push(item);
      seen.add(id);
    }
  }
  for (const item of items) if (!seen.has(item.id)) ordered.push(item);
  return ordered.map((i) => ({ ...i, visible: !hidden.has(i.id) }));
}

// Insights' default order before By category moved to the top. Saves made back then have no
// version; one that still has exactly this order was never rearranged, so it moves to the new
// default. Saves made since carry LAYOUT_VERSION and are always kept as they are.
const OLD_INSIGHTS = 'summary,trend,highlights,categories,merchants,loans';
export const LAYOUT_VERSION = 2;

export function toSaved(items: ResolvedItem[]): SavedLayout {
  return { order: items.map((i) => i.id), hidden: items.filter((i) => !i.visible).map((i) => i.id) };
}

export function parseLayout(json: string | null): SavedLayout | null {
  if (!json) return null;
  try {
    const v = JSON.parse(json);
    if (!Array.isArray(v?.order) || !Array.isArray(v?.hidden)) return null;
    const strings = (a: unknown[]) => a.filter((x): x is string => typeof x === 'string');
    const order = strings(v.order);
    const untouched = v.version === undefined && order.join() === OLD_INSIGHTS;
    return { order: untouched ? PAGE_ITEMS.insights.map((i) => i.id) : order, hidden: strings(v.hidden) };
  } catch {
    return null;
  }
}
