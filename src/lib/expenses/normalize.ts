/** PURE, browser-safe (no node:crypto) so the import wizard can use it too. */

/** Uppercase, non-alphanumerics → single spaces. Stable across re-downloads. */
export function normalizeDescription(description: string): string {
  return description
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim()
}
