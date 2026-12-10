// Accepts only https URLs (the secret travels in a header, so plain http is refused).
// Returns the URL without a trailing slash or endpoint, or null when it is not acceptable.
export function normalizeInboxUrl(input: string): string | null {
  // Also drop a pasted endpoint (/add, /pending, /ack): the app adds its own paths.
  const s = input.trim().replace(/\/+$/, '').replace(/\/(add|pending|ack)$/i, '');
  if (!/^https:\/\/[^\s/]+(\/[^\s]*)?$/i.test(s)) return null;
  return s;
}
