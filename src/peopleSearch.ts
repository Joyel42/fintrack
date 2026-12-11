// Search on the People screen. Pure, tested in test/peopleSearch.test.ts.

export interface Searchable {
  name: string; // label if set, else the SMS name
  names: string | null; // merged names, comma separated
  ids: string | null; // names / UPI IDs as written in messages, comma separated
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();

// True when every word of the query appears in the name, a merged name or a UPI ID.
// "ravi okaxis" finds Ravi paid via ravi.k@okaxis.
export function personMatches(p: Searchable, query: string): boolean {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return true;
  const hay = norm([p.name, p.names ?? '', p.ids ?? ''].join(' , '));
  return words.every((w) => hay.includes(w));
}

// The UPI ID that matched, when the name alone did not, to show under the name.
export function matchedId(p: Searchable, query: string): string | null {
  const q = norm(query);
  if (!q || norm(p.name).includes(q)) return null;
  const ids = (p.ids ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  return ids.find((id) => id.includes('@') && norm(id).includes(q)) ?? null;
}
