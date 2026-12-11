import type { Ionicons } from '@expo/vector-icons';

// Category icons. Every top-level category has its own icon (no two share one); its
// sub-categories show the parent's. The icon is stored on the category (see db.ts); this
// file holds the choices, the defaults for the built-in categories, and a small lookup the
// UI uses to turn a category name into its icon without a database call.
export type IconName = keyof typeof Ionicons.glyphMap;

export interface IconChoice {
  icon: IconName;
  color: string;
}

// The icons you can pick from, in the order unused ones are handed out to new categories.
export const ICON_CHOICES: IconChoice[] = [
  { icon: 'restaurant', color: '#e8590c' }, { icon: 'cart', color: '#2f9e44' },
  { icon: 'car', color: '#1c7ed6' }, { icon: 'bag-handle', color: '#ae3ec9' },
  { icon: 'receipt', color: '#f08c00' }, { icon: 'trending-up', color: '#0b7285' },
  { icon: 'medkit', color: '#e03131' }, { icon: 'film', color: '#7048e8' },
  { icon: 'home', color: '#5c940d' }, { icon: 'ellipsis-horizontal', color: '#868e96' },
  { icon: 'cash', color: '#2f9e44' }, { icon: 'gift', color: '#d6336c' },
  { icon: 'stats-chart', color: '#0b7285' }, { icon: 'return-down-back', color: '#1c7ed6' },
  { icon: 'cafe', color: '#a0522d' }, { icon: 'pizza', color: '#e8590c' },
  { icon: 'beer', color: '#f08c00' }, { icon: 'airplane', color: '#1c7ed6' },
  { icon: 'bus', color: '#0b7285' }, { icon: 'bicycle', color: '#2f9e44' },
  { icon: 'fitness', color: '#e03131' }, { icon: 'paw', color: '#a0522d' },
  { icon: 'school', color: '#7048e8' }, { icon: 'book', color: '#1c7ed6' },
  { icon: 'phone-portrait', color: '#495057' }, { icon: 'wifi', color: '#1c7ed6' },
  { icon: 'flash', color: '#f08c00' }, { icon: 'water', color: '#1c7ed6' },
  { icon: 'construct', color: '#868e96' }, { icon: 'shirt', color: '#ae3ec9' },
  { icon: 'game-controller', color: '#7048e8' }, { icon: 'musical-notes', color: '#d6336c' },
  { icon: 'heart', color: '#e03131' }, { icon: 'briefcase', color: '#5c940d' },
  { icon: 'card', color: '#0b7285' }, { icon: 'wallet', color: '#2f9e44' },
  { icon: 'umbrella', color: '#1c7ed6' }, { icon: 'leaf', color: '#2f9e44' },
  { icon: 'sparkles', color: '#f08c00' }, { icon: 'cut', color: '#ae3ec9' },
  { icon: 'medical', color: '#e03131' }, { icon: 'key', color: '#868e96' },
  { icon: 'hammer', color: '#a0522d' }, { icon: 'laptop', color: '#495057' },
  { icon: 'tv', color: '#7048e8' }, { icon: 'basket', color: '#e8590c' },
  { icon: 'trophy', color: '#f08c00' }, { icon: 'rocket', color: '#7048e8' },
];

// What the built-in categories (and a few common names) use unless you change them.
export const DEFAULT_ICON_BY_NAME: Record<string, IconName> = {
  food: 'restaurant', groceries: 'cart', transport: 'car', shopping: 'bag-handle',
  bills: 'receipt', investments: 'trending-up', health: 'medkit', entertainment: 'film',
  rent: 'home', other: 'ellipsis-horizontal', salary: 'cash', 'gift received': 'gift', gift: 'heart',
  interest: 'stats-chart', refund: 'return-down-back',
};

const COLOR_BY_ICON = new Map<string, string>(ICON_CHOICES.map((c) => [c.icon as string, c.color]));

export function colorForIcon(icon: string): string {
  return COLOR_BY_ICON.get(icon) ?? '#868e96';
}

export function isIconChoice(icon: string): boolean {
  return COLOR_BY_ICON.has(icon);
}

// The first icon nobody uses yet, or null when every choice is taken.
export function pickUnusedIcon(used: ReadonlySet<string>): IconName | null {
  const free = ICON_CHOICES.find((c) => !used.has(c.icon));
  return free ? free.icon : null;
}

// Top-level category name (lower case) -> its stored icon. Filled from the database.
let byName = new Map<string, string>();

export function setCategoryIconMap(map: Map<string, string>): void {
  byName = map;
}

export function storedIconFor(topName: string): string | undefined {
  return byName.get(topName.trim().toLowerCase());
}

// Colours you can give a category (a palette of 8). `label` is read out by screen readers.
// Plain hex strings on purpose: IconBubble appends an alpha suffix to them.
export const PALETTE = {
  blue: '#1c7ed6', teal: '#0b7285', green: '#2f9e44', orange: '#f08c00',
  red: '#e03131', pink: '#d6336c', purple: '#7048e8', grey: '#868e96',
} as const;

export const CATEGORY_COLORS: Array<{ color: string; label: string }> = [
  { color: PALETTE.blue, label: 'Blue' }, { color: PALETTE.teal, label: 'Teal' },
  { color: PALETTE.green, label: 'Green' }, { color: PALETTE.orange, label: 'Orange' },
  { color: PALETTE.red, label: 'Red' }, { color: PALETTE.pink, label: 'Pink' },
  { color: PALETTE.purple, label: 'Purple' }, { color: PALETTE.grey, label: 'Grey' },
];

// Top-level category name (lower case) -> its stored colour, when you picked one.
let colorByName = new Map<string, string>();

export function setCategoryColorMap(map: Map<string, string>): void {
  colorByName = map;
}

export function storedColorFor(topName: string): string | undefined {
  return colorByName.get(topName.trim().toLowerCase());
}

// The picker's order: the current icon first, then the free ones (in ICON_CHOICES order),
// with the icons other categories use kept apart so they can be folded away.
export function orderIconChoices(
  value: string | null, takenBy: ReadonlyMap<string, string>,
): { current: IconChoice | null; free: IconChoice[]; used: IconChoice[] } {
  const current = ICON_CHOICES.find((c) => c.icon === value) ?? null;
  const rest = ICON_CHOICES.filter((c) => c.icon !== value);
  return {
    current,
    free: rest.filter((c) => !takenBy.has(c.icon)),
    used: rest.filter((c) => takenBy.has(c.icon)),
  };
}
