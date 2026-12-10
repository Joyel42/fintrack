// Pure link parsing (no React Native imports) so it can be unit tested.
// Shortcut links look like  exp://<host>/--/sms?text=<encoded message>  (or fintrack://sms?...).
export function smsTextFrom(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = /\/sms\?(.*)$/.exec(url);
  if (!m) return null;
  for (const part of m[1].split('&')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq) === 'text') {
      try {
        return decodeURIComponent(part.slice(eq + 1).replace(/\+/g, ' '));
      } catch {
        return part.slice(eq + 1);
      }
    }
  }
  return null;
}
